/**
 * `returnLastLine` may give no value, but may never change what a script does. The TypeScript
 * parser checks that: `return` goes only before the expression statement that ends the script.
 */
import { expect, it } from 'vitest'
import ts from 'typescript'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { returnLastLine } from '../src/return-last-line.js'

const AsyncFunction = (async () => {}).constructor as new (code: string) => unknown

function isValid(script: string): boolean {
  try {
    new AsyncFunction(script)
    return true
  } catch {
    return false
  }
}

/** Where the last statement begins, if it is an expression */
function lastExpression(script: string): number | null {
  const head = 'async () => {'
  const file = ts.createSourceFile('a.js', `${head}${script}\n}`, ts.ScriptTarget.ESNext, true)
  const [statement] = file.statements
  if (file.statements.length !== 1 || !statement || !ts.isExpressionStatement(statement))
    return null
  const body = ts.isArrowFunction(statement.expression) && statement.expression.body
  const last = body && ts.isBlock(body) ? body.statements.at(-1) : undefined
  return last && ts.isExpressionStatement(last) ? last.getStart(file) - head.length : null
}

/** What is wrong with the result for a script, if anything */
function fault(script: string): string | null {
  const result = returnLastLine(script)
  if (result === null) return null
  // Broken code must stay broken: it may not start to run in part
  if (!isValid(script)) return isValid(result) ? 'an invalid script became valid' : null
  if (!isValid(result)) return 'a valid script became invalid'
  const at = lastExpression(script)
  if (at === null) return 'the last statement is no expression'
  const expected = `${script.slice(0, at)}return ${script.slice(at)}`
  return result === expected ? null : '`return` is at another place'
}

const values = ['x', '1', '"a"', "'it\\'s'", '`t${hit(1)}`', '`a\n${`}`}b`', 'hit(1)', '/[/"`]}/g']
values.push('{ a: 1 }', '[1, 2]', '(x)', 'x / 2', '(x) / 2', 'x++', '--x', '() => 1', '() => {}')
values.push(
  '() => {\n  hit(1)\n}',
  'function () {}',
  'class {}',
  '/}/',
  '/\\//',
  'x.if',
  'x?.in',
  '1.5'
)
values.push(
  'hit(\n  1\n)',
  'x /* c */',
  '"; // "',
  '"/*"',
  'await hit(1)',
  'new Map()',
  'x ? 1 : 2'
)
values.push('x.for(1)', '{ if(a) {} }', '(x) / 2 / 3', '"*/"', 'hit(1) // c', '/{/', "/'/.test(x)")

const starts = [
  'const a = ',
  'let b = ',
  'x = ',
  'x += ',
  'hit(0), ',
  'x && ',
  '',
  '',
  '!',
  'void ',
]

/** Lines that leave a statement open, or are all of one */
const lines = [
  'if (x)',
  'else',
  'if (x) hit(0)',
  'if (x) {',
  '}',
  'for (const i of [1, 2])',
  'do',
  '{',
]
lines.push(
  'for (let i = 0; i < 2; i++)',
  'for await (const i of [1, 2])',
  'while (x--)',
  'while (x--);'
)
lines.push(
  'do hit(0)',
  'do {} while (x--)',
  'try { hit(0) }',
  'try {',
  'catch { hit(0) }',
  'catch {}'
)
lines.push(
  'catch (e) { hit(0) }',
  'finally { hit(0) }',
  'try { hit(0) } catch {}',
  'label:',
  'l2: hit(0)'
)
lines.push(
  'const t = x instanceof',
  'x in',
  'typeof',
  'new',
  'void',
  'await',
  'delete',
  'x +',
  'x ='
)
lines.push(
  'function f()',
  'function f() {}',
  'async function g()',
  'async',
  'class A',
  'class A {}'
)
lines.push(
  'class B extends',
  'class B extends Map',
  '/* c */',
  '/** c\n * d */',
  '// if (x)',
  '/* a */ /* b */'
)
lines.push(
  'hit(',
  ')',
  'x ? 1 :',
  'x ?',
  'x =>',
  'let y',
  'let',
  'switch (x) { case 1: hit(0) }',
  'x--',
  '--'
)
lines.push(
  '"use strict"',
  'hit(0);',
  'x.',
  'const',
  'else hit(0)',
  'if (x); else',
  'with (x)',
  'get',
  'of',
  ';'
)
lines.push(
  'if (x) /* c */',
  'for (const i of [1]) // c',
  '// c */',
  "// it's",
  '/* ` */',
  'yield',
  'throw x'
)
lines.push(
  '/* a\n */ for (const i of [1, 2])',
  'case 1:',
  'else if (x)',
  'const o = {',
  'a: 1,',
  'x /'
)

lines.push(
  'if (x) /"/.test(x)',
  '{} /"/.test(x)',
  'x++ / 2',
  'x = /["/]/',
  'function f() {} /"/.test(x)'
)
lines.push(
  'for await (const i of [1]) /"/.test(x)',
  'await (x) / 2',
  'while (x--) /"/.test(x); // "'
)

