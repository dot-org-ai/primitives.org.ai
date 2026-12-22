// Wrangler law: a Worker exports every Durable Object class that its configuration binds, and a
// migration registers it. Otherwise the Worker cannot be deployed. Run
// `wrangler deploy --dry-run` in a package to check the whole bundle.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'
import { root } from './entrypoints.mjs'

function exportedNames(path) {
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest)
  return source.statements.flatMap((node) => {
    if (ts.isExportDeclaration(node))
      return node.exportClause?.elements?.map(({ name }) => name.text) ?? []
    const exported = node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)
    return exported && node.name ? [node.name.text] : []
  })
}

const files = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap(({ name }) =>
    readdirSync(root + name)
      .filter((file) => /^wrangler.*\.(jsonc|toml)$/.test(file))
      .map((file) => `${name}/${file}`)
  )
const configs = files.filter((file) => file.endsWith('.jsonc'))
const tomlConfigs = files.filter((file) => file.endsWith('.toml'))

// This repository has no TOML parser, so a Worker with Durable Objects must use .jsonc
const mentionsDurableObjects = (toml) => /^[^#\n]*durable_objects/m.test(toml)

function violations(path) {
  const { config, error } = ts.parseConfigFileTextToJson(path, readFileSync(root + path, 'utf8'))
  assert.equal(error, undefined, path)
  const bound = (config.durable_objects?.bindings ?? [])
    .filter(({ script_name }) => !script_name)
    .map(({ class_name }) => class_name)
  if (bound.length === 0) return []
  const main = config.main.replace(/^dist\/(.*)\.js$/, 'src/$1.ts')
  const exported = exportedNames(join(root, dirname(path), main))
  const registered = (config.migrations ?? []).flatMap((migration) => [
    ...(migration.new_classes ?? []),
    ...(migration.new_sqlite_classes ?? []),
  ])
  return bound.flatMap((name) => [
    ...(exported.includes(name) ? [] : [`${path}: ${main} does not export ${name}`]),
    ...(registered.includes(name) ? [] : [`${path}: no migration registers ${name}`]),
  ])
}

test('every bound Durable Object class is exported and registered', () => {
  assert.ok(configs.includes('digital-tasks/wrangler.jsonc'), 'package configurations not found')
  assert.deepEqual(configs.flatMap(violations), [])
})

test('no .toml configuration binds a Durable Object, because only .jsonc is checked', () => {
  assert.ok(mentionsDurableObjects('[[durable_objects.bindings]]'))
  assert.ok(mentionsDurableObjects('[env.staging]\ndurable_objects = { bindings = [] }'))
  assert.ok(!mentionsDurableObjects('# durable_objects'))
  assert.ok(tomlConfigs.includes('ai-tests/wrangler.toml'), '.toml configurations not found')
  const binding = tomlConfigs.filter((path) =>
    mentionsDurableObjects(readFileSync(root + path, 'utf8'))
  )
  assert.deepEqual(binding, [])
})
