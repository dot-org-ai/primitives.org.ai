import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { staysAlive, withWorkerd } from './support/fake-workerd.mjs'
import { getPackageDirs } from '../../../scripts/packages.ts'

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const here = (path) => fileURLToPath(new URL(path, import.meta.url))
const SUPPORT = JSON.stringify(new URL('./support/fake-workerd.mjs', import.meta.url).href)

/** Whether workerd still runs after its parent has ended */
const outlives = (end, ...args) =>
  withWorkerd(args, async ({ parent, pid }) => {
    const ended = once(parent, 'exit')
    end(parent)
    await ended
    return staysAlive(pid)
  })

const ways = {
  'a rejection that nothing handles': (parent) => parent.stdin.write('x'),
  SIGINT: (parent) => parent.kill('SIGINT'),
  SIGTERM: (parent) => parent.kill('SIGTERM'),
  SIGHUP: (parent) => parent.kill('SIGHUP'),
}
for (const [name, end] of Object.entries(ways)) {
  test(`endWorkerdOnExit: workerd ends with a Vitest that ends by ${name}`, async () => {
    assert.equal(await outlives(end), true, 'without the guard it stays, or this proves nothing')
    assert.equal(await outlives(end, 'guarded'), false)
  })
}

/** Runs a test that starts workerd and then does `then`, and gives the ID of that workerd and the end of the test */
async function endOfTest(then) {
  const script = `
    import { withWorkerd } from ${SUPPORT}
    await withWorkerd([], async ({ pid, parent }) => { console.log(pid); ${then} })
  `
  const run = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const ended = once(run, 'exit')
  const pid = Number(String((await once(run.stdout, 'data'))[0]))
  return { run, ended, pid }
}
const forever = 'await new Promise((resolve) => setTimeout(resolve, 60_000))'

for (const signal of ['SIGKILL', 'SIGTERM', 'SIGINT']) {
  test(`these tests leave no workerd when ${signal} ends them`, async () => {
    const { run, ended, pid } = await endOfTest(`parent.kill('SIGKILL'); ${forever}`)
    run.kill(signal)
    await ended
    assert.equal(await staysAlive(pid), false)
  })
}

test('these tests leave no workerd when they fail', async () => {
  const { ended, pid } = await endOfTest(`throw new Error('failed')`)
  assert.equal((await ended)[0], 1)
  assert.equal(await staysAlive(pid), false)
})

test('endWorkerdOnExit listens once, however often watch mode loads the config again', async () => {
  // Vite puts this file into the config, so each load has a module of its own
  const script = `
    for (let load = 0; load < 12; load++) {
      const url = ${JSON.stringify(pathToFileURL(here('../testing/end-workerd.ts')).href)}
      const { endWorkerdOnExit } = await import(url + '?' + load)
      endWorkerdOnExit()
    }
    console.log(process.listenerCount('exit') + ' ' + process.listenerCount('SIGHUP'))
  `
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', script],
    { cwd: here('..') }
  )
  assert.equal(stdout.trim(), '1 1')
  assert.equal(stderr, '')
})

test('every Workers suite on Vitest 3 ends its runtimes, because that version does not', () => {
  const missing = getPackageDirs().flatMap((dir) => {
    let version
    try {
      version = createRequire(join(dir, 'package.json'))('vitest/package.json').version
    } catch {
      return []
    }
    if (!version.startsWith('3.')) return []
    return ['vitest.config.ts', 'vitest.workers.config.ts']
      .map((name) => join(dir, name))
      .filter((path) => {
        try {
          const source = readFileSync(path, 'utf8')
          return source.includes('defineWorkersConfig') && !/^endWorkerdOnExit\(\)$/m.test(source)
        } catch {
          return false
        }
      })
  })
  assert.deepEqual(missing, [], 'call endWorkerdOnExit() of packages/config/testing/end-workerd.ts')
})

test('next build starts no local runtime for the site, and next dev does', async () => {
  // In a process of its own, with a stand-in for the function that starts Miniflare
  const script = `
    import { registerHooks } from 'node:module'
    globalThis.calls = 0
    registerHooks({
      resolve: (name, context, next) =>
        name === '@opennextjs/cloudflare'
          ? {
              url: 'data:text/javascript,export const initOpenNextCloudflareForDev = () => { globalThis.calls++ }',
              shortCircuit: true,
            }
          : next(name, context),
    })
    const { default: config } = await import(${JSON.stringify(
      pathToFileURL(here('../../../site/next.config.mjs')).href
    )})
    const calls = {}
    for (const phase of ['phase-production-build', 'phase-development-server']) {
      const resolved = typeof config === 'function' ? await config(phase) : config
      if (resolved.reactStrictMode !== true) throw new Error('not the config of the site')
      calls[phase] = globalThis.calls
    }
    console.log('calls ' + JSON.stringify(calls))
  `
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--input-type=module', '-e', script],
    { cwd: here('../../../site') }
  )
  assert.deepEqual(JSON.parse(stdout.match(/^calls (.*)$/m)[1]), {
    'phase-production-build': 0,
    'phase-development-server': 1,
  })
})

/** The entry of each Miniflare that a runner of Workers tests has */
function runnerMiniflares() {
  const runner = '@cloudflare/vitest-pool-workers'
  const paths = getPackageDirs().flatMap((dir) => {
    const { dependencies, devDependencies } = readJson(join(dir, 'package.json'))
    if (!{ ...dependencies, ...devDependencies }[runner]) return []
    // By path, because the exports of the runner differ between its versions. Throws without it.
    const manifest = realpathSync(join(dir, 'node_modules', runner, 'package.json'))
    return [createRequire(manifest).resolve('miniflare')]
  })
  assert.ok(paths.length > 0)
  return new Set(paths)
}

