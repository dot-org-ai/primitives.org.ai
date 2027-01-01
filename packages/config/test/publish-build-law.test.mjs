// npm never takes the same version twice, so `pnpm publish-packages` must never send an old dist.
// This runs the real script in a small repository, with stand-ins for `npm` and `pnpm`. Git is real.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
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
import { delimiter, dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const scripts = fileURLToPath(new URL('../../../scripts', import.meta.url))
const manifest = JSON.stringify({ name: 'a', version: '1.0.0', dependencies: { b: 'workspace:*' } })

const realGit = process.env.PATH.split(delimiter)
  .map((dir) => join(dir, 'git'))
  .find((file) => existsSync(file))

/**
 * A repository with the publish script, on a `main` that its origin has. `build` is what pnpm does,
 * `onNpm` says if npm has the versions, `latest` is the version that npm names for each package, and
 * `viewError` is its answer for a version that it does not give. npm refuses the package `refuses`. `onPublish` is shell code for when npm publishes.
 */
function repository(
  t,
  {
    build = 'exit 0',
    onNpm = false,
    latest = { a: '1.0.0', b: '2.0.0' },
    viewError = 'E404',
    originUrl = 'https://github.com/dot-org-ai/primitives.org.ai.git',
    refuses = '',
    onPublish = '',
  } = {}
) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'publish-law-')))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const root = join(folder, 'repository')
  const write = (path, text, mode) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text, { mode })
  }
  const git = (...args) =>
    execFileSync(realGit, ['-c', 'user.name=a', '-c', 'user.email=a@example.com', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
    })
  cpSync(scripts, join(root, 'scripts'), { recursive: true })
  write('.gitignore', 'dist\n.turbo\n/bin\n/log\n')
  write('package.json', '{"type":"module"}')
  write('examples/package.json', '{"name":"examples","version":"1.0.0","private":true}')
  write('packages/a/package.json', manifest)
  write('packages/a/dist/deleted-source.js', '')
  write('packages/b/package.json', '{"name":"b","version":"2.0.0"}')
  const log = `echo "$(/usr/bin/basename "$0") $*" >> '${root}/log'\n`
  write(
    'bin/git',
    `#!/bin/sh
if [ "$1 $2" = 'remote get-url' ]; then echo '${originUrl}'; exit; fi
exec '${realGit}' "$@"
`,
    0o755
  )
  write('bin/pnpm', `#!/bin/sh\n${log}${build}\n`, 0o755)
  write(
    'bin/npm',
    `#!/bin/sh
if [ "$1" = view ]; then
  case "$2" in
    a) echo '${latest.a ?? ''}'; exit ${latest.a ? 0 : 1};;
    b) echo '${latest.b ?? ''}'; exit ${latest.b ? 0 : 1};;
  esac
  if ${onNpm ? 'true' : 'false'}; then echo "$2" | /usr/bin/sed 's/.*@//'; exit 0; fi
  echo 'npm error code ${viewError}' >&2
  exit 1
fi
${log}if [ "$1" = publish ]; then
  echo "files:" "$(/usr/bin/basename "$PWD")" * dist/* >> '${root}/log'
  if [ -e .turbo ]; then echo 'logs of the build' >> '${root}/log'; fi
  if [ "$(/usr/bin/basename "$PWD")" = '${refuses}' ]; then exit 1; fi
  ${onPublish}
fi
`,
    0o755
  )
  git('init', '--quiet', '--initial-branch=main')
  git('add', '.')
  git('commit', '--quiet', '--no-verify', '--message=first')
  git('clone', '--quiet', '--bare', root, join(folder, 'origin'))
  git('remote', 'add', 'origin', join(folder, 'origin'))

  const command = (cwd) => [
    process.execPath,
    ['--import', import.meta.resolve('tsx'), join(cwd, 'scripts/publish.ts')],
  ]
  // Without `expect` on the PATH, the script calls npm directly
  const options = (cwd, env) => ({ cwd, env: { PATH: join(root, 'bin'), ...env } })
  const logFile = join(root, 'log')
  const after = () => ({
    calls: existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n') : [],
    manifest: readFileSync(join(root, 'packages/a/package.json'), 'utf8'),
    oldDist: existsSync(join(root, 'packages/a/dist/deleted-source.js')),
  })
  return {
    folder,
    root,
    git,
    write,
    after,
    publish({ cwd = root, env } = {}) {
      const { status, stdout, stderr } = spawnSync(...command(cwd), {
        ...options(cwd, env),
        encoding: 'utf8',
      })
      return { status, output: stdout + stderr, ...after() }
    },
    start: () => spawn(...command(root), { ...options(root), stdio: 'ignore' }),
  }
}

const publish = (t, options) => repository(t, options).publish()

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

/** Asserts that the script stopped before it did anything */
function refused({ status, calls, output, oldDist, manifest: after }, reason) {
  assert.equal(status, 1, output)
  assert.match(output, reason)
  assert.deepEqual(calls, [])
  assert.ok(oldDist)
  assert.equal(after, manifest)
}

test('it refuses another branch', (t) => {
  const { git, publish } = repository(t)
  git('switch', '--quiet', '--create', 'side')
  refused(publish(), /The branch is side/)
})

