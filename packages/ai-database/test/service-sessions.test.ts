/** Two client Workers share one database service. Each request of a client is its own RPC session. */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build, type Plugin } from 'esbuild'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/** The part of Miniflare used here. The Workers test pool brings the package, not this one. */
interface Runtime {
  ready: Promise<unknown>
  getWorker(name: string): Promise<{ fetch(url: string): Promise<Response> }>
  dispose(): Promise<void>
}
const pool = createRequire(import.meta.url).resolve('@cloudflare/vitest-pool-workers/config')
const { Miniflare } = createRequire(pool)('miniflare') as {
  Miniflare: new (options: object) => Runtime
}

/** What the service loads on demand, such as the model packages, is not used here */
const lazyImportsStayOut: Plugin = {
  name: 'lazy-imports-stay-out',
  setup: ({ onResolve }) =>
    onResolve({ filter: /.*/ }, ({ kind }) =>
      kind === 'dynamic-import' ? { external: true } : undefined
    ),
}

const DATABASE = `
  import { DurableObject } from 'cloudflare:workers'
  import { DatabaseServiceCore } from './worker.ts'
  export { DatabaseService as default } from './worker.ts'
  export class Host extends DurableObject {
    open() { return new DatabaseServiceCore({ namespace: 'durable' }) }
  }`

const CLIENT = `
  export default {
    async fetch(request, env, ctx) {
      const { pathname, searchParams } = new URL(request.url)
      const host = searchParams.get('host') === 'durable'
        ? env.HOST.get(env.HOST.idFromName('one'))
        : env.DATABASE
      const type = searchParams.get('type')
      const db = await host.open()
      if (pathname === '/write') {
        return db.create(type, {}, searchParams.get('id')).then(
          () => new Response('written'),
          (error) => new Response(String(error), { status: 500 })
        )
      }
      if (pathname === '/ids') {
        return Response.json((await db.list(type)).map((row) => row.$id))
      }
      if (pathname === '/leave') {
        // This request ends while its handler runs
        await db.on(type + '.*', () => new Promise(() => {}))
        db.emit(type + '.own').catch(() => {})
        await scheduler.wait(20)
        return new Response('left')
      }
      if (pathname === '/two') {
        const heard = []
        const other = await host.open()
        await db.on(type + '.*', ({ event }) => { heard.push(event) })
        await other.emit(type + '.other')
        await db.emit(type + '.own')
        return Response.json(heard)
      }
      if (pathname === '/subscribe') {
        // A handler that waits or throws, in a request that ends after \`stay\` ms
        const { readable, writable } = new TransformStream()
        const writer = writable.getWriter()
        ctx.waitUntil((async () => {
          await db.on(type + '.*', searchParams.has('throw')
            ? () => { throw new Error('handler failed') }
            : () => new Promise(() => {}))
          void writer.write(new TextEncoder().encode('ready'))
          await scheduler.wait(Number(searchParams.get('stay')))
          await writer.close()
        })())
        return new Response(readable)
      }
      // Write one line for each event, without unsubscribing at the end
      const { readable, writable } = new TransformStream()
      const writer = writable.getWriter()
      const say = (line) => writer.write(new TextEncoder().encode(line + '\\n'))
      ctx.waitUntil((async () => {
        await db.on(type + '.*', ({ event, object }) => { void say(event + ' ' + (object ?? '')) })
        void say('ready')
        while ((await db.list(type)).length === 0) await scheduler.wait(20)
        await db.emit(type + '.own')
        await scheduler.wait(50)
        await writer.close()
      })())
      return new Response(readable)
    }
  }`

