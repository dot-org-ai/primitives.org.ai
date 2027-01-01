/**
 * What must be true before `scripts/publish.ts` does anything: npm gets only versions that are
 * reviewed and merged to `main`, from the main checkout of this repository, and no new major version
 * of a package. The owner approves each
 * publish in the browser, so there is no way for CI or a token to publish.
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { getPackageDirs, isPublishable, readPackageJson } from './packages.js'

export interface Change {
  state: 'modified' | 'deleted' | 'untracked' | 'ignored'
  /** From the root of the repository. A folder that Git does not look into ends with a slash. */
  path: string
}

export interface Checkout {
  /** Empty without a branch */
  branch: string
  head: string
  originMain: string
  linkedWorktree: boolean
  changes: Change[]
  /** The files that npm would take from packages with changes, from the root of the repository */
  packed: Set<string>
}

/** The entries of `git status --porcelain=v1 -z --no-renames` */
export function parseStatus(output: string): Change[] {
  return output
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const code = entry.slice(0, 2)
      const path = entry.slice(3)
      if (code === '??') return { state: 'untracked', path }
      if (code === '!!') return { state: 'ignored', path }
      return { state: code.includes('D') ? 'deleted' : 'modified', path }
    })
}

/** Installed packages, and output that the publish script deletes before it builds */
const isReplaced = ({ state, path }: Change): boolean =>
  state === 'ignored' && /^packages\/[^/]+\/(node_modules|dist|\.turbo)\/$/.test(path)

/** `true` for files that decide what the build or the publish does */
function isBuildInput(path: string): boolean {
  const name = posix.basename(path)
  if (
    /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|turbo\.json|tsconfig[^/]*\.json|\.npmrc)$/.test(
      path
    )
  ) {
    return true
  }
  // The compiler skips names with a dot, and every `files` list leaves those and logs out
  if (name.startsWith('.') || name.endsWith('.log')) return false
  return /^(scripts|patches|packages\/[^/]+\/(src|scripts))\/|^packages\/[^/]+\/(package\.json|tsconfig[^/]*\.json)$/.test(
    path
  )
}

/** npm cannot say if it would take a file that is gone, so each one counts but these */
const isNeverPacked = (path: string): boolean =>
  /^packages\/[^/]+\/(tests?|examples|docs)\//.test(path)

/** The changes that could reach npm, in the files of a package or through its build */
export function blockingFiles(changes: Change[], packed: Set<string>): Change[] {
  return changes.filter((change) => {
    const { state, path } = change
    if (isReplaced(change)) return false
    if (isBuildInput(path) || packed.has(path)) return true
    if (path.endsWith('/')) return [...packed].some((file) => file.startsWith(path))
    return state === 'deleted' && path.startsWith('packages/') && !isNeverPacked(path)
  })
}

export function environmentProblems(env: NodeJS.ProcessEnv): string[] {
  const problems: string[] = []
  if (env['CI']) {
    problems.push(
      'CI is set. CI never publishes: run this on the computer of the owner, without CI.'
    )
  }
  const tokens = Object.keys(env).filter(
    (name) =>
      env[name] &&
      /^(npm_token|node_auth_token|npm_config_(.*:)?_(auth|authtoken|password))$/i.test(name)
  )
  for (const name of tokens) {
    problems.push(`${name} is set. The owner approves in the browser instead: unset ${name}.`)
  }
  return problems
}

