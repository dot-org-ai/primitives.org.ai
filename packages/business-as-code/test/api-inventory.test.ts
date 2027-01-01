import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import * as main from '../src/index.js'

const DECISIONS = ['retained', 'replaced-by', 'proposed-for-retirement'] as const
type Decision = (typeof DECISIONS)[number]

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))
const inventory = readFileSync(path('../../../docs/business-api-inventory.md'), 'utf8')
const manifest = JSON.parse(readFileSync(path('../package.json'), 'utf8')) as {
  name: string
  exports: Record<string, { types: string }>
}

const entries = Object.entries(manifest.exports).map(([subpath, { types }]) => ({
  name: manifest.name + subpath.slice(1),
  source: path(`../${types.replace('./dist/', 'src/').replace('.d.ts', '.ts')}`),
}))

/** Read one entry point's tables: each exported name and its decision, or `types`. */
function listed(entry: string): Map<string, string> {
  const start = inventory.indexOf(`\n## \`${entry}\`\n`)
  if (start < 0) throw Error(`docs/business-api-inventory.md has no section for ${entry}`)
  const end = inventory.indexOf('\n## ', start + 1)
  const names = new Map<string, string>()
  for (const line of inventory.slice(start, end < 0 ? undefined : end).split('\n')) {
    if (!line.startsWith('| `')) continue
    const cells = line.split('|').map((cell) => cell.trim())
    const decision = cells.at(-2)!
    for (const [, name] of cells[1]!.matchAll(/`([^`]+)`/g)) {
      if (names.has(name!)) throw Error(`${entry} lists ${name} twice`)
      names.set(name!, /^\*\*([a-z-]+)\*\* ./.exec(decision)?.[1] ?? decision)
    }
  }
  return names
}

const program = ts.createProgram(
  entries.map(({ source }) => source),
  {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    noLib: true,
    types: [],
  }
)
const checker = program.getTypeChecker()

function exported(source: string): Map<string, ts.Symbol> {
  const module = checker.getSymbolAtLocation(program.getSourceFile(source)!)!
  return new Map(checker.getExportsOfModule(module).map((symbol) => [symbol.name, symbol]))
}

function isDeprecated(symbol: ts.Symbol): boolean {
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  return target.getJsDocTags(checker).some(({ name }) => name === 'deprecated')
}

describe('docs/business-api-inventory.md', () => {
  it.each(entries)('lists every export of $name', ({ name, source }) => {
    expect([...listed(name).keys()].sort()).toEqual([...exported(source).keys()].sort())
  })

  it('gives every runtime export a decision and counts them', () => {
    const rows = listed(manifest.name)
    const counts = Object.fromEntries(DECISIONS.map((decision) => [decision, 0]))
    for (const name of Object.keys(main)) {
      const decision = rows.get(name) as Decision
      expect(DECISIONS, name).toContain(decision)
      counts[decision]!++
    }
    const totals = DECISIONS.map((decision) => [
      decision,
      Number(new RegExp(`^\\| ${decision} +\\| (\\d+) +\\|$`, 'm').exec(inventory)?.[1]),
    ])
    expect(counts).toEqual(Object.fromEntries(totals))
  })

  it.each(entries)('agrees with @deprecated in $name', ({ name, source }) => {
    const rows = listed(name)
    const deprecated = [...exported(source)].filter(([, symbol]) => isDeprecated(symbol))
    const replaced = [...rows].filter(([, decision]) => decision === 'replaced-by')
    expect(deprecated.map(([key]) => key).sort()).toEqual(replaced.map(([key]) => key).sort())
  })
})
