#!/usr/bin/env node
/**
 * Smart publish script that:
 * 0. Refuses unless this is the main checkout, on `main`, equal to `origin/main`, with no change that
 *    could reach npm, with no major version that npm does not have yet, and with no CI and no npm token in the environment (see publish-guard.ts)
 *    It checks the files and the commit once more after the build
 * 1. Deletes every dist and builds again, so that an old one cannot be published. Then it deletes
 *    the logs of the build, which npm would publish
 * 2. Replaces workspace:* with actual versions
 * 3. Auto-logs in to npm if the existing token is missing or expired
 * 4. Uses npm publish with web auth (TouchID / WebAuthn), each package after the ones it needs
 * 5. Works both interactively AND from a non-TTY caller (an agent) —
 *    when stdin isn't a TTY, npm refuses to prompt; we wrap the call in `expect`
 *    so npm sees a PTY and we auto-press Enter on its "Press ENTER to open in
 *    the browser…" prompt. The browser opens, you authorize once per OTP, and
 *    the publish proceeds.
 * 6. Restores original package.json files, also when it fails or is interrupted
 *
 * After a failure, run it again: it skips the versions that npm has.
 */

import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  EXCLUDED_PACKAGES,
  getPackageDirs,
  inDependencyOrder,
  isPublishable,
  readPackageJson,
  removeBuildLogs,
  rootDir,
  toPublishedManifest,
  type PackageJson,
} from './packages.js'
import { npmVersion, refuseUnlessReady } from './publish-guard.js'

function writePackageJson(pkgDir: string, pkg: PackageJson): void {
  writeFileSync(join(pkgDir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
}

function isPublished(name: string, version: string): boolean {
  try {
    return npmVersion(`${name}@${version}`, rootDir) !== undefined
  } catch (error) {
    console.error(`❌ Nothing was built or published: ${(error as Error).message}`)
    process.exit(1)
  }
}

/**
 * `true` if both stdin and stdout are real TTYs — meaning the user is running
 * the script in a terminal and can respond to prompts directly. `false` means
 * we're being invoked by an agent / pipe; npm will refuse to prompt and
 * we need to wrap with `expect` to provide a PTY.
 */
function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY)
}

/** `true` if `expect` (the Tcl tool, ships with macOS) is on PATH. */
function hasExpect(): boolean {
  return spawnSync('which', ['expect'], { stdio: 'pipe' }).status === 0
}

/**
 * Tcl program that drives an interactive npm command on our behalf:
 *  - spawns the command with a PTY (so npm thinks it's interactive)
 *  - sends Enter when npm prompts "Press ENTER to open in the browser…"
 *  - waits up to 10 minutes for the user to authorize in the browser
 *  - inherits stdout so all npm output streams through
 */
function expectScript(spawnLine: string): string {
  return [
    'set timeout 600',
    'log_user 1',
    spawnLine,
    'expect {',
    '  -re {Press \\[Enter\\] to open in the browser} { send "\\r"; exp_continue }',
    '  -re {Press ENTER to open}                      { send "\\r"; exp_continue }',
    '  -re {to open in the browser}                   { send "\\r"; exp_continue }',
    '  timeout                                         { puts stderr "*** timeout ***"; exit 2 }',
    '  eof',
    '}',
    'catch wait result',
    'exit [lindex $result 3]',
  ].join('\n')
}

/** The npm command that runs now, to stop it with this script */
let running: ChildProcess | undefined

/** Runs a command and returns its exit code. It does not block, so signals are handled meanwhile. */
function run(command: string, args: string[], cwd: string): Promise<number> {
  return new Promise((resolve) => {
    running = spawn(command, args, { cwd, stdio: 'inherit' })
    running.on('error', (error) => {
      console.error(error.message)
      resolve(1)
    })
    running.on('close', (code) => resolve(code ?? 1))
  })
}

/**
 * Run `npm <args>` in `cwd`, auto-handling the WebAuthn prompt.
 *
 * - TTY mode (a human in a terminal): inherit stdio — npm shows its prompts
 *   directly to the user, who presses Enter and authorizes in the browser
 *   themselves. Same as before this script grew an auto-auth path.
 * - Non-TTY mode (agent / pipe): wrap with `expect` so npm sees a PTY and we
 *   auto-feed Enter on "Press ENTER to open in the browser…". The browser
 *   opens via npm's own `open` call; the human authorizes once; publish
 *   proceeds. If `expect` isn't on PATH we fall back to inherit-stdio with a
 *   loud warning — the call will likely fail in non-TTY mode but at least
 *   the reason is visible.
 *
 * Returns the process exit code.
 */
async function runNpmWithAutoAuth(args: string[], cwd: string): Promise<number> {
  if (isInteractive()) {
    return run('npm', args, cwd)
  }
  if (!hasExpect()) {
    console.warn(
      '[publish] non-TTY caller and `expect` not on PATH — npm prompts will fail. ' +
        'Install expect (macOS ships it; on Linux: `apt install expect`).'
    )
    return run('npm', args, cwd)
  }
  const spawnLine = ['spawn', 'npm', ...args].map(quoteForTcl).join(' ')
  return run('expect', ['-c', expectScript(spawnLine)], cwd)
}