export function publishProblems(checkout: Checkout): string[] {
  const { branch, head, originMain, linkedWorktree, changes, packed } = checkout
  const problems: string[] = []
  if (linkedWorktree) {
    problems.push('This is a linked worktree. Publish from the main checkout of the repository.')
  }
  if (branch !== 'main') {
    problems.push(
      `${branch ? `The branch is ${branch}` : 'There is no branch'}, not main. Run: git switch main`
    )
  }
  if (head !== originMain) {
    problems.push(
      `HEAD (${head.slice(0, 8)}) is not origin/main (${originMain.slice(
        0,
        8
      )}). Merge your commits through a reviewed pull request, then run: git pull --ff-only origin main`
    )
  }
  for (const { state, path } of blockingFiles(changes, packed)) {
    const fix =
      state === 'modified' || state === 'deleted'
        ? `Merge the change through a pull request, or discard it: git restore --staged --worktree -- '${path}'`
        : 'Move it out of the repository, or delete it if you do not need it.'
    problems.push(`${path} (${state}) can reach npm. ${fix}`)
  }
  return problems
}

/** Why a package may not go from the version `latest` on npm to `version`, if there is a reason */
export function majorProblem(name: string, version: string, latest: string): string | undefined {
  const [next, current] = [version, latest].map((text) => /^(\d+)\.\d+\.\d+/.exec(text)?.[1])
  if (next === undefined || current === undefined) {
    return `${name}: there is no version in "${version}", or in "${latest}" from npm.`
  }
  if (Number(next) <= Number(current)) return undefined
  return `${name} ${version} is a new major version: npm has ${latest}. Give it a ${current}.x version.`
}

function run(command: string, args: string[], cwd: string): string {
  const { status, stdout, stderr, error } = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
  if (status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed: ${error?.message ?? stderr.trim()}`)
  }
  return stdout
}

/** The files that npm would take from the packages with changes that could matter */
function packedFiles(root: string, changes: Change[]): Set<string> {
  const dirs = new Set(
    changes
      .filter((change) => !isReplaced(change) && !isBuildInput(change.path))
      .map(({ path }) => /^packages\/[^/]+(?=\/)/.exec(path)?.[0])
      .filter((dir) => dir !== undefined)
  )
  const packed = new Set<string>()
  for (const dir of dirs) {
    const path = join(root, dir)
    if (!existsSync(join(path, 'package.json')) || !isPublishable(readPackageJson(path))) continue
    const output = run('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], path)
    for (const file of JSON.parse(output)[0].files) packed.add(posix.join(dir, file.path))
  }
  return packed
}

/** Reads the state of the checkout at `root`. Gets `origin/main` first, and changes nothing else. */
export function readCheckout(root: string): Checkout {
  const git = (...args: string[]): string => run('git', args, root)
  git('fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main')
  const dir = (kind: string): string => git('rev-parse', '--path-format=absolute', kind).trim()
  const changes = parseStatus(
    git(
      'status',
      '--porcelain=v1',
      '-z',
      '--no-renames',
      '--untracked-files=all',
      '--ignored=matching'
    )
  )
  return {
    branch: git('branch', '--show-current').trim(),
    head: git('rev-parse', 'HEAD').trim(),
    originMain: git('rev-parse', 'refs/remotes/origin/main').trim(),
    linkedWorktree: dir('--git-dir') !== dir('--git-common-dir'),
    changes,
    packed: packedFiles(root, changes),
  }
}

/** Compares each package that goes to npm with its latest version there */
function majorProblems(root: string): string[] {
  return getPackageDirs()
    .map(readPackageJson)
    .filter(isPublishable)
    .flatMap(({ name, version }) => {
      try {
        const latest = run('npm', ['view', name, 'version'], root).trim()
        return majorProblem(name, version, latest) ?? []
      } catch (error) {
        return `The latest version of ${name} on npm is unknown. ${(error as Error).message}`
      }
    })
}

/** Stops the process, with every reason, unless this checkout may publish. */
export function refuseUnlessReady(root: string): void {
  let problems = environmentProblems(process.env)
  if (problems.length === 0) {
    try {
      problems = [...publishProblems(readCheckout(root)), ...majorProblems(root)]
    } catch (error) {
      problems = [`The state of the checkout is unknown. ${(error as Error).message}`]
    }
  }
  if (problems.length === 0) return
  console.error('❌ Nothing was built or published:')
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}
