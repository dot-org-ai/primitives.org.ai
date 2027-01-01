/**
 * What must be true before `scripts/publish.ts` does anything: npm gets only versions that are
 * reviewed and merged to `main`, from the main checkout of this repository, and no new major version
 * of a package. The owner approves each
 * publish in the browser, so there is no way for CI or a token to publish.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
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
  originUrl: string
  changes: Change[]
  /** Files that `git status` leaves out, because of `git update-index` */
  hidden: string[]
  /** The npm settings of single packages, from the root of the repository */
  npmrcs: string[]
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

/** The files in the output of `git ls-files -v -z` whose changes Git does not show */
export function parseHidden(output: string): string[] {
  // A small letter is `--assume-unchanged`, and S is `--skip-worktree`
  return output
    .split('\0')
    .filter((entry) => /^[a-zS] /.test(entry))
    .map((entry) => entry.slice(2))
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

/** Settings that pnpm or npm also set when they run a script, with the value that is right */
const isExpected = (setting: string, value: string, env: NodeJS.ProcessEnv): boolean => {
  if (setting === 'userconfig') return value === join(env['HOME'] ?? homedir(), '.npmrc')
  if (setting === 'tag') return value === 'latest'
  return value.replace(/\/$/, '') === 'https://registry.npmjs.org'
}

export function environmentProblems(env: NodeJS.ProcessEnv): string[] {
  const problems: string[] = []
  // No message has a value: it could be a token, or have one in it
  for (const [name, value] of Object.entries(env)) {
    if (!value) continue
    if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR)$/.test(name)) {
      problems.push(`${name} is set, so Git could look at another repository: unset ${name}.`)
    }
    const setting = /^npm_config_(userconfig|tag|registry|@.*:registry)$/i.exec(name)?.[1]
    if (setting && !isExpected(setting.toLowerCase(), value, env)) {
      problems.push(`${name} changes where or how npm publishes: unset ${name}.`)
    }
  }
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

const ORIGIN =
  /^(https:\/\/([^/@]*@)?|ssh:\/\/git@|git@)github\.com[/:]dot-org-ai\/primitives\.org\.ai(\.git)?\/?$/

/** `checkedHead` is the commit of an earlier check, if there was one */
export function publishProblems(checkout: Checkout, checkedHead = checkout.head): string[] {
  const { branch, head, originMain, linkedWorktree, changes, packed } = checkout
  const problems: string[] = []
  if (head !== checkedHead) {
    problems.push(
      `HEAD was ${checkedHead.slice(0, 8)} and is ${head.slice(0, 8)} now. Start again.`
    )
  }
  if (!ORIGIN.test(checkout.originUrl)) {
    problems.push('The remote origin is not github.com/dot-org-ai/primitives.org.ai.')
  }
  for (const path of checkout.hidden) {
    problems.push(
      `Git does not show changes of ${path}. Run: git update-index --no-assume-unchanged --no-skip-worktree -- '${path}'`
    )
  }
  for (const path of checkout.npmrcs) {
    problems.push(`${path} can change where npm publishes. Delete it.`)
  }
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
    // An address in the message can have a login
    const reason = (error?.message ?? stderr.trim()).replace(/\/\/[^/@\s]*@/g, '//')
    throw new Error(`${command} ${args.join(' ')} failed: ${reason}`)
  }
  return stdout
}

/** The version that npm has for `a` or `a@1.0.0`, if it has one. Any other answer throws. */
export function npmVersion(spec: string, cwd: string): string | undefined {
  try {
    return run('npm', ['view', spec, 'version'], cwd).trim() || undefined
  } catch (error) {
    const code = /\bcode (E\w+)/.exec((error as Error).message)?.[1]
    if (code === 'E404') return undefined
    throw new Error(`npm view ${spec} version failed${code ? ` with ${code}` : ''}.`)
  }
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
    originUrl: git('remote', 'get-url', 'origin').trim(),
    hidden: parseHidden(git('ls-files', '-v', '-z')),
    npmrcs: readdirSync(join(root, 'packages'))
      .map((name) => `packages/${name}/.npmrc`)
      .filter((path) => existsSync(join(root, path))),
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
        const latest = npmVersion(name, root)
        if (!latest) return `${name} is not on npm. The owner must approve each new name first.`
        return majorProblem(name, version, latest) ?? []
      } catch (error) {
        return `The latest version of ${name} on npm is unknown. ${(error as Error).message}`
      }
    })
}

/**
 * Stops the process, with every reason, unless this checkout may publish. Returns its commit. Give
 * that to a second call, which then checks that it is still the one, and does not ask npm again.
 */
export function refuseUnlessReady(root: string, checkedHead?: string): string {
  let problems = environmentProblems(process.env)
  let head = ''
  if (problems.length === 0) {
    try {
      const checkout = readCheckout(root)
      head = checkout.head
      problems = publishProblems(checkout, checkedHead)
      if (!checkedHead) problems.push(...majorProblems(root))
    } catch (error) {
      problems = [`The state of the checkout is unknown. ${(error as Error).message}`]
    }
  }
  if (problems.length === 0) return head
  console.error(`❌ Nothing was ${checkedHead ? '' : 'built or '}published:`)
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}
