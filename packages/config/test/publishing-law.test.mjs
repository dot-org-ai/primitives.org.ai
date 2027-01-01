// What goes to npm must be installable from npm. `pnpm verify:installable` proves it by installing;
// this law catches the known mistakes without a build or a network.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import {
  getPackageDirs,
  inDependencyOrder,
  isPublishable,
  manifestProblems,
  readPackageJson,
  toPublishedManifest,
} from '../../../scripts/packages.ts'

const manifests = getPackageDirs().map(readPackageJson)
const versions = new Map(manifests.map(({ name, version }) => [name, version]))
const unpublished = new Set(manifests.filter((x) => !isPublishable(x)).map(({ name }) => name))

test('org.ai is not published from here', () => {
  assert.ok(unpublished.has('org.ai'))
})

test('published manifests have real versions and only published dependencies', () => {
  const problems = manifests
    .filter(isPublishable)
    .flatMap((manifest) =>
      manifestProblems(toPublishedManifest(manifest, versions), unpublished).map(
        (problem) => `${manifest.name}: ${problem}`
      )
    )
  assert.deepEqual(problems, [])
})

test('workspace ranges become versions, and other ranges stay', () => {
  const manifest = {
    name: 'a',
    version: '1.0.0',
    dependencies: { b: 'workspace:*', c: 'workspace:^', d: '^4.0.0' },
  }
  const known = new Map([
    ['b', '2.0.0'],
    ['c', '3.0.0'],
  ])
  const { dependencies } = toPublishedManifest(manifest, known)
  assert.deepEqual(dependencies, { b: '2.0.0', c: '^3.0.0', d: '^4.0.0' })
  assert.throws(() => toPublishedManifest(manifest, new Map()), /Could not find version/)
})

test('local ranges are problems in every field', () => {
  for (const range of ['workspace:^', 'link:../b', 'file:../b']) {
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      const manifest = { name: 'a', version: '1.0.0', [field]: { b: range } }
      assert.equal(manifestProblems(manifest, new Set()).length, 1, `${field} ${range}`)
    }
    const manifest = { name: 'a', version: '1.0.0', devDependencies: { b: range } }
    assert.equal(manifestProblems(manifest, new Set()).length, 1, `devDependencies ${range}`)
  }
})

test('users do not install devDependencies, so those may be unpublished', () => {
  const only = (field) =>
    manifestProblems({ name: 'a', version: '1.0.0', [field]: { b: '1.0.0' } }, new Set(['b']))
  assert.equal(only('dependencies').length, 1)
  assert.equal(only('peerDependencies').length, 1)
  assert.equal(only('optionalDependencies').length, 1)
  assert.deepEqual(only('devDependencies'), [])
})

test('each package is published after the packages that it needs', () => {
  const dirs = getPackageDirs().filter((dir) => isPublishable(readPackageJson(dir)))
  const ordered = inDependencyOrder(dirs)
  assert.deepEqual([...ordered].sort(), [...dirs].sort())
  const names = ordered.map((dir) => readPackageJson(dir).name)
  const early = ordered.flatMap((dir, index) => {
    const { name, dependencies, optionalDependencies, peerDependencies } = readPackageJson(dir)
    return Object.keys({ ...dependencies, ...optionalDependencies, ...peerDependencies })
      .filter((needed) => names.indexOf(needed) > index)
      .map((needed) => `${name} goes before ${needed}`)
  })
  assert.deepEqual(early, [])
})

test('the order counts every kind of dependency but devDependencies, and refuses a cycle', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'publish-order-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const order = (manifests) => {
    const dirs = Object.entries(manifests).map(([name, manifest]) => {
      const dir = join(root, name)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, ...manifest }))
      return dir
    })
    return inDependencyOrder(dirs).map((dir) => basename(dir))
  }
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    assert.deepEqual(order({ a: { [field]: { b: '1', other: '1' } }, b: {} }), ['b', 'a'], field)
  }
  assert.deepEqual(order({ a: { devDependencies: { b: '1' } }, b: {} }), ['a', 'b'])
  assert.throws(
    () => order({ a: { dependencies: { b: '1' } }, b: { dependencies: { a: '1' } } }),
    /depend on each other: a -> b -> a/
  )
})