test('the server for the storage of Workers tests keeps idle connections', async () => {
  // Node.js closes a connection that is idle for some seconds. workerd cannot see that while a test
  // computes, and uses the connection for the next change of the storage. That request is lost, and
  // the test fails with "Network connection lost" or "Stack underflow". Newer versions of Miniflare
  // keep the connections, and patches/ has that change for ours.
  for (const path of runnerMiniflares()) {
    const contents = 'export default {}'
    const manifest = { mainModule: 'x.js', modules: { 'x.js': { type: 'esm', contents } } }
    const { version } = createRequire(path)('miniflare/package.json')
    // The alpha of 5.x that the runner uses needs `type`. The stable 5.x refuses it.
    const options = version.startsWith('5.')
      ? {
          workers: [
            { config: { type: 'worker', name: 'x', compatibilityDate: '2026-01-01', manifest } },
          ],
        }
      : { modules: true, script: contents }
    // In a process of its own, because it watches each server that Miniflare makes
    const script = `
      import http from 'node:http'
      import { createRequire } from 'node:module'
      const servers = []
      const { createServer } = http
      http.createServer = (...args) => {
        servers.push(createServer(...args))
        return servers.at(-1)
      }
      const { Miniflare } = createRequire(import.meta.url)(${JSON.stringify(path)})
      const runtime = new Miniflare(${JSON.stringify(options)})
      await runtime.ready
      console.log(servers.map((server) => server.keepAliveTimeout).join())
      await runtime.dispose()
    `
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--input-type=module', '-e', script],
      { cwd: here('..') }
    )
    assert.equal(stdout.trim(), '0', path)
  }
})

/** Loads modules with the Miniflare at `path`. With `refuse`, it can listen on no Unix socket. */
async function loadModules(path, { count, refuse = false }) {
  const imports = Array.from({ length: count }, (_, i) => `import '/m${i}.mjs'`).join('\n')
  const contents = `${imports}\nexport default { fetch: () => new Response('ok') }`
  const { version } = createRequire(path)('miniflare/package.json')
  const worker = version.startsWith('5.')
    ? {
        config: {
          type: 'worker',
          name: 'x',
          compatibilityDate: '2025-01-20',
          manifest: { mainModule: 'x.mjs', modules: { 'x.mjs': { type: 'esm', contents } } },
        },
        dev: { useModuleFallbackService: true },
      }
    : {
        name: 'x',
        compatibilityDate: '2025-01-20',
        modules: [{ type: 'ESModule', path: '/x.mjs', contents }],
        modulesRoot: '/',
        unsafeUseModuleFallbackService: true,
      }
  // In a process of its own, because it watches each server that Miniflare makes
  const script = `
    import { readdirSync, statSync } from 'node:fs'
    import http from 'node:http'
    import { createRequire } from 'node:module'
    import { join } from 'node:path'
    let modules = 0
    let ports = 0
    const { createServer } = http
    http.createServer = (...args) => {
      const server = createServer(...args).on('connection', (socket) => {
        if (socket.remotePort) ports++
      })
      const { listen } = server
      server.listen = function (address, ...rest) {
        if (!${refuse} || typeof address !== 'string') return listen.call(this, address, ...rest)
        process.nextTick(() => this.emit('error', new Error('listen ENOTSUP')))
        return this
      }
      return server
    }
    const { Miniflare, Response } = createRequire(import.meta.url)(${JSON.stringify(path)})
    const runtime = new Miniflare({
      workers: [${JSON.stringify(worker)}],
      unsafeModuleFallbackService(request) {
        modules++
        const name = new URL(request.url).searchParams.get('specifier').slice(1)
        return Response.json({ name, esModule: 'export {}' })
      },
    })
    const response = await runtime.dispatchFetch('http://localhost')
    const text = await response.text()
    const folders = readdirSync(process.env.TMPDIR).filter((name) => name.startsWith('miniflare-'))
    const modes = folders.map((name) => statSync(join(process.env.TMPDIR, name)).mode & 0o777)
    console.log(JSON.stringify({ text, modules, ports, modes }))
    await runtime.dispose()
  `
  // A Unix socket has a path of at most 103 bytes, and the TMPDIR of the caller can be too long
  const folder = mkdtempSync(process.platform === 'win32' ? join(tmpdir(), 'w-') : '/tmp/w-')
  try {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--input-type=module', '-e', script],
      { cwd: here('..'), timeout: 60_000, env: { ...process.env, TMPDIR: folder } }
    )
    const { text, modules, ...rest } = JSON.parse(stdout)
    assert.equal(text, 'ok', path)
    assert.equal(modules, count, path)
    return { version, ...rest }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

test('the modules of a Workers test take no local port each', async () => {
  // A test file loads some 450 modules, and older versions of workerd open a connection for each.
  // The closed connections keep their ports for 30 s on macOS, which has 16,384 of them. Newer
  // versions use one connection, and patches/ gives our Miniflare a Unix socket for the modules.
  const count = 20
  for (const path of runnerMiniflares()) {
    const { version, ports, modes } = await loadModules(path, { count })
    assert.ok(ports <= 3, `${ports} connections for ${count} modules: ${path}`)
    // Who can open the socket can read every module
    if (version.startsWith('4.')) assert.deepEqual(modes, [0o700], path)
  }
})

test('the modules of a Workers test use ports where no Unix socket is possible', async () => {
  for (const path of runnerMiniflares()) await loadModules(path, { count: 3, refuse: true })
})
