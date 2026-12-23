// A user gets only what a package lists. An import of anything else works here, where pnpm or a
// neighbor installs it, and fails for the user.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'
import { getPackageDirs, isPublishable, readPackageJson } from '../../../scripts/packages.ts'

// ai-database loads these on demand and falls back to memory. Listing @mdxdb/fs or
// @mdxdb/clickhouse, even as an optional peer, makes npm refuse to install ai-database: npm reads
// their manifests, and those of 1.9.0 have `workspace:` ranges. @mdxdb/sqlite 1.9.0 lacks the
// function that ai-database calls.
const cannotBeListed = new Set(['@mdxdb/fs', '@mdxdb/sqlite', '@mdxdb/clickhouse'])

const packageOf = (specifier) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/')

function undeclared(dir) {
  const { name, dependencies, optionalDependencies, peerDependencies } = readPackageJson(dir)
  const declared = { [name]: '', ...dependencies, ...optionalDependencies, ...peerDependencies }
  const files = readdirSync(join(dir, 'src'), { recursive: true })
    .filter((file) => /\.tsx?$/.test(file) && !/\.(test|spec|d)\.tsx?$|__tests__/.test(file))
    .map((file) => join(dir, 'src', file))
  return files.flatMap((file) =>
    ts
      .preProcessFile(readFileSync(file, 'utf8'))
      .importedFiles.map(({ fileName }) => fileName)
      .filter((specifier) => !/^(\.|cloudflare:)/.test(specifier) && !isBuiltin(specifier))
      .filter((specifier) => !(packageOf(specifier) in declared))
      .filter((specifier) => !cannotBeListed.has(packageOf(specifier)))
      .map((specifier) => `${name}: ${specifier} in ${file.slice(dir.length + 1)}`)
  )
}

test('published packages list every package that they import', () => {
  const dirs = getPackageDirs().filter((dir) => isPublishable(readPackageJson(dir)))
  const withSource = dirs.filter((dir) => readdirSync(dir).includes('src'))
  assert.ok(withSource.length > 20)
  assert.deepEqual(withSource.flatMap(undeclared), [])
})