/** Minimal Tcl quoting: leave alphanum/safe punctuation alone, brace-wrap the rest. */
function quoteForTcl(s: string): string {
  if (/^[A-Za-z0-9._/@:=-]+$/.test(s)) return s
  if (!/[{}\\]/.test(s)) return `{${s}}`
  return `"${s.replace(/[\\$\[\]"]/g, (c) => `\\${c}`)}"`
}

/**
 * Make sure we're logged in before the publish loop kicks off. `npm whoami`
 * exits non-zero with `E401` if the cached token is missing / expired; in that
 * case we trigger `npm login --auth-type=web` which prints a CLI URL and (with
 * Enter — auto-sent in non-TTY mode) opens it in the browser. After the user
 * authorizes there, the token is saved to ~/.npmrc and the publish loop reuses
 * it.
 */
async function ensureLoggedIn(): Promise<void> {
  const whoami = spawnSync('npm', ['whoami'], { stdio: 'pipe' })
  if (whoami.status === 0) {
    console.log(`✅ npm logged in as ${whoami.stdout.toString().trim()}`)
    return
  }
  console.log('🔑 npm not logged in — opening browser for web auth...')
  const code = await runNpmWithAutoAuth(
    ['login', '--auth-type=web', '--registry=https://registry.npmjs.org/'],
    process.cwd()
  )
  if (code !== 0) {
    console.error('❌ npm login failed')
    process.exit(code || 1)
  }
}

/**
 * Build all public packages from nothing. npm never takes the same version twice, so an old `dist`
 * must not go out. `tsc` leaves the output of deleted sources behind, and turbo's cache can bring
 * such files back: hence the deletion and `--force`.
 */
function buildFromNothing(dirs: string[]): void {
  console.log('\nBuilding all packages from nothing...')
  for (const dir of dirs) {
    if (isPublishable(readPackageJson(dir))) {
      rmSync(join(dir, 'dist'), { recursive: true, force: true })
    }
  }
  const { status } = spawnSync('pnpm', ['build', '--force'], { cwd: rootDir, stdio: 'inherit' })
  if (status !== 0) {
    console.error('❌ The build failed. Nothing was published.')
    process.exit(1)
  }
  removeBuildLogs(dirs)
}

async function main() {
  const head = refuseUnlessReady(rootDir)

  const dirs = inDependencyOrder(getPackageDirs())
  const versionMap = new Map<string, string>()
  const originalContents = new Map<string, string>()
  const toPublish: { dir: string; name: string; version: string }[] = []

  // First pass: collect versions and check what needs publishing
  console.log('Checking which packages need publishing...\n')

  for (const dir of dirs) {
    const pkg = readPackageJson(dir)
    versionMap.set(pkg.name, pkg.version)

    if (pkg.private) {
      console.log(`⏭️  ${pkg.name} (private)`)
      continue
    }

    if (EXCLUDED_PACKAGES.has(pkg.name)) {
      console.log(`⏭️  ${pkg.name} (excluded, see scripts/packages.ts)`)
      continue
    }

    if (isPublished(pkg.name, pkg.version)) {
      console.log(`✅ ${pkg.name}@${pkg.version} (already published)`)
    } else {
      console.log(`📦 ${pkg.name}@${pkg.version} (needs publish)`)
      toPublish.push({ dir, name: pkg.name, version: pkg.version })
    }
  }

  if (toPublish.length === 0) {
    console.log('\nAll packages are already published!')
    return
  }

  buildFromNothing(dirs)

  // Verify login BEFORE replacing any package.json files — if auth is broken
  // we want to bail before mutating the workspace.
  await ensureLoggedIn()

  // The build and the login take minutes, in which files can change
  refuseUnlessReady(rootDir, head)

  const restore = (): void => {
    console.log('\nRestoring package.json files...')
    for (const [path, content] of originalContents) writeFileSync(path, content)
  }
  for (const [signal, code] of [
    ['SIGHUP', 129],
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const) {
    process.once(signal, () => {
      running?.kill(signal)
      restore()
      process.exit(code)
    })
  }

  let failed = false
  try {
    // Save original package.json contents and replace workspace:*
    console.log('\nPreparing packages for publish...')
    for (const { dir } of toPublish) {
      const pkgJsonPath = join(dir, 'package.json')
      originalContents.set(pkgJsonPath, readFileSync(pkgJsonPath, 'utf-8'))

      writePackageJson(dir, toPublishedManifest(readPackageJson(dir), versionMap))
    }

    console.log(`\nPublishing ${toPublish.length} package(s)...\n`)
    for (const { dir, name, version } of toPublish) {
      console.log(`\n📤 Publishing ${name}@${version}...`)
      const status = await runNpmWithAutoAuth(['publish', '--access', 'public'], dir)
      if (status !== 0) {
        console.error(`❌ Failed to publish ${name}@${version}. Run this again to continue.`)
        failed = true
        break
      }
      console.log(`✅ Published ${name}@${version}`)
    }
  } finally {
    restore()
  }

  if (failed) {
    process.exit(1)
  }

  console.log('\n🎉 All packages published!')
}

main()
