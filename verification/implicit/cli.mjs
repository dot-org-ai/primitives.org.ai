import { readFileSync } from 'node:fs'
import { parseDocument, stringify } from 'yaml'
import { isDeepStrictEqual } from 'node:util'
import { buildDependencyGraph } from '../../packages/graphdl/dist/index.js'
import { collapse, dataGraph, edit, expand } from './contract.mjs'
import { compile } from './compile.mjs'

function parse(text) {
  const doc = parseDocument(text, { uniqueKeys: true, stringKeys: true })
  const [problem] = [...doc.errors, ...doc.warnings]
  if (problem) throw problem
  return doc.toJS({ maxAliasCount: 0 })
}

function run([mode = 'expand', path, ...args]) {
  const file = path === '-' ? 0 : (path ?? new URL('example.json', import.meta.url))
  const document = parse(readFileSync(file, 'utf8'))
  const expanded = document && Object.hasOwn(document, 'revision')
  const source = expanded ? collapse(document) : document
  if (expanded && !isDeepStrictEqual(document, expand(source)))
    throw Error('Stale or inconsistent expansion. Re-expand the compact definition before editing.')
  const [use, name, literal] = args
  if ((mode === 'edit' && args.length === 3) || (mode === 'reset' && args.length === 2)) {
    const updated = edit(expand(source), use, name, mode === 'reset' ? undefined : parse(literal))
    expand(updated)
    return stringify(updated)
  }
  if (args.length) throw Error('Unexpected arguments')
  if (mode === 'collapse' && expanded) return stringify(source)
  if (mode === 'graph') {
    const graph = dataGraph(source)
    const entities = Object.fromEntries(
      Array.from(graph.entities, ([name, noun]) => [name, Object.fromEntries(noun.fields)])
    )
    return JSON.stringify({ entities, edges: buildDependencyGraph(graph).edges }, null, 2) + '\n'
  }
  if (mode === 'feature') return compile(source).gherkin
  if (mode === 'expand') return JSON.stringify(expand(source), null, 2) + '\n'
  if (mode === 'plan') return JSON.stringify(compile(source), null, 2) + '\n'
  throw Error('Expected expand, graph, collapse (from a view), feature, plan, edit or reset')
}

try {
  process.stdout.write(run(process.argv.slice(2)))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
