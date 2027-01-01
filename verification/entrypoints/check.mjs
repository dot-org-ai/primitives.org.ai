// Calls every built WorkerEntrypoint in the workspace over a real service binding in workerd.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { entrypoints, isService, root } from '../../packages/config/test/entrypoints.mjs'
import { runWorkerd } from '../workerd/run.mjs'

// One call per service that needs no outside binding: [method, arguments]
const probes = {
  AgentService: ['list', []],
  DatabaseService: ['get', ['Post', 'missing']],
  DigitalObjectsWorker: ['get', ['missing']],
  DigitalWorkersService: ['list', []],
  HumanReviewWorker: ['getQueue', []],
  ProductService: ['list', []],
  PropsService: ['getCacheSize', []],
  ProviderService: ['listProviders', []],
  TaskService: ['getStatus', ['missing']],
  TestService: ['run', []],
  ToolService: ['has', ['missing']],
  WorkflowService: ['list', []],
}

const services = entrypoints.filter(isService).map(({ path, name }) => ({
  name,
  module: root + path.replace('/src/', '/dist/').replace(/\.ts$/, '.js'),
}))
for (const { name, module } of services) {
  assert.ok(existsSync(module), `${module} is missing: run pnpm build first`)
  assert.ok(probes[name], `Add a probe for ${name}`)
}

// Every service with a Durable Object per scope: its binding, scope variable, class and module
const owners = [
  ['AGENT_STATE', 'AGENT_SCOPE', 'AgentStateDO', 'autonomous-agents'],
  ['HUMAN_REVIEW_STATE', 'HUMAN_REVIEW_SCOPE', 'HumanReviewStateDO', 'human-in-the-loop'],
  ['PRODUCT_CATALOG', 'PRODUCT_SCOPE', 'ProductCatalogDO', 'digital-products'],
  ['TASK_STATE', 'TASK_SCOPE', 'TaskStateDO', 'digital-tasks'],
  ['WORKER_STATE', 'WORKER_SCOPE', 'WorkerStateDO', 'digital-workers'],
  ['WORKFLOW_STATE', 'WORKFLOW_SCOPE', 'WorkflowStateDO', 'ai-workflows'],
].map(([binding, variable, className, name]) => ({
  binding,
  variable,
  className,
  path: `${name}/dist/worker.js`,
}))

const worker = `
${services
  .map(({ name, module }) => `export { ${name} } from ${JSON.stringify(module)}`)
  .join('\n')}
${owners
  .map(({ className, path }) => `export { ${className} } from ${JSON.stringify(root + path)}`)
  .join('\n')}

const attempt = async (call) => {
  try {
    return { value: await call() }
  } catch (error) {
    return { error: String(error) }
  }
}

export default {
  async fetch(request, env, ctx) {
    const { name, method, args } = await request.json()
    // A service binding to this Worker's own entrypoint
    const service = ctx.exports[name]
    return Response.json({
      awaited: await attempt(async () => {
        using core = await service.open()
        return await core[method](...args)
      }),
      pipelined: await attempt(() => service.open()[method](...args)),
      connect: await attempt(async () => {
        using core = await service.connect('default')
        return await core[method](...args)
      }),
    })
  },
}
`
// Databases, objects and the services above refuse to open without a configured namespace or scope
const scope = {
  tenant: 'test-tenant',
  env: 'test',
  ns: 'shop',
  branch: 'main',
  variant: 'control',
}
const config = {
  name: 'entrypoints-test',
  main: 'worker.mjs',
  compatibility_date: '2026-12-03',
  vars: {
    DATABASE_NAMESPACE: 'shop',
    NS_NAMESPACE: 'shop',
    ...Object.fromEntries(owners.map(({ variable }) => [variable, scope])),
  },
  durable_objects: {
    bindings: owners.map(({ binding, className }) => ({ name: binding, class_name: className })),
  },
  migrations: [{ tag: 'v1', new_sqlite_classes: owners.map(({ className }) => className) }],
}

// Inside the workspace, so that workerd finds esbuild
const cache = fileURLToPath(new URL('../../node_modules/.cache', import.meta.url))
await mkdir(cache, { recursive: true })
const directory = await mkdtemp(join(cache, 'entrypoints-'))
try {
  await writeFile(join(directory, 'worker.mjs'), worker)
  await writeFile(join(directory, 'wrangler.jsonc'), JSON.stringify(config))
  const url = pathToFileURL(join(directory, 'wrangler.jsonc'))
  await runWorkerd(url, directory, async (request) => {
    for (const { name } of services) {
      const [method, args] = probes[name]
      const body = JSON.stringify({ name, method, args })
      const { awaited, pipelined, connect } = await request('/', 'POST', 200, body)
      assert.equal(awaited.error, undefined, `${name}: (await open()).${method}()`)
      assert.equal(pipelined.error, undefined, `${name}: open().${method}()`)
      // The reason open() exists. If this ever passes, connect() can be used again.
      assert.ok(connect.error, `${name}: connect() reached the entrypoint`)
    }
    console.log(`PASS open() works over a service binding on ${services.length} entrypoints`)
  })
} finally {
  await rm(directory, { recursive: true, force: true })
}
