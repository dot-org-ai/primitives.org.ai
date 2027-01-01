/**
 * Finds the common ways to a test that calls a real service. It reads the text of the files, so it
 * cannot see:
 *
 * - a config that reads credentials from a file with code of its own
 * - a check for a key that is in another file, or whose name is put together
 * - a check as `key ? it : it.skip` or `key && it()`, in an `if` over several lines, with an early
 *   return or a destructured `process.env`, or for a token that is not named `*_API_KEY`
 * - `tsx --test`, which runs tests as `node --test` does
 * - a binding that is added by a function in another file, or with a plugin such as `cloudflareTest()`
 * - what `packages/config/testing/refuse-network.ts` does not see, which that file says
 */
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const read = (path) => readFileSync(join(root, path), 'utf8')
const withoutComments = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)(?:\/\/|#).*$/gm, '$1')
const readCode = (path) => withoutComments(read(path))

/** The binding calls the Cloudflare account of the machine, and the guard does not see that */
const bindsAI = (code) => /(?:^|[{,\s])["']?ai["']?\s*[:=]\s*(?:\{|["'])|^\s*\[ai\]/m.test(code)

/** Loads a file with credentials, other than `prepareModelEnvironment()`, which does so in live runs only */
const loadsEnvFile = (code) => /\bdotenv\b|\bloadEnv(?:File)?\b|--env-file|\benvDir\b/.test(code)

/** Suites of `node --test`, which no guard keeps offline. They call nothing outside. */
const nodeSuites = ['packages/config', 'packages/digital-specs']

/** Runs that ask real services on purpose. Only their own script starts them. */
const asksRealServices = [
  /^packages\/ai-evaluate\/vitest\.live\.config\.ts$/, // npm and esm.sh, without credentials
  /^packages\/ai-primitives\/e2e\//, // Deployed Workers
]

/** The config of a call of Vitest */
const configOf = (run) => run.match(/(?:--config|-c)[ =]["']?([^\s"']+)/)?.[1] ?? 'vitest.config.ts'

/** Whether a script asks real models, though its name does not say so */
const isLiveUnasked = (name, script) =>
  !/^test:(?:live|evals)(?::|$)/.test(name) && /AI_LIVE_TESTS|\btest:(?:live|evals)\b/.test(script)

/** The variables for services that code reads, also those that it names in a table */
const variablesIn = (code) =>
  [
    ...code.matchAll(/["']([A-Z][A-Z0-9_]*_BASE_URL)["']/g),
    ...code.matchAll(
      /(?:process\.env|env\?*\.?|getEnv)[.[(]+["']?([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|URL|GATEWAY))\b/g
    ),
  ].map(([, name]) => name)

/** Variables that the search below finds, but that lead to no service, such as `SITE_URL` */
const notForServices = [
  // A constant of ai-evaluate with the name of a binding
  'SDK_BINDING_KEY',
]

const packages = [
  ...readdirSync(join(root, 'packages')).map((name) => `packages/${name}`),
  'examples',
]
const suites = packages.flatMap((dir) => {
  if (!existsSync(join(root, dir, 'package.json'))) return []
  const { scripts = {} } = JSON.parse(read(`${dir}/package.json`))
  const runs = Object.values(scripts).flatMap((script) => script.match(/\bvitest\b[^&|;]*/g) ?? [])
  return [...new Set(runs.map(configOf))].map((config) => `${dir}/${config}`)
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

    const config = readCode(suite)
    assert.ok(!loadsEnvFile(config), 'load .env with prepareModelEnvironment() only')
    assert.ok(!bindsAI(config), 'bind a stub, not Workers AI')
    if (wrangler) {
      const path = relative(root, join(cwd, wrangler))
      assert.ok(!bindsAI(readCode(path)), `${path} binds Workers AI`)
      // Wrangler loads .dev.vars and .env next to its file, and people keep theirs in the package
      assert.match(
        relative(cwd, join(root, path)),
        /^test\//,
        'use a Wrangler file in test/, or none'
      )
    }
  })
}

/** Whether a key in the environment decides that a test runs */
function runsByKey(text) {
  const code = withoutComments(text)
  if (/AI_LIVE_TESTS|live(?:Model|Provider|Sonnet)?SkipReason/.test(code)) return false
  const key = String.raw`process\.env(?:\.|\[\s*["'])(?:\w+_API_KEY|AI_GATEWAY_URL)\b(?!["'\]]*\s*=[^=])`
  return (
    new RegExp(key).test(code) &&
    (/\b(?:skipIf|runIf)\(/.test(code) || new RegExp(String.raw`\bif\s*\([^)\n]*${key}`).test(code))
  )
}

test('a key alone does not turn on a test that calls a model', () => {
  const found = packages
    .filter((dir) => existsSync(join(root, dir, 'test')))
    .flatMap((dir) =>
      readdirSync(join(root, dir, 'test'), { recursive: true })
        .filter((file) => file.endsWith('.test.ts'))
        .map((file) => `${dir}/test/${file}`)
    )
    .filter((file) => runsByKey(read(file)))
  assert.deepEqual(
    found,
    [],
    'use liveSkipReason() of ai-functions/test/support/model-environment.ts'
  )
})

test('a package with node --test is known to stay offline', () => {
  const found = packages.filter((dir) => {
    if (!existsSync(join(root, dir, 'package.json'))) return false
    const { scripts = {} } = JSON.parse(read(`${dir}/package.json`))
    return Object.values(scripts).some((script) => /\bnode\b[^&|;]*--test\b/.test(script))
  })
  assert.deepEqual(
    found,
    nodeSuites,
    'no guard covers these tests: check them, then add the package'
  )
})

test('no script loads a file with credentials', () => {
  for (const dir of packages.filter((each) => existsSync(join(root, each, 'package.json')))) {
    const { scripts = {} } = JSON.parse(read(`${dir}/package.json`))
    const tests = Object.entries(scripts).filter(([name]) => name.startsWith('test'))
    for (const [name, script] of tests) assert.ok(!loadsEnvFile(script), `${dir}: ${name}`)
  }
})

test('the variables for services that the packages read are removed', () => {
  const { stdout } = spawnSync('git', ['ls-files', 'packages/*/src/*.ts'], {
    cwd: root,
    encoding: 'utf8',
  })
  const names = stdout
    .split('\n')
    .filter((file) => file && !/\.(?:test|d)\.ts$/.test(file))
    .flatMap((file) => variablesIn(readCode(file)))
  assert.ok(names.includes('OPENAI_API_KEY'), 'the variables are not found')
  const list = read('packages/ai-functions/test/support/model-environment.ts')
  const missing = [...new Set(names)].filter(
    (name) => !notForServices.includes(name) && !list.includes(`'${name}'`)
  )
  assert.deepEqual(
    missing,
    [],
    'If one leads to a service or holds a credential, add it to MODEL_VARIABLES in ' +
      'ai-functions/test/support/model-environment.ts. If not, add it to notForServices in this file'
  )
})

test('only test:live and test:evals call real models', () => {
  for (const dir of ['.', ...packages]) {
    if (!existsSync(join(root, dir, 'package.json'))) continue
    const { scripts = {} } = JSON.parse(read(`${dir}/package.json`))
    const found = Object.keys(scripts).filter((name) => isLiveUnasked(name, scripts[name]))
    assert.deepEqual(found, [], `${dir}: a normal run must stay offline`)
  }
})

test('the checks find what they look for', () => {
  for (const config of ['--config "a.ts"', "-c 'a.ts'", '--config=a.ts', '--config="a.ts" b']) {
    assert.equal(configOf(`vitest run ${config}`), 'a.ts', config)
  }
  for (const [name, script] of [
    ['test', 'AI_LIVE_TESTS=true vitest run'],
    ['test:worker', 'cross-env AI_LIVE_TESTS=true vitest run'],
    ['test', 'vitest run && pnpm test:live'],
    ['test:livery', 'AI_LIVE_TESTS=true vitest run'],
  ]) {
    assert.ok(isLiveUnasked(name, script), `${name}: ${script}`)
  }
  for (const name of ['test:live', 'test:evals', 'test:evals:define']) {
    assert.ok(!isLiveUnasked(name, 'AI_LIVE_TESTS=true vitest run'), name)
  }
  assert.ok(!isLiveUnasked('test', 'vitest run'))
  assert.deepEqual(variablesIn("env.A_KEY; getEnv('B_URL'); { openai: 'C_BASE_URL' }"), [
    ...['C_BASE_URL', 'A_KEY', 'B_URL'],
  ])
  const key = "process.env['OPENAI_API_KEY']"
  for (const code of [
    `describe.skipIf(!${key})`,
    'it.runIf(process.env["OPENAI_API_KEY"])',
    'if (process.env.OPENAI_API_KEY) it("asks")',
    `describe.skipIf(!${key}) // not AI_LIVE_TESTS`,
  ]) {
    assert.ok(runsByKey(code), code)
  }
  for (const code of [
    `${key} = 'made-up'`,
    `// if (${key})`,
    `skipIf(liveSkipReason('OPENAI_API_KEY'))`,
  ]) {
    assert.ok(!runsByKey(code), code)
  }
  const bindings = [
    '{ "ai": { "binding": "AI" } }',
    '[ai]\nbinding = "AI"',
    "miniflare: { ai: { binding: 'AI' } }",
  ]
  for (const code of bindings) assert.ok(bindsAI(code), code)
  for (const code of ['"main": "x"', 'bindings: { AI: stub }']) assert.ok(!bindsAI(code), code)
  for (const code of ["import 'dotenv/config'", 'loadEnv(mode)', 'node --env-file=.env x']) {
    assert.ok(loadsEnvFile(code), code)
  }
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
