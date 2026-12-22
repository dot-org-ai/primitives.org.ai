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
})
