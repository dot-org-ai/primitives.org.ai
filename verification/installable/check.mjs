// Installs every public package with npm, as a user would, and imports each of its entry points.
// A package with a script of its name in this folder is also used, with the newest versions of its
// dependencies that its ranges allow. The lockfile can have older ones.
//
// Packages are packed with the manifest that scripts/publish.ts would send. A local registry serves
// those tarballs and sends npm to the public registry for everything else. Nothing is published.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises'
import { createServer } from 'node:http'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  getPackageDirs,
  isPublishable,
  manifestProblems,
  readPackageJson,
  rootDir,
  toPublishedManifest,
} from '../../scripts/packages.ts'

// Entry points that Node cannot import on its own, with the error that proves it. The check looks
// for their files, and fails if one of them is gone or gives another result.
const worker = /'cloudflare:/
const notForNode = new Map([
  ['ai-evaluate/worker', worker],
  ['ai-evaluate/static/capnweb.mjs', worker],
  // Imports its neighbor by the name that the Worker gives it
  ['ai-evaluate/static/index.mjs', /'capnweb\.js'/],
  // Only runs inside Vitest
  ['ai-database/tests', /^Vitest failed to access its internal state/],
  ['ai-props/rpc', worker],
  ['ai-props/worker', worker],
  ['ai-providers/worker', worker],
  ['ai-tests', worker],
  ['ai-tests/local', worker],
  ['ai-tests/worker', worker],
  ['ai-workflows/worker', worker],
  ['autonomous-agents/worker', worker],
  ['digital-objects/durable-worker', worker],
  ['digital-objects/worker', worker],
  ['digital-products/worker', worker],
  ['digital-tasks/worker', worker],
  ['digital-tools/worker', worker],
  ['digital-workers/worker', worker],
  ['human-in-the-loop/worker', worker],
])

// Load in Node, but their types need those of Workers, and sometimes of an optional peer
const needsWorkerTypes = new Map([
  ['ai-evaluate/codemode', ['@cloudflare/codemode']],
  // Take the types of agents and goals from ./worker
  ['autonomous-agents/client', []],
  ['autonomous-agents/client/core', []],
  ['autonomous-agents/transports/rpc', []],
  ['digital-objects/ns', []],
])

// Packages of others whose declarations have errors of their own. Errors anywhere else count.
const brokenDeclarations = new Set([
  // Reached through `rpc.do`, from ./client and ./transports/rpc
  '@dotdo/capnweb',
  '@dotdo/types',
  'capnweb',
  'rpc.do',
  // Reached from ai-database/docs-rels
  'drizzle-orm',
  // Its only entry point with the payment types also names D1Database
  'id.org.ai',
])

// TypeScript as a user has it, except that skipLibCheck is off
const { typescript, '@types/node': node } = readPackageJson(rootDir).devDependencies
const compiler = [`typescript@${typescript}`, `@types/node@${node}`]
// The version this repository builds with
const workersTypes = '@cloudflare/workers-types@4.20251202.0'
const compilerOptions = {
  target: 'ES2022',
  module: 'NodeNext',
  strict: true,
  skipLibCheck: false,
  noEmit: true,
}

const needsWorker = new Set(
  [...notForNode].filter(([, error]) => error === worker).map(([entry]) => entry)
)

const npmjs = 'https://registry.npmjs.org/'
const minutes = 60_000

// pnpm passes its own settings to scripts as npm_* variables. A user's npm does not have them.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^npm_/i.test(key)))

/** Runs a command and returns its exit code. npm can fail without printing a reason. */
function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    const timer = setTimeout(() => child.kill('SIGKILL'), 5 * minutes)
    let output = ''
    child.stdout.on('data', (data) => (output += data))
    child.stderr.on('data', (data) => (output += data))
    child.on('error', reject)
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      resolve({ code: code ?? signal, output: output.trim() })
    })
  })
}

const tail = (output) => output.split('\n').slice(-15).join('\n') || '(no output)'

async function mustRun(command, args, cwd) {
  const { code, output } = await run(command, args, cwd)
  if (code !== 0) throw Error(`${command} ${args[0]} exited with ${code}\n${tail(output)}`)
}

async function forEachInParallel(items, limit, task) {
  const queue = [...items]
  const worker = async () => {
    while (queue.length) await task(queue.shift())
  }
  await Promise.all(Array.from({ length: limit }, worker))
}

/** Packs a package with its published manifest, and leaves the workspace as it is. */
async function pack({ dir, manifest }, work) {
  await mkdir(work)
  await mustRun('npm', ['pack', '--pack-destination', work], dir)
  const [packed] = await readdir(work)
  await mustRun('tar', ['-xzf', packed], work)
  const unpacked = join(work, 'package')
  await writeFile(join(unpacked, 'package.json'), JSON.stringify(manifest, null, 2))
  await mustRun('npm', ['pack', '--ignore-scripts', '--pack-destination', work], unpacked)
  return readFile(join(work, packed))
}

