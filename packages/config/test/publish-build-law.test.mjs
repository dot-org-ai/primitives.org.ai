// npm never takes the same version twice, so `pnpm publish-packages` must never send an old dist.
// This runs the real script in a small repository, with stand-ins for `npm` and `pnpm`.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const scripts = fileURLToPath(new URL('../../../scripts', import.meta.url))
const manifest = JSON.stringify({ name: 'a', version: '1.0.0', dependencies: { b: 'workspace:*' } })

/** Runs the publish script. `onNpm` says if npm has the versions, `build` is what pnpm does. npm refuses the package `refuses`. */
function publish(t, { build, onNpm = false, refuses = '' }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'publish-law-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (path, text, mode) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text, { mode })
  }
  cpSync(scripts, join(root, 'scripts'), { recursive: true })
  write('package.json', '{"type":"module"}')
  write('examples/package.json', '{"name":"examples","version":"1.0.0","private":true}')
  write('packages/a/package.json', manifest)
  write('packages/a/dist/deleted-source.js', '')
  write('packages/b/package.json', '{"name":"b","version":"2.0.0"}')
  const log = `echo "$(/usr/bin/basename "$0") $*" >> '${root}/log'\n`
  write('bin/pnpm', `#!/bin/sh\n${log}${build}\n`, 0o755)
  write(
    'bin/npm',
    `#!/bin/sh
if [ "$1" = view ]; then exit ${onNpm ? 0 : 1}; fi
${log}if [ "$1" = publish ]; then
  echo "files:" "$(/usr/bin/basename "$PWD")" * dist/* >> '${root}/log'
  if [ -e .turbo ]; then echo 'logs of the build' >> '${root}/log'; fi
  if [ "$(/usr/bin/basename "$PWD")" = '${refuses}' ]; then exit 1; fi
fi
`,
    0o755
  )
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ['--import', import.meta.resolve('tsx'), join(root, 'scripts/publish.ts')],
    // Without `expect` on the PATH, the script calls npm directly
    { cwd: root, env: { PATH: join(root, 'bin') }, encoding: 'utf8' }
  )
  const logFile = join(root, 'log')
  return {
    status,
    output: stdout + stderr,
    calls: existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n') : [],
    manifest: readFileSync(join(root, 'packages/a/package.json'), 'utf8'),
    oldDist: existsSync(join(root, 'packages/a/dist/deleted-source.js')),
  }
}

test('publishing builds first, from an empty dist and without the cache, and deletes the logs', (t) => {
  const build =
    '/bin/mkdir -p packages/a/dist packages/b/dist packages/a/.turbo packages/b/.turbo; echo > packages/a/dist/new.js; echo > packages/b/dist/new.js; echo > packages/a/.turbo/turbo-build.log'
  const { status, calls, output, manifest: after } = publish(t, { build })
  assert.equal(status, 0, output)
  assert.deepEqual(calls, [
    'pnpm build --force',
    'npm whoami',
    // `a` needs `b`, so `b` goes first
    'npm publish --access public',
    'files: b dist package.json dist/new.js',
    'npm publish --access public',
    'files: a dist package.json dist/new.js',
  ])
  assert.equal(after, manifest)
})

test('without its dependency, a package is not published', (t) => {
  const { status, calls, manifest: after } = publish(t, { build: 'exit 0', refuses: 'b' })
  assert.equal(status, 1)
  assert.equal(calls.filter((call) => call.startsWith('npm publish')).length, 1)
  assert.ok(calls.at(-1).startsWith('files: b '))
  assert.equal(after, manifest)
})

test('a failed build publishes nothing', (t) => {
  const { status, calls, output, manifest: after } = publish(t, { build: 'exit 1' })
  assert.equal(status, 1)
  assert.match(output, /The build failed\. Nothing was published\./)
  assert.deepEqual(calls, ['pnpm build --force'])
  assert.equal(after, manifest)
})

test('with nothing to publish, it neither builds nor deletes', (t) => {
  const { status, calls, oldDist, output } = publish(t, { build: 'exit 1', onNpm: true })
  assert.equal(status, 0, output)
  assert.deepEqual(calls, [])
  assert.ok(oldDist)
})
