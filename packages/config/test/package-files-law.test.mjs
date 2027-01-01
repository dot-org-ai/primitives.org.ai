// What `npm publish` sends: everything that users need, and nothing else that happens to be in the
// folder. Without a `files` list, npm also takes tests, logs and the files that Git ignores, such as
// a local .env. This packs a copy of each package that has such files. It needs no build: each
// source file stands for its output in dist.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix } from 'node:path'
import { after, test } from 'node:test'
import { promisify } from 'node:util'
import { getPackageDirs, isPublishable, readPackageJson } from '../../../scripts/packages.ts'

const root = mkdtempSync(join(tmpdir(), 'package-files-'))
after(() => rmSync(root, { recursive: true, force: true }))

/** Files that a developer can have in the folder of a package */
const local = [
  '.env',
  '.env.local',
  '.dev.vars',
  '.dev.vars.staging',
  '.wrangler/state/v3/do/data.sqlite',
  '.turbo/turbo-build.log',
  'npm-debug.log',
  'coverage/index.html',
  'src/debug.log',
  'test/planted.test.ts',
]
/** Files that can be in any folder, also in one that a list names */
const anywhere = ['.env', '.env.local', '.env.js', '.dev.vars', '.dev.vars.json', '.wrangler/a.js']
const unwanted =
  /(^|\/)(\.env|\.dev\.vars|\.wrangler|\.turbo|coverage|tests?|__tests__|e2e)([./]|$)|\.log$|\.(test|spec)\.|(^|\/)(vitest|evalite)\.|(^|\/)(spec|[a-z-]+-contracts?)\.mjs$/
// Entry points and sources with such a name that are no tests
const notTests = /^(dist|src)\/tests\.(js|d\.ts|js\.map|d\.ts\.map|ts)$/

const targets = (value) =>
  typeof value === 'string' ? [value] : Object.values(value ?? {}).flatMap(targets)

async function pack(dir, index) {
  const manifest = readPackageJson(dir)
  const copy = join(root, String(index))
  const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: dir,
    encoding: 'utf8',
  })
  const files = tracked.split('\n').filter((file) => file && existsSync(join(dir, file)))
  const output = files
    .filter((file) => /^src\/.*\.tsx?$/.test(file) && !file.endsWith('.d.ts'))
    .flatMap((file) =>
      ['.js', '.js.map', '.d.ts', '.d.ts.map'].map((end) =>
        file.replace(/^src/, 'dist').replace(/\.tsx?$/, end)
      )
    )
  const folders = new Set(
    [...files, ...output].flatMap((file) => {
      const parts = posix.dirname(file).split('/')
      return parts.map((_, index) => parts.slice(0, index + 1).join('/'))
    })
  )
  const planted = [...folders].flatMap((folder) => anywhere.map((file) => `${folder}/${file}`))
  for (const file of [...files, ...output, ...local, ...planted]) {
    mkdirSync(dirname(join(copy, file)), { recursive: true })
    writeFileSync(join(copy, file), '')
  }
  const { name, version, files: list } = manifest
  writeFileSync(join(copy, 'package.json'), JSON.stringify({ name, version, files: list }))
  const { stdout } = await promisify(execFile)('npm', ['pack', '--dry-run', '--json'], {
    cwd: copy,
  })
  const packed = new Set(JSON.parse(stdout)[0].files.map(({ path }) => path))
  return { dir, manifest, files, output, packed }
}

const packages = await Promise.all(
  getPackageDirs()
    .filter((dir) => isPublishable(readPackageJson(dir)))
    .map(pack)
)

/** The problems of all packages, each with the name of its package */
const problems = (find) =>
  packages.flatMap((item) => find(item).map((problem) => `${item.manifest.name}: ${problem}`))

test('every published package lists its files', () => {
  assert.deepEqual(
    problems(({ manifest }) => (manifest.files?.length ? [] : ['has no `files`'])),
    []
  )
})

test('every list ends with what is never published', () => {
  // `npm publish` in a package takes a log in `dist`, and `pnpm pack` a file in a folder with a dot,
  // without the last two.
  const never = ['!**/.*', '!**/.*/**', '!**/*.log']
  assert.deepEqual(
    getPackageDirs()
      .map(readPackageJson)
      .filter(({ private: isPrivate, files }) => files && !isPrivate)
      .filter(({ files }) => files.slice(-3).join() !== never.join())
      .map(({ name }) => name),
    []
  )
})

test('every list has the changelog, also before there is one', () => {
  assert.deepEqual(
    problems(({ manifest }) =>
      manifest.files?.includes('CHANGELOG.md') ? [] : ['has no CHANGELOG.md in `files`']
    ),
    []
  )
})

test('no test, log or local file is published', () => {
  assert.deepEqual(
    problems(({ packed }) =>
      [...packed].filter((file) => unwanted.test(file) && !notTests.test(file))
    ),
    []
  )
})

test('every entry point is published', () => {
  assert.deepEqual(
    problems(({ manifest: { exports, bin, main, types }, packed }) =>
      targets([exports, bin, main, types])
        .map((file) => posix.normalize(file))
        .filter((file) => !packed.has(file))
    ),
    []
  )
})

test('the output is published with the sources that its source maps name', () => {
  assert.deepEqual(
    problems(({ files, output, packed }) =>
      [...output, ...files.filter((file) => file.startsWith('src/'))].filter(
        (file) => !packed.has(file)
      )
    ),
    []
  )
})

test('every file that a source imports is published', () => {
  assert.deepEqual(
    problems(({ dir, files, packed }) =>
      files
        .filter((file) => /^src\/.*\.tsx?$/.test(file))
        .flatMap((file) => {
          const text = readFileSync(join(dir, file), 'utf8').replace(/^\s*\/\/.*$/gm, '')
          return (
            [...text.matchAll(/^(?:import|export)\b[^'"]*?from '(\.[^']+)'/gm)]
              .map(([, path]) => posix.join(posix.dirname(file), path))
              .filter((path) => !path.startsWith('src/'))
              // The types of an imported .js file are in the .d.ts file beside it
              .flatMap((path) => [path, path.replace(/\.js$/, '.d.ts')])
              .filter((path) => !packed.has(path) && (files.includes(path) || path.endsWith('.js')))
              .map((path) => `${file} imports ${path}`)
          )
        })
    ),
    []
  )
})

test('the changelog, the license and what the README links to or names are published', () => {
  assert.deepEqual(
    problems(({ dir, files, packed }) => {
      const readme = readFileSync(join(dir, 'README.md'), 'utf8')
      const links = [...readme.matchAll(/\]\((?!https?:|mailto:|#)([^)\s#]+)/g)]
        .map(([, link]) => posix.normalize(link).replace(/\/$/, ''))
        .filter((link) => !link.startsWith('../'))
      // A folder of the package that the text names, such as `harnesses/`, and not as a link
      const folders = [...readme.matchAll(/(?<!\[)`([\w-]+)\/`/g)]
        .map(([, folder]) => folder)
        .filter((folder) => files.some((file) => file.startsWith(`${folder}/`)))
      const always = files.filter((file) => /^(CHANGELOG\.md|LICENSE)$/.test(file))
      return ['README.md', ...always, ...links, ...folders].filter(
        (link) =>
          !packed.has(link) &&
          // A folder: all of its files
          !(
            files.some((file) => file.startsWith(`${link}/`)) &&
            files.every((file) => !file.startsWith(`${link}/`) || packed.has(file))
          )
      )
    }),
    []
  )
})
