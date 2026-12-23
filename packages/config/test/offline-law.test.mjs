import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const read = (path) => readFileSync(join(root, path), 'utf8')

/** Runs that ask real services on purpose. Only their own script starts them. */
const asksRealServices = [
  /^packages\/ai-evaluate\/vitest\.live\.config\.ts$/, // npm and esm.sh, without credentials
  /^packages\/ai-primitives\/e2e\//, // Deployed Workers
]

const packages = [
  ...readdirSync(join(root, 'packages')).map((name) => `packages/${name}`),
  'examples',
]
const suites = packages.flatMap((dir) => {
  if (!existsSync(join(root, dir, 'package.json'))) return []
  const { scripts = {} } = JSON.parse(read(`${dir}/package.json`))
  const runs = Object.values(scripts).flatMap((script) => script.match(/\bvitest\b[^&|;]*/g) ?? [])
  const configs = runs.map((run) => run.match(/--config[ =](\S+)/)?.[1] ?? 'vitest.config.ts')
  return [...new Set(configs)].map((config) => `${dir}/${config}`)
})
const offline = suites.filter((suite) => !asksRealServices.some((pattern) => pattern.test(suite)))

const madeUp = {
  ANTHROPIC_API_KEY: 'made-up',
  OPENAI_API_KEY: 'made-up',
  OPENROUTER_API_KEY: 'made-up',
  CLOUDFLARE_API_TOKEN: 'made-up',
}

/** Loads a Vitest config as Vitest does, and says what a test of that suite would find */
const load = `
  import { createRequire } from 'node:module'
  import { pathToFileURL } from 'node:url'
  const [config, keys] = process.argv.slice(-2)
  const vitest = createRequire(config).resolve('vitest/package.json')
  const vite = createRequire(vitest).resolve('vite/package.json')
  const { loadConfigFromFile } = await import(new URL('./dist/node/index.js', pathToFileURL(vite)))
  const loaded = await loadConfigFromFile({ command: 'serve', mode: 'test' }, config)
  const { setupFiles = [], poolOptions } = loaded.config.test
  const { wrangler } = (await poolOptions?.workers) ?? {}
  console.log('RESULT' + JSON.stringify({
    keys: keys.split(',').filter((key) => process.env[key] !== undefined),
    setupFiles: [setupFiles].flat(),
    wrangler: wrangler?.configPath,
  }))
  process.exit()
`

async function inspect(suite) {
  const cwd = dirname(join(root, suite))
  const { AI_LIVE_TESTS: _, ...environment } = process.env
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--input-type=module', '-e', load, join(root, suite), Object.keys(madeUp).join()],
    { cwd, env: { ...environment, ...madeUp } }
  )
  const found = JSON.parse(stdout.slice(stdout.indexOf('RESULT') + 6))
  return { ...found, cwd }
}

test('the suites of the repository are found', () => {
  assert.ok(offline.length > 30, `only ${offline.length} suites`)
  for (const suite of suites) assert.ok(existsSync(join(root, suite)), `${suite} is missing`)
})

for (const suite of offline) {
  test(`${suite} removes model keys and refuses the network`, async () => {
    const { keys, setupFiles, wrangler, cwd } = await inspect(suite)
    assert.deepEqual(keys, [], 'call prepareModelEnvironment([]) in the config')

    const guards = setupFiles.filter((file) =>
      /^\s*refuseNetwork\(afterEach\)/m.test(readFileSync(join(cwd, file), 'utf8'))
    )
    assert.equal(guards.length, 1, 'add ./test/support/offline.ts to setupFiles')

    // The binding calls the Cloudflare account of the machine, and the guard does not see that
    if (wrangler) {
      const path = join(cwd, wrangler)
      assert.doesNotMatch(
        readFileSync(path, 'utf8'),
        /^\s*(?:"ai"\s*:|\[ai\])/m,
        relative(root, path)
      )
    }
  })
}

test('a key alone does not turn on a test that calls a model', () => {
  const key = /process\.env(?:\.|\[')(?:\w+_API_KEY|AI_GATEWAY_URL)\b/
  const found = packages
    .filter((dir) => existsSync(join(root, dir, 'test')))
    .flatMap((dir) =>
      readdirSync(join(root, dir, 'test'), { recursive: true })
        .filter((file) => file.endsWith('.test.ts'))
        .map((file) => `${dir}/test/${file}`)
    )
    .filter((file) => {
      const text = read(file)
      return /\b(?:skipIf|runIf)\(/.test(text) && key.test(text) && !/AI_LIVE_TESTS|liveSkipReason/.test(text)
    })
  assert.deepEqual(
    found,
    [],
    'use liveSkipReason() of ai-functions/test/support/model-environment.ts'
  )
})

test('a change to the guard runs every suite again', () => {
  const { tasks } = JSON.parse(read('turbo.json'))
  for (const [name, { inputs = [], cache }] of Object.entries(tasks)) {
    if (!/(?:^|#)test$/.test(name) || cache === false) continue
    for (const file of ['config/testing/*.ts', 'ai-functions/test/support/model-environment.ts']) {
      assert.ok(
        inputs.some((input) => input.endsWith(`/${file}`)),
        `${name} has no input ${file}`
      )
    }
  }
})
