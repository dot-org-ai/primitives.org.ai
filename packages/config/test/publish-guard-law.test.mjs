// `pnpm publish-packages` sends only what was reviewed and merged to `main`. These tests cover the
// decisions; publish-build-law.test.mjs runs the real script in a repository.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  blockingFiles,
  environmentProblems,
  majorProblem,
  parseStatus,
  publishProblems,
} from '../../../scripts/publish-guard.ts'

const ready = {
  branch: 'main',
  head: 'a'.repeat(40),
  originMain: 'a'.repeat(40),
  linkedWorktree: false,
  changes: [],
  packed: new Set(),
}

const blocked = (changes, packed = []) =>
  blockingFiles(
    changes.map(([state, path]) => ({ state, path })),
    new Set(packed)
  ).map(({ path }) => path)

test('a clean main that equals origin/main may publish', () => {
  assert.deepEqual(publishProblems(ready), [])
})

test('another branch and a detached HEAD may not publish', () => {
  assert.match(
    publishProblems({ ...ready, branch: 'release/1' })[0],
    /release\/1.*git switch main/s
  )
  assert.match(publishProblems({ ...ready, branch: '' })[0], /no branch.*git switch main/s)
})

test('HEAD must equal origin/main', () => {
  const [problem] = publishProblems({ ...ready, originMain: 'b'.repeat(40) })
  assert.match(problem, /aaaaaaaa.*bbbbbbbb.*git pull --ff-only/s)
})

test('a linked worktree may not publish', () => {
  assert.match(publishProblems({ ...ready, linkedWorktree: true })[0], /linked worktree/)
})

test('all problems are reported at once', () => {
  const state = { ...ready, branch: 'x', originMain: 'b', linkedWorktree: true }
  assert.equal(publishProblems(state).length, 3)
})

test('CI and npm tokens in the environment are refused, without showing the token', () => {
  assert.deepEqual(environmentProblems({ PATH: '/bin', CI: '' }), [])
  assert.match(environmentProblems({ CI: 'true' })[0], /CI/)
  for (const name of [
    'NPM_TOKEN',
    'NODE_AUTH_TOKEN',
    'NPM_CONFIG__AUTH',
    'npm_config__authToken',
    'npm_config_//registry.npmjs.org/:_authToken',
  ]) {
    const [problem] = environmentProblems({ [name]: 'the-value' })
    assert.ok(problem?.includes(name), name)
    assert.ok(!problem.includes('the-value'))
  }
  // pnpm and npm set such names for the scripts that they run
  assert.deepEqual(
    environmentProblems({ npm_config_auth_type: 'web', npm_config_user_agent: 'pnpm' }),
    []
  )
})

test('changes that no package has do not block', () => {
  assert.deepEqual(
    blocked([
      ['modified', '.beads/interactions.jsonl'],
      ['untracked', 'ai/notes.ts'],
      ['untracked', 'docs/brainstorms/a.md'],
      ['untracked', 'packages/a/VERIFICATION.md'],
      ['untracked', 'packages/a/examples/support.mdx'],
      ['modified', 'packages/a/test/a.test.ts'],
      ['deleted', 'packages/a/test/b.test.ts'],
      ['ignored', 'packages/a/node_modules/'],
      ['ignored', 'packages/a/dist/'],
      ['ignored', 'packages/a/.turbo/'],
      ['ignored', 'packages/a/src/.DS_Store'],
      // No tsconfig of this repository is incremental, so the compiler does not read it
      ['ignored', 'packages/a/tsconfig.tsbuildinfo'],
    ]),
    []
  )
})

test('files that are compiled block, also when Git ignores them', () => {
  const changes = [
    ['modified', 'packages/a/src/index.ts'],
    ['untracked', 'packages/a/src/new.ts'],
    ['ignored', 'packages/a/src/old.d.ts'],
    ['ignored', 'packages/a/src/out/'],
    ['modified', 'packages/a/package.json'],
    ['untracked', 'packages/new/package.json'],
    ['modified', 'packages/a/tsconfig.json'],
    ['modified', 'packages/a/scripts/build.ts'],
  ]
  assert.deepEqual(
    blocked(changes),
    changes.map(([, path]) => path)
  )
})

test('files that are packed block, and deleted files that could have been', () => {
  const packed = ['packages/a/README.md', 'packages/a/harness/out/x.ts']
  assert.deepEqual(
    blocked(
      [
        ['modified', 'packages/a/README.md'],
        ['ignored', 'packages/a/harness/out/'],
        ['deleted', 'packages/a/LICENSE'],
      ],
      packed
    ),
    ['packages/a/README.md', 'packages/a/harness/out/', 'packages/a/LICENSE']
  )
})

test('root files and scripts that decide the build or the publish block', () => {
  const paths = [
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'turbo.json',
    'tsconfig.base.json',
    '.npmrc',
    'scripts/publish.ts',
    'patches/a.patch',
  ]
  assert.deepEqual(blocked(paths.map((path) => ['modified', path])), paths)
})

test('the error names each file with what to do', () => {
  const problems = publishProblems({
    ...ready,
    changes: [
      { state: 'modified', path: 'packages/a/src/a b.ts' },
      { state: 'untracked', path: 'packages/a/src/new.ts' },
    ],
  }).join('\n')
  assert.match(problems, /packages\/a\/src\/a b\.ts \(modified\).*git restore/)
  assert.match(problems, /packages\/a\/src\/new\.ts \(untracked\).*[Mm]ove/)
})

test('a package keeps the major version that npm has', () => {
  for (const [version, latest] of [
    ['2.7.0', '2.4.0'],
    ['2.4.0', '2.4.0'],
    ['0.5.0', '0.4.9'],
    ['2.7.0', '3.0.0'],
    ['10.1.0', '10.0.0'],
  ]) {
    assert.equal(majorProblem('a', version, latest), undefined, `${latest} to ${version}`)
  }
  for (const [version, latest] of [
    ['3.0.0', '2.4.0'],
    ['3.0.0-beta.1', '2.4.0'],
    ['1.0.0', '0.9.0'],
    ['10.0.0', '9.0.0'],
  ]) {
    const problem = majorProblem('a', version, latest)
    assert.ok(problem?.includes(`a ${version}`) && problem.includes(latest), problem)
  }
  // An answer that is no version says nothing about the major
  assert.match(majorProblem('a', '2.0.0', ''), /no version/)
  assert.match(majorProblem('a', 'next', '2.0.0'), /no version/)
})

test('a config file that Vite wrote does not block, unless npm would take it', () => {
  const file = 'packages/a/vitest.config.ts.timestamp-1735689600000-0123456789abc.mjs'
  assert.deepEqual(blocked([['ignored', file]]), [])
  assert.deepEqual(blocked([['ignored', file]], [file]), [file])
})

test('the status of Git becomes a list of changes', () => {
  const output = [
    ' M a b.ts',
    'M  staged.ts',
    ' D gone.ts',
    'D  gone2.ts',
    'A  added.ts',
    'UU both.ts',
    '?? new.ts',
    '!! dist/',
    '',
  ].join('\0')
  assert.deepEqual(parseStatus(output), [
    { state: 'modified', path: 'a b.ts' },
    { state: 'modified', path: 'staged.ts' },
    { state: 'deleted', path: 'gone.ts' },
    { state: 'deleted', path: 'gone2.ts' },
    { state: 'modified', path: 'added.ts' },
    { state: 'modified', path: 'both.ts' },
    { state: 'untracked', path: 'new.ts' },
    { state: 'ignored', path: 'dist/' },
  ])
})