test('it refuses a commit that origin/main does not have', (t) => {
  const { git, publish } = repository(t)
  git('commit', '--quiet', '--no-verify', '--allow-empty', '--message=local')
  refused(publish(), /is not origin\/main/)
})

test('it gets origin/main first, so it refuses a checkout that is behind', (t) => {
  const { git, publish } = repository(t)
  git('commit', '--quiet', '--no-verify', '--allow-empty', '--message=merged')
  git('push', '--quiet', 'origin', 'main')
  git('reset', '--quiet', '--hard', 'HEAD~1')
  git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  refused(publish(), /is not origin\/main/)
})

test('it refuses when it cannot get origin/main', (t) => {
  const { git, publish } = repository(t)
  git('remote', 'set-url', 'origin', '/nowhere')
  refused(publish(), /The state of the checkout is unknown/)
})

test('it refuses a linked worktree', (t) => {
  const { folder, git, publish } = repository(t)
  git('switch', '--quiet', '--create', 'other')
  const linked = join(folder, 'linked')
  git('worktree', 'add', '--quiet', linked, 'main')
  const { status, output, calls } = publish({ cwd: linked })
  assert.equal(status, 1)
  assert.match(output, /linked worktree/)
  assert.doesNotMatch(output, /The branch is/)
  assert.deepEqual(calls, [])
})

test('it refuses a change to a file that is built, and allows unrelated ones', (t) => {
  const { write, publish } = repository(t, { onNpm: true })
  write('notes/a.md', '')
  assert.equal(publish().status, 0)
  write('packages/a/src/new.ts', '')
  refused(publish(), /packages\/a\/src\/new\.ts \(untracked\)/)
})

test('it refuses CI and a token from the environment', (t) => {
  const { publish } = repository(t)
  refused(publish({ env: { CI: 'true' } }), /CI is set/)
  refused(publish({ env: { NPM_TOKEN: 'x' } }), /NPM_TOKEN is set/)
})

test('it refuses a major version that npm does not have', (t) => {
  const result = publish(t, { latest: { a: '0.9.0', b: '1.4.0' } })
  refused(result, /a 1\.0\.0 .*0\.9\.0/)
  assert.match(result.output, /b 2\.0\.0 .*1\.4\.0/)
})

test('it refuses when npm does not name the latest version', (t) => {
  refused(publish(t, { latest: { a: '1.0.0' } }), /npm view b version/)
})

test('it refuses another origin, hidden files, npm settings of a package and other Git folders', (t) => {
  refused(publish(t, { originUrl: 'https://github.com/a/b.git' }), /origin/)

  const assumed = repository(t)
  assumed.git('update-index', '--assume-unchanged', 'packages/b/package.json')
  refused(assumed.publish(), /packages\/b\/package\.json/)

  const skipped = repository(t)
  skipped.git('update-index', '--skip-worktree', 'scripts/publish.ts')
  refused(skipped.publish(), /scripts\/publish\.ts/)

  const settings = repository(t)
  settings.write('packages/b/.npmrc', 'registry=https://example.com/')
  settings.git('add', '.')
  settings.git('commit', '--quiet', '--no-verify', '--message=settings')
  settings.git('push', '--quiet', 'origin', 'main')
  refused(settings.publish(), /packages\/b\/\.npmrc/)

  const elsewhere = repository(t)
  const env = { GIT_DIR: join(elsewhere.root, '.git') }
  refused(elsewhere.publish({ env }), /GIT_DIR is set/)
})

test('a failed question to npm is no answer: it stops', (t) => {
  refused(publish(t, { viewError: 'E500' }), /npm view b@2\.0\.0 .*E500/)
})

/** Asserts that it stopped after the build */
function refusedAfterBuild({ status, calls, output, manifest: after }, reason) {
  assert.equal(status, 1, output)
  assert.match(output, reason)
  assert.deepEqual(
    calls.filter((call) => /publish/.test(call)),
    []
  )
  assert.ok(calls.includes('pnpm build --force'))
  assert.equal(after, manifest)
}

test('it refuses a file that changed during the build', (t) => {
  const build = '/bin/mkdir -p packages/a/src; echo > packages/a/src/new.ts'
  refusedAfterBuild(publish(t, { build }), /packages\/a\/src\/new\.ts \(untracked\)/)
})

test('it refuses a commit that was pulled during the build', (t) => {
  const commit =
    'git -c user.name=a -c user.email=a@example.com commit --quiet --no-verify --allow-empty --message=new'
  refusedAfterBuild(
    publish(t, { build: `${commit} && git push --quiet origin main` }),
    /HEAD was [0-9a-f]{8}/
  )
})

test('an interrupted publish puts the manifests back', async (t) => {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    const { root, git, start, after } = repository(t, { onPublish: 'exec /bin/sleep 30' })
    const child = start()
    const closed = new Promise((resolve) => child.on('close', resolve))
    while (!after().calls.some((call) => call.startsWith('files: b'))) {
      assert.equal(child.exitCode, null)
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.notEqual(after().manifest, manifest)
    child.kill(signal)
    assert.ok((await closed) > 128, signal)
    assert.equal(after().manifest, manifest, signal)
    assert.equal(git('-C', root, 'status', '--porcelain'), '')
  }
})