describe('a database service with two clients', () => {
  let mf: Runtime

  beforeAll(async () => {
    const bundle = await build({
      stdin: {
        contents: DATABASE,
        resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
      },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      conditions: ['workerd', 'worker', 'import'],
      external: ['cloudflare:*'],
      plugins: [lazyImportsStayOut],
      logLevel: 'error',
    })
    const common = {
      compatibilityDate: '2025-01-20',
      compatibilityFlags: ['nodejs_compat_v2'],
    }
    const client = (name: string) => ({
      ...common,
      name,
      modules: true,
      script: CLIENT,
      serviceBindings: { DATABASE: 'database' },
      durableObjects: { HOST: { className: 'Host', scriptName: 'database' } },
    })
    mf = new Miniflare({
      workers: [
        client('a'),
        client('b'),
        {
          ...common,
          name: 'database',
          modules: [
            { type: 'ESModule', path: 'worker.mjs', contents: bundle.outputFiles[0]!.text },
          ],
          bindings: { DATABASE_NAMESPACE: 'shared' },
          durableObjects: { HOST: 'Host' },
        },
      ],
    })
    await mf.ready
  }, 60_000)

  afterAll(() => mf?.dispose())

  const call = async (client: string, path: string) =>
    (await mf.getWorker(client)).fetch(`http://client${path}`)

  it.each([
    // Runtime rule: a stub works only in the request that received it
    { host: 'worker', type: 'Post', across: [] },
    { host: 'durable', type: 'Post', across: ['Post.created Post/one'] },
  ])(
    'a $host host keeps a subscriber from failing the writes of others',
    async ({ host, type, across }) => {
      const write = async (id: string) =>
        (await call('b', `/write?host=${host}&type=${type}&id=${id}`)).text()

      const listening = await call('a', `/listen?host=${host}&type=${type}`)
      const reader = listening.body!.pipeThrough(new TextDecoderStream()).getReader()
      let heard = ''
      while (!heard.includes('ready')) heard += (await reader.read()).value

      expect(await write('one')).toBe('written')

      // The subscriber still hears its own session, which then ends
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read())
        heard += chunk.value
      expect(
        heard
          .trim()
          .split('\n')
          .map((line) => line.trim())
      ).toEqual(['ready', ...across, `${type}.own`])

      expect(await write('two')).toBe('written')
      expect(await write('three')).toBe('written')
      const ids = await (await call('b', `/ids?host=${host}&type=${type}`)).json()
      expect(ids).toEqual(['one', 'two', 'three'])
    }
  )

  it('does not make writers wait for requests that ended while their handlers ran', async () => {
    // One more than a provider runs at once
    for (let i = 0; i < 11; i++) {
      expect(await (await call('a', '/leave?host=worker&type=Left')).text()).toBe('left')
    }
    const written = call('b', '/write?host=worker&type=Left&id=one').then((r) => r.text())
    const late = new Promise((resolve) => setTimeout(resolve, 5_000, 'still waiting'))
    expect(await Promise.race([written, late])).toBe('written')
  })

  it.each([
    { host: 'worker', heard: ['Two.own'] },
    { host: 'durable', heard: ['Two.other', 'Two.own'] },
  ])('a $host host tells a handler of $heard', async ({ host, heard }) => {
    expect(await (await call('a', `/two?host=${host}&type=Two`)).json()).toEqual(heard)
  })

  describe('a durable host', () => {
    const write = async (type: string, id: string) =>
      (await call('b', `/write?host=durable&type=${type}&id=${id}`)).text()

    it('stores a write whose subscriber disconnects while its handler runs', async () => {
      const listening = await call('a', '/subscribe?host=durable&type=Gone&stay=1500')
      const reader = listening.body!.getReader()
      await reader.read()
      const started = Date.now()
      const written = write('Gone', 'one')
      while (!(await reader.read()).done);
      expect(await written).toBe('written')
      // It ended with the connection, not with the limit
      expect(Date.now() - started).toBeGreaterThan(200)
      expect(Date.now() - started).toBeLessThan(5_000)
      expect(await write('Gone', 'two')).toBe('written')
    })

    it('still reports an error that a handler throws', async () => {
      const listening = await call('a', '/subscribe?host=durable&type=Failing&throw&stay=1500')
      const reader = listening.body!.getReader()
      await reader.read()
      expect(await write('Failing', 'one')).toContain('handler failed')
      expect(await write('Failing', 'two')).toContain('handler failed')
      while (!(await reader.read()).done);
      expect(await write('Failing', 'three')).toBe('written')
    })
  })
})