const ends = [
  '{ a: 1 }',
  '{ hit(9) }',
  '{}',
  '(hit(9))',
  '[hit(9)]',
  '`v`',
  '+hit(9)',
  '-x',
  '/x/.test("x")',
]
ends.push(
  'in x',
  'instanceof Map',
  '.then(hit)',
  '? 1 : 2',
  'catch { hit(9) }',
  'finally { hit(9) }'
)
ends.push(
  'while (x--)',
  'else hit(9)',
  'hit(8); hit(9)',
  'hit(9) // c',
  'hit(9) /* c */',
  '/* c */ hit(9)'
)
ends.push(
  'a: hit(9)',
  'let z',
  'function k() {}',
  'async function k() {}',
  'async () => 1',
  'of',
  '++x',
  'x++'
)
ends.push(
  'hit(9);;',
  'hit(9)\n// end',
  '} hit(9)',
  ') hit(9)',
  '"a;b"',
  'x in {}',
  'typeof x',
  'if (x) hit(9)'
)
ends.push(
  'const z = 1',
  'hit(9) hit(8)',
  '/* a\n */ hit(9)',
  'x /* a\n */ hit(9)',
  '@x',
  '#x in y',
  'import("x")'
)
ends.push(
  'await using z = x',
  'await hit(9)',
  '{ a: 1 }.a',
  '=> 1',
  '...x',
  'break',
  'super.x',
  '`a\nb` + x'
)
ends.push('!== x', '!= x')

/** The same numbers in each run */
function randomFrom(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % below
  }
}

it('adds `return` only to the expression that ends a script', () => {
  const random = randomFrom(20270101)
  const pick = (list: string[]) => list[random(list.length)]!
  const expression = () => pick(starts) + pick(values) + (random(3) === 0 ? ';' : '')
  const faults: unknown[] = []
  let returned = 0
  let valid = 0
  const check = (script: string) => {
    const found = fault(script)
    if (found) faults.push([found, script])
    if (isValid(script)) valid++
    if (returnLastLine(script) !== null) returned++
  }
  const all = [...lines, ...ends, ...values]
  for (const last of all) {
    check(last)
    for (const first of all) check(`${first}\n${last}`)
  }
  for (let i = 0; i < 40_000; i++) {
    let script = ''
    for (let n = random(5); n > 0; n--) {
      script += random(2) === 0 ? pick(lines) : expression()
      script += pick([
        '\n',
        '\n',
        '\n',
        '\r\n',
        '\n\n',
        ' ',
        '; ',
        '\n  /* c */ ',
        ' // c\n',
        '\u2028',
      ])
    }
    check(script + (random(2) === 0 ? pick(ends) : expression()))
  }
  expect(faults.slice(0, 10)).toEqual([])
  // Otherwise this tests nothing
  expect(valid).toBeGreaterThan(5_000)
  expect(returned).toBeGreaterThan(2_000)
})

it.each([
  ['1 + 1', 'return 1 + 1'],
  ['const a = 1\na + 1;\n// done', 'const a = 1\nreturn a + 1;\n// done'],
  ['const r = /}/\n/* c */ r', 'const r = /}/\n/* c */ return r'],
  ['"a;b"', 'return "a;b"'],
  ['(1 + 2) / 3', 'return (1 + 2) / 3'],
  [
    'const s = `${[1].map((n) => `<${n}>`)}`\ns',
    'const s = `${[1].map((n) => `<${n}>`)}`\nreturn s',
  ],
  ['for (const i of [1]) {\n  hit(i)\n}\nx', 'for (const i of [1]) {\n  hit(i)\n}\nreturn x'],
  ['hit(1)\nx.for', 'hit(1)\nreturn x.for'],
  ['const r = /["/]/\nr', 'const r = /["/]/\nreturn r'],
  ['hit(1)\n!x', 'hit(1)\nreturn !x'],
])('gives the value of %j', (script, result) => {
  expect(returnLastLine(script)).toBe(result)
})

it.each([
  ['if (x) {}\nhit(1)\nhit(2)'],
  ['const f = x => x\nf\n(1)'],
  ['function f()\n{ a: 1 }'],
  ['{ a: 1 }'],
  ['a; b'],
  ['x++\nx'],
  ['x\n!== y'],
  ['x\n!= y'],
  // What a slash is here depends on more than the token before it
  ['if (x) /a/.test(x);\nx'],
  ['for (;;) /a/.test(x);\nx'],
  ['while (x) /a/.test(x);\nx'],
  ['with (x) /a/.test(x);\nx'],
  ['switch (x) / 2;\nx'],
  ['catch (x) / 2;\nx'],
  ['await (x) / 2;\nx'],
  ['function f() / 2;\nx'],
  ['function () / 2;\nx'],
  ['{} /a/.test(x);\nx'],
  ['x++ / 2 / 1;\nx'],
  ['x-- / 2 / 1;\nx'],
  ["it's"],
  ['`${'],
  ['/* open'],
  ['<b>x</b>'],
  [''],
])('leaves %j alone', (script) => {
  expect(returnLastLine(script)).toBeNull()
})

it.each<[string, (length: number) => string]>([
  ['lines', (n) => 'hit(1)\n'.repeat(n / 7)],
  ['blanks', (n) => `x${'\n'.repeat(n)}y`],
  ['open brackets', (n) => '('.repeat(n)],
  ['open templates', (n) => '`${'.repeat(n / 3)],
  ['open comments', (n) => '/*'.repeat(n / 2)],
  ['quotes', (n) => `'${'\\"'.repeat(n / 2)}`],
  ['slashes', (n) => 'x/'.repeat(n / 2)],
  ['words', (n) => 'a'.repeat(n)],
  ['digits', (n) => '1'.repeat(n)],
])('reads many %s in linear time', async (label, fill) => {
  await expectFast(label, 200_000, fill, returnLastLine)
})
