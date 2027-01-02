#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { read } from './definition.mjs'
import { catalog } from './catalog.mjs'
import { assess, checks, parseEvidence } from './evidence.mjs'
import { explain } from './explain.mjs'

const usage = [
  'node --import tsx verification/language/cli.mjs <command> [source.mdx | directory ...]',
  '  overview                 Review what each module needs and provides',
  '  explain Noun.verb        Read a promise and its dependencies',
  '  affected Noun.verb       Find direct and indirect consumers',
  '  expand Noun.verb         Inspect the selected contract or see gaps',
  '  plan Noun.verb           Show the Digital Specs plan and expected observations',
  '  replay Noun.verb REV FILE  Compare a report with a separately approved revision',
  '  Add --bind Noun.verb=https://example.org/module/v1 to select a provider.',
  '  With no paths the reader uses the example declarations.',
].join('\n')

function load(path) {
  const files = statSync(path).isDirectory()
    ? readdirSync(path)
        .filter((name) => name.endsWith('.mdx'))
        .sort()
        .map((name) => join(path, name))
    : [path]
  if (!files.length) throw Error('No .mdx declarations in ' + path)
  return files.map((file) => {
    if (!file.endsWith('.mdx')) throw Error('Expected an .mdx file at ' + file)
    try {
      return read(readFileSync(file, 'utf8'))
    } catch (error) {
      throw Error(file + ' — ' + error.message)
    }
  })
}

function run(args) {
  const command = args.shift() ?? 'overview'
  if (command === '--help') return console.log(usage)
  if (!['overview', 'explain', 'expand', 'plan', 'affected', 'replay'].includes(command))
    throw Error(usage)
  const root = command === 'overview' ? undefined : args.shift()
  if (command !== 'overview' && !root) throw Error(usage)
  const [pin, evidence] = command === 'replay' ? args.splice(0, 2) : []
  if (command === 'replay' && !evidence) throw Error(usage)
  const paths = []
  const bindings = Object.create(null)
  while (args.length) {
    const token = args.shift()
    if (token === '--bind') {
      const value = args.shift() ?? ''
      const split = value.indexOf('=')
      const key = value.slice(0, split)
      if (split < 1 || Object.hasOwn(bindings, key) || ['overview', 'affected'].includes(command))
        throw Error('Invalid binding ' + value)
      bindings[key] = value.slice(split + 1)
    } else if (token.startsWith('-')) throw Error(usage)
    else paths.push(token)
  }
  if (!paths.length) paths.push(fileURLToPath(new URL('examples/', import.meta.url)))
  const graph = catalog(paths.flatMap(load))
  if (command === 'overview') {
    for (const m of graph.overview()) {
      console.log(m.kind + ' · ' + m.id)
      if (m.description) console.log(m.description)
      console.log('  Provides  ' + m.provides.join(', '))
      if (m.requires.length) console.log('  Requires  ' + m.requires.join(', '))
      if (m.offers.length) console.log('  Offers    ' + m.offers.join(', '))
      console.log()
    }
    return
  }
  if (command === 'affected') return console.log(graph.affected(root).join('\n'))
  const model = graph.resolve(root, bindings)
  let result = model
  if (model.pending.length) process.exitCode = 2
  else if (command === 'plan') result = { revision: model.revision, ...checks(model) }
  else if (command === 'replay') {
    result = assess(model, pin, parseEvidence(readFileSync(evidence, 'utf8')))
    process.exitCode = { pass: 0, fail: 1, inconclusive: 2 }[result.status]
  }
  console.log(command === 'explain' ? explain(model) : JSON.stringify(result, null, 2))
}

try {
  run(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