/** A registry with the local packages. Their older versions and all other packages are npm's. */
async function serveRegistry(packages) {
  const local = new Map(packages.map((item) => [item.manifest.name, item]))
  const server = createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(request.url.slice(1))
      const tarball = local.get(path.replace(/\.tgz$/, ''))
      if (path.endsWith('.tgz') && tarball) return response.end(tarball.tarball)
      if (!local.has(path)) {
        return response.writeHead(302, { location: npmjs + request.url.slice(1) }).end()
      }
      const { manifest } = local.get(path)
      const { address, port } = server.address()
      const dist = {
        tarball: `http://${address}:${port}/${encodeURIComponent(path)}.tgz`,
        integrity: local.get(path).integrity,
      }
      const published = await fetch(npmjs + encodeURIComponent(path))
      if (!published.ok && published.status !== 404) throw Error(`npm answered ${published.status}`)
      const { versions } = published.ok ? await published.json() : { versions: {} }
      versions[manifest.version] = { ...manifest, dist }
      // Another run may use the same port for other tarballs
      response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      const tags = { latest: manifest.version }
      response.end(JSON.stringify({ name: path, 'dist-tags': tags, versions }))
    } catch (error) {
      response.writeHead(502).end(String(error))
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return server
}

const targets = (value) =>
  typeof value === 'string' ? [value] : Object.values(value ?? {}).flatMap(targets)

/** The file that `import` loads for an entry of `exports`. */
function importTarget(value) {
  if (typeof value === 'string') return value
  for (const [condition, target] of Object.entries(value ?? {})) {
    if (!['node', 'import', 'default'].includes(condition)) continue
    const found = importTarget(target)
    if (found) return found
  }
}

// Writes its results to a file, so that a package that ends the process does not look importable.
const importer = `
import { writeFileSync } from 'node:fs'
const failures = {}
for (const entry of process.argv.slice(2)) {
  try {
    await import(entry)
  } catch (error) {
    failures[entry] = { code: error?.code, message: String(error?.message ?? error) }
  }
}
writeFileSync('failures.json', JSON.stringify(failures))
process.exit(0)
`

/** Imports the entry points in one process and returns the errors by entry point. */
async function importAll(entries, work) {
  const results = join(work, 'failures.json')
  await rm(results, { force: true })
  const { code, output } = await run(process.execPath, ['import.mjs', ...entries], work)
  if (code !== 0 || !existsSync(results)) throw Error(`import exited with ${code}\n${tail(output)}`)
  return JSON.parse(await readFile(results, 'utf8'))
}

const packageOf = (error) => {
  const [scope, name] = error.split('(')[0].split('node_modules/').at(-1).split('/')
  return scope.startsWith('@') ? `${scope}/${name}` : scope
}

/** Type-checks a program that imports the entry points, and every declaration they reach. */
async function typeErrors(entries, options, work) {
  if (!entries.length) return []
  const imports = entries.map((entry, index) => `export * as entry${index} from '${entry}'`)
  await writeFile(join(work, 'types.ts'), imports.join('\n'))
  const config = { compilerOptions: { ...compilerOptions, ...options }, files: ['types.ts'] }
  await writeFile(join(work, 'tsconfig.json'), JSON.stringify(config))
  const tsc = join('node_modules', 'typescript', 'bin', 'tsc')
  const { code, output } = await run(process.execPath, [tsc, '--pretty', 'false'], work)
  if (code === 0) return []
  const errors = output.split('\n').filter((line) => /error TS\d+/.test(line))
  if (!errors.length) return [`tsc exited with ${code}\n${tail(output)}`]
  return errors
}

