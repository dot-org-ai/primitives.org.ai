import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { declaredNames, splitStatements } from '../src/repl.js'
import { hoistImports } from '../src/worker-template/code-transforms.js'

it.each<[string, (length: number) => string]>([
  ['imports without a specifier', (n) => 'import a\n'.repeat(n / 9)],
  ['imports before a quote that does not close', (n) => `${'import a\n'.repeat(n / 9)}from 'x`],
  ['blanks after an import', (n) => `import${' '.repeat(n)}x`],
])('reads many %s in linear time', async (label, fill) => {
  await expectFast(label, 200_000, fill, hoistImports)
})

it('moves only whole imports, and keeps the lines', () => {
  const code = `import a\nimport {\n  b,\n} from 'b'; import 'c'\nimport('d')\nconst from = 'e'`
  expect(hoistImports(code)).toEqual({
    imports: [`import a\nimport {\n  b,\n} from 'b';`, `import 'c';`],
    code: `\n\n\n\nimport('d')\nconst from = 'e'`,
  })
})

it('finds the names that a long line declares in linear time', async () => {
  await expectFast('name', 200_000, (n) => `const { ${'a'.repeat(n)} } = b`, declaredNames)
  await expectFast('function', 200_000, (n) => `function${' '.repeat(n)}(`, declaredNames)
  expect(declaredNames('const { a, b : c = 1, ...d } = e\nasync function * f() {}')).toEqual([
    'a',
    'c',
    'd',
    'f',
  ])
})

it.each<[string, (length: number) => string]>([
  ['blank lines', (n) => '\n'.repeat(n)],
  ['blank lines in an expression', (n) => `a =${'\n'.repeat(n)}b`],
  ['blank lines after a statement', (n) => `a${'\n'.repeat(n)}+b`],
  ['short statements', (n) => 'a\n'.repeat(n / 2)],
  ['lines of an expression', (n) => 'a +\n'.repeat(n / 4)],
])('splits code with many %s in linear time', async (label, fill) => {
  await expectFast(label, 200_000, fill, splitStatements)
})

it('splits at a line break unless an expression goes on', () => {
  const texts = (code: string) => splitStatements(code).map(({ text }) => text.trim())
  expect(texts('a =\n\n b\n\n + c\n\nd')).toEqual(['a =\n\n b\n\n + c', 'd'])
  expect(texts('a++\n\nb\n--c')).toEqual(['a++', 'b', '--c'])
  // The operator before `;` is of another statement
  expect(texts('a +;\nb')).toEqual(['a +', 'b'])
})
