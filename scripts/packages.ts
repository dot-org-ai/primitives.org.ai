/** What gets published from this repository, and with which manifest. */

import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const packagesDir = join(rootDir, 'packages')

// Packages to exclude from publishing (npm restrictions, "for now" relocations, etc.)
//
// - `org.ai`: moved to a different monorepo; this package is a bridge to its new
//   home and should not republish from here for now. Re-include once the
//   org.ai home is fully settled and we decide where it ships from. Until then no
//   published package may depend on it: `pnpm verify:installable` checks this.
// - `digital-sites`, `hypothesis-evidence`: never published. They have types only and
//   no tests. Remove them here to publish them for the first time.
export const EXCLUDED_PACKAGES = new Set<string>(['org.ai', 'digital-sites', 'hypothesis-evidence'])

type Dependencies = Record<string, string>

export interface PackageJson {
  name: string
  version: string
  private?: boolean
  main?: string
  types?: string
  bin?: string | Record<string, string>
  exports?: unknown
  scripts?: Record<string, string>
  dependencies?: Dependencies
  devDependencies?: Dependencies
  peerDependencies?: Dependencies
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
  optionalDependencies?: Dependencies
}

export function getPackageDirs(): string[] {
  const dirs = readdirSync(packagesDir)
    .map((name) => join(packagesDir, name))
    .filter((dir) => {
      try {
        return statSync(join(dir, 'package.json')).isFile()
      } catch {
        return false
      }
    })
  return [...dirs, join(rootDir, 'examples')]
}

/**
 * The directories in the order to publish them: each package after the packages of this repository
 * that it needs. Publishing stops at the first failure, so npm then never has a package without
 * its dependencies. Otherwise the order stays. A cycle has no such order and throws.
 */
export function inDependencyOrder(dirs: string[]): string[] {
  const packages = new Map(dirs.map((dir) => [readPackageJson(dir).name, dir]))
  const ordered = new Set<string>()
  const visit = (name: string, path: string[]): void => {
    const dir = packages.get(name)
    if (dir === undefined || ordered.has(dir)) return
    if (path.includes(name)) {
      throw new Error(`Packages depend on each other: ${[...path, name].join(' -> ')}`)
    }
    // npm does not install the devDependencies of a dependency
    const { dependencies, optionalDependencies, peerDependencies } = readPackageJson(dir)
    const needed = { ...dependencies, ...optionalDependencies, ...peerDependencies }
    for (const dependency of Object.keys(needed)) visit(dependency, [...path, name])
    ordered.add(dir)
  }
  for (const name of packages.keys()) visit(name, [])
  return [...ordered]
}

export function readPackageJson(pkgDir: string): PackageJson {
  return JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf-8'))
}

export function isPublishable(pkg: PackageJson): boolean {
  return !pkg.private && !EXCLUDED_PACKAGES.has(pkg.name)
}

/**
 * Delete the logs that each build writes to `.turbo`, which have paths of this computer. The `files`
 * lists leave them out too, but npm would take them from a package without such a list.
 */
export function removeBuildLogs(dirs: string[]): void {
  for (const dir of dirs) {
    if (isPublishable(readPackageJson(dir))) {
      rmSync(join(dir, '.turbo'), { recursive: true, force: true })
    }
  }
}

function replaceWorkspaceProtocol(
  deps: Dependencies | undefined,
  versionMap: Map<string, string>
): Dependencies | undefined {
  if (!deps) return deps

  const result: Dependencies = {}
  for (const [name, version] of Object.entries(deps)) {
    if (version.startsWith('workspace:')) {
      const actualVersion = versionMap.get(name)
      if (!actualVersion) {
        throw new Error(`Could not find version for workspace dependency: ${name}`)
      }
      const prefix = version.replace('workspace:', '').replace('*', '')
      result[name] = prefix + actualVersion
    } else {
      result[name] = version
    }
  }
  return result
}

/** The manifest to publish: real versions in place of `workspace:` ranges. */
export function toPublishedManifest(
  pkg: PackageJson,
  versionMap: Map<string, string>
): PackageJson {
  return {
    ...pkg,
    dependencies: replaceWorkspaceProtocol(pkg.dependencies, versionMap),
    devDependencies: replaceWorkspaceProtocol(pkg.devDependencies, versionMap),
    peerDependencies: replaceWorkspaceProtocol(pkg.peerDependencies, versionMap),
  }
}

/**
 * Why npm users could not install a package with this manifest, if there is a reason.
 * `unpublished` holds the packages of this repository that do not go to npm.
 */
export function manifestProblems(pkg: PackageJson, unpublished: Set<string>): string[] {
  const problems: string[] = []
  const fields = [
    'dependencies',
    'optionalDependencies',
    'peerDependencies',
    'devDependencies',
  ] as const
  for (const field of fields) {
    for (const [name, range] of Object.entries(pkg[field] ?? {})) {
      if (/^(workspace|link|file|portal):/.test(range)) {
        problems.push(`${field}: ${name} has the local range ${range}`)
      }
      // npm does not install the devDependencies of a dependency
      if (field !== 'devDependencies' && unpublished.has(name)) {
        problems.push(`${field}: ${name} is not published from this repository`)
      }
    }
  }
  return problems
}