/** Installs one package in an empty folder and returns what is wrong with it. */
async function check({ manifest }, work, registry) {
  const { name, version, exports, peerDependencies, peerDependenciesMeta } = manifest
  await mkdir(work)
  await writeFile(join(work, 'package.json'), '{ "private": true, "type": "module" }')
  await writeFile(join(work, 'empty.npmrc'), '')
  await writeFile(join(work, 'import.mjs'), importer)
  const flags = ['--no-audit', '--no-fund', '--ignore-scripts', '--replace-registry-host=never']
  flags.push(`--registry=${registry}`, `--userconfig=${join(work, 'empty.npmrc')}`)
  await mustRun('npm', ['install', `${name}@${version}`, ...flags], work)

  const installed = join(work, 'node_modules', name)
  const entries = typeof exports === 'object' ? exports : { '.': exports ?? manifest.main }
  const problems = targets([entries, manifest.main, manifest.types, manifest.bin])
    .filter((file, index, all) => all.indexOf(file) === index)
    .filter((file) => !existsSync(join(installed, file)))
    .map((file) => `${file} is not in the package`)

  const importable = Object.entries(entries)
    .filter(([, target]) => /\.[cm]?js$/.test(importTarget(target) ?? ''))
    .map(([path]) => name + path.slice(1))
  let failures = await importAll(importable, work)
  // Some entry points say that they need an optional peer. Install those and try again.
  const peers = Object.entries(peerDependencies ?? {}).filter(
    ([peer]) =>
      peerDependenciesMeta?.[peer]?.optional &&
      Object.values(failures).some(({ message }) => message.includes(`package '${peer}'`))
  )
  if (peers.length) {
    await mustRun('npm', ['install', ...peers.map((peer) => peer.join('@')), ...flags], work)
    failures = await importAll(importable, work)
  }
  for (const entry of importable) {
    const failure = failures[entry]
    const message = failure && `${failure.code ?? ''} ${failure.message}`.trim()
    const expected = notForNode.get(entry)
    notForNode.delete(entry)
    if (expected && !expected.test(failure?.message)) {
      problems.push(`${entry} is in notForNode, but importing it gives: ${message ?? 'no error'}`)
    } else if (failure && !expected) {
      problems.push(`import of ${entry} failed: ${message}`)
    }
  }

  const use = join(import.meta.dirname, `${name}.mjs`)
  if (existsSync(use)) {
    await copyFile(use, join(work, 'use.mjs'))
    const { code, output } = await run(process.execPath, ['use.mjs'], work)
    if (code !== 0) problems.push(`using ${name} failed with ${code}\n${tail(output)}`)
  }

  const typed = Object.entries(entries)
    .filter(([, target]) => target?.types)
    .map(([path]) => name + path.slice(1))
  if (!typed.length) return problems
  await mustRun('npm', ['install', ...compiler, ...flags], work)
  const inNode = typed.filter((entry) => !needsWorker.has(entry) && !needsWorkerTypes.has(entry))
  const nodeErrors = await typeErrors(inNode, { types: ['node'] }, work)
  problems.push(...nodeErrors.filter((error) => !brokenDeclarations.has(packageOf(error))))
  if (inNode.length < typed.length) {
    const typePeers = typed.flatMap((entry) => needsWorkerTypes.get(entry) ?? [])
    const wanted = typePeers.map((peer) => `${peer}@${peerDependencies[peer]}`)
    await mustRun('npm', ['install', workersTypes, ...wanted, ...flags], work)
    // The types of Workers, Node and the DOM contradict each other, so only our own errors count
    const types = ['@cloudflare/workers-types', 'node']
    const options = { types, lib: ['ES2022', 'ESNext.Disposable'] }
    const workerErrors = await typeErrors(typed, options, work)
    problems.push(...workerErrors.filter((error) => versions.has(packageOf(error))))
  }
  return problems
}

const started = Date.now()
const workspace = getPackageDirs().map((dir) => ({ dir, pkg: readPackageJson(dir) }))
const versions = new Map(workspace.map(({ pkg }) => [pkg.name, pkg.version]))
const unpublished = new Set(
  workspace.filter(({ pkg }) => !isPublishable(pkg)).map(({ pkg }) => pkg.name)
)
const packages = workspace
  .filter(({ pkg }) => isPublishable(pkg))
  .map(({ dir, pkg }) => ({ dir, manifest: toPublishedManifest(pkg, versions) }))

// Outside the workspace, so that nothing resolves from its node_modules
const directory = await realpath(await mkdtemp(join(tmpdir(), 'installable-')))
const parallel = Math.max(2, Math.min(8, availableParallelism()))
let server
let failed = 0
try {
  await forEachInParallel(packages, parallel, async (item) => {
    const work = join(directory, 'pack-' + item.manifest.name.replace('/', '-'))
    item.tarball = await pack(item, work)
    item.integrity = 'sha512-' + createHash('sha512').update(item.tarball).digest('base64')
  })
  server = await serveRegistry(packages)
  const registry = `http://127.0.0.1:${server.address().port}/`
  await forEachInParallel(packages, parallel, async (item) => {
    const { name, version } = item.manifest
    const work = join(directory, 'install-' + name.replace('/', '-'))
    const problems = manifestProblems(item.manifest, unpublished)
    problems.push(...(await check(item, work, registry).catch(({ message }) => [message])))
    await rm(work, { recursive: true, force: true })
    if (problems.length) failed++
    console.log(`${problems.length ? 'FAIL' : 'PASS'} ${name}@${version}`)
    for (const problem of problems) console.log('  ' + problem.replaceAll('\n', '\n    '))
  })
  if (!failed && notForNode.size) {
    failed++
    console.log(`FAIL notForNode lists unknown entry points: ${[...notForNode.keys()].join(', ')}`)
  }
} finally {
  server?.closeAllConnections()
  server?.close()
  await rm(directory, { recursive: true, force: true })
}
const seconds = Math.round((Date.now() - started) / 1000)
console.log(`${packages.length} packages, ${failed} failed, ${seconds} s`)
process.exitCode = failed ? 1 : 0
