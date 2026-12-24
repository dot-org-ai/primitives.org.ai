import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { extractComponentSchemas, renderMDXWithProps } from '../src/mdx.js'
import { extractMetadata, findThrowInExpression } from '../src/mdx-metadata.js'
import { removeStatements } from '../src/mdx-statements.js'
import { findCode } from '../src/mdx-code.js'
import { extractComponentProps, parseYAML, validateMDX } from '../src/mdx-utils.js'

const LENGTH = 200_000
const blanks = (length: number) => ' '.repeat(length)
/** Different parts, up to a length of about `length` */
const parts = (length: number, part: (index: number) => string) =>
  Array.from({ length: length / part(length).length }, (_, index) => part(index)).join('')

it.each<[string, (length: number) => string, (text: string) => unknown]>([
  ['list items with blanks', (n) => `a:\n  - b\n  -${blanks(n)}c\u2028d`, parseYAML],
  ['values with blanks', (n) => `a:${blanks(n)}c\u2028d`, parseYAML],
  ['tags without an end', (n) => '<A '.repeat(n / 3), extractComponentProps],
  ['a long word in a tag', (n) => `<A ${'a'.repeat(n)}>`, extractComponentProps],
  ['values without an end', (n) => `<A ${'a={'.repeat(n / 3)}>`, extractComponentProps],
  ['a long word', (n) => 'a'.repeat(n), validateMDX],
  ['closing tags without an end', (n) => '</A'.repeat(n / 3), validateMDX],
  ['blanks after the metadata', (n) => `export const metadata = {}${blanks(n)}x`, extractMetadata],
  ['blanks after a function', (n) => `export function${blanks(n)}!`, removeStatements],
  ['many backticks', (n) => `${'`'.repeat(n / 2)}${'!'.repeat(n / 2)}\``, findThrowInExpression],
  ['a long enum', (n) => `export enum ${'a'.repeat(n)}`, removeStatements],
  ['a long interface', (n) => `export interface ${'a'.repeat(n)}`, removeStatements],
  ['a long type', (n) => `export type ${'a'.repeat(n)}`, removeStatements],
  ['blanks after extends', (n) => `export class A extends${blanks(n)}!`, removeStatements],
  ['quotes in a string', (n) => `export const a = "${'\\"'.repeat(n / 2)}`, removeStatements],
  [
    'a string in each statement',
    (n) => 'export const a = \\"\\\n'.repeat(n / 21),
    removeStatements,
  ],
  ['regular expressions', (n) => `export const a = ${'/['.repeat(n / 2)}`, removeStatements],
  [
    'slashes in a regular expression',
    (n) => `export const a = /${'\\/'.repeat(n / 2)}`,
    removeStatements,
  ],
  ['line breaks', (n) => `export const a = 1${'\n'.repeat(n)}.b`, removeStatements],
  ['quotes in an expression', (n) => `{"${'\\"'.repeat(n / 2)}`, findThrowInExpression],
  ['values in a schema', (n) => `<A ${'a={'.repeat(n / 3)}>`, extractComponentSchemas],
  ['many tags of one name', (n) => parts(n, (i) => `<A a${i}/>`), extractComponentProps],
  ['many blank lines and comments', (n) => parts(n, (i) => `a${i}:\n\n#\n`), parseYAML],
  ['block texts', (n) => parts(n, (i) => `a${i}: |\n  x\n\n#\n`), parseYAML],
  ['a long block text', (n) => `a: >+\n${parts(n, (i) => `  ${i}\n\n   y\n`)}`, parseYAML],
  ['blank lines in a block text', (n) => `a: >\n  x\n${'\n'.repeat(n)}  y`, parseYAML],
  ['blanks after a block mark', (n) => `a: |${blanks(n)}x\nb-: |${blanks(n)}x`, parseYAML],
  ['block marks in a line', (n) => `- ${': | #\u2028'.repeat(n / 6)}`, parseYAML],
  ['lists of objects', (n) => `a:\n${parts(n, (i) => `  - b${i}: 1\n    c-d: 2\n`)}`, parseYAML],
  [
    'lists in lists',
    (n) => `a:\n${parts(n, () => `  - - - 1\n      - b:\n        - 2\n`)}`,
    parseYAML,
  ],
  ['a long line of lists', (n) => `a:\n  ${'- '.repeat(n / 2)}x`, parseYAML],
  ['a long key in lists', (n) => `a:\n  ${'- '.repeat(90)}${'b'.repeat(n)}`, parseYAML],
  ['many colons', (n) => `a:\n  - ${'b:c '.repeat(n / 4)}`, parseYAML],
  ['a quoted key without an end', (n) => `"${'\\"'.repeat(n / 2)}`, parseYAML],
  ['blanks behind a quoted key', (n) => `"a"${blanks(n)}x`, parseYAML],
  ['blank lines below keys in keys', (n) => `a:\n b:\n  c:\n${'\n'.repeat(n)}`, parseYAML],
  ['a long list in brackets', (n) => `a: [${'b, '.repeat(n / 3)}]`, parseYAML],
  ['brackets without an end', (n) => `a: ${'['.repeat(n)}`, parseYAML],
  ['many lists without an end', (n) => parts(n, (i) => `a${i}: [b [c]\n`), parseYAML],
  ['lists without an end in lists', (n) => `a:\n${'  - [b, [c]\n'.repeat(n / 11)}`, parseYAML],
  [
    'quotes without an end in lists',
    (n) => `${parts(n / 2, (i) => `a${i}: ["b]\n`)}${"c: ['d]\n".repeat(n / 18)}`,
    parseYAML,
  ],
  ['many lists that are not read', (n) => parts(n, (i) => `a${i}: [*b] # c\n`), parseYAML],
  ['a long list that is not read', (n) => `a: [*b,\n${'  c, # d\n'.repeat(n / 9)}]`, parseYAML],
  [
    'many quotes without an end',
    (n) => parts(n, (i) => `a${i}: ${i % 2 ? '"' : "'"}\\\\ b\n`),
    parseYAML,
  ],
  ['blank lines in a list', (n) => `a: [${'\n'.repeat(n / 2)}${blanks(n / 2)}b]`, parseYAML],
  ['blanks in a value', (n) => `a: [b${blanks(n / 2)}c, d]\ne: b${blanks(n / 2)}c`, parseYAML],
  ['escapes', (n) => `a: "${'\\n'.repeat(n / 4)}"\nb: ["${'\\"'.repeat(n / 4)}`, parseYAML],
  [
    'line breaks behind a backslash',
    (n) => `a: "${'\\\\\n '.repeat(n / 6)}${'\n'.repeat(n / 6)}"\nb: "${'\\\\\n'.repeat(n / 6)}`,
    parseYAML,
  ],
  ['many tags', (n) => parts(n, (i) => `a${i}: !b\n  c: 1\n`), parseYAML],
  ['tags with a list', (n) => parts(n, (i) => `a${i}: !b\n- c: 1\n`), parseYAML],
  ['long numbers', (n) => `a: ${'9'.repeat(n / 2)}\nb: ${'0'.repeat(n / 2)}x`, parseYAML],
  ['two quotes each', (n) => `a: '${"''".repeat(n / 4)}'\nb: '${"''".repeat(n / 4)}x`, parseYAML],
  ['many empty keys', (n) => parts(n, (i) => `a${i}:\n`), parseYAML],
])('reads %s in linear time', async (label, fill, read) => {
  await expectFast(label, LENGTH, fill, (text) => {
    try {
      read(text)
    } catch {
      // Only the time counts
    }
  })
})

it.each<[string, (length: number) => string]>([
  ['runs of backticks', (n) => parts(n, (i) => `${'`'.repeat(i % 600)} `)],
  ['single backticks in paragraphs', (n) => 'a ` b\n\n'.repeat(n / 7)],
  ['escaped backticks', (n) => '\\`'.repeat(n / 2)],
  ['fences without an end', (n) => '- ```\n\n'.repeat(n / 7)],
  ['longer and longer fences', (n) => parts(n, (i) => `${'~'.repeat(3 + (i % 500))}\n\n> `)],
  ['open braces', (n) => '{'.repeat(n)],
  ['open braces on lines', (n) => '{\n'.repeat(n / 2)],
  ['closed braces on lines', (n) => `a\n${'{\n'.repeat(n / 4)}${'}\n'.repeat(n / 4)}`],
  ['marks below a text', (n) => `a\n${'- 2. '.repeat(n / 5)}`],
  ['numbers below texts', (n) => 'a\n- 2. b\n\n'.repeat(n / 10)],
  ['open templates', (n) => '{`'.repeat(n / 2)],
  ['open substitutions', (n) => '{`${'.repeat(n / 4)],
  ['strings without an end', (n) => `{${`="\\`.repeat(n / 3)}`],
  ['strings in paragraphs', (n) => `{="a'b\n\n`.repeat(n / 8)],
  ['comments without an end', (n) => '{/* '.repeat(n / 4)],
  ['tags with open strings', (n) => `<A x="b' y='`.repeat(n / 11)],
  ['tags with open values', (n) => '<A x={b '.repeat(n / 8)],
  ['tags on lines', (n) => 'a\n<A\nx\n'.repeat(n / 7)],
  ['tags with many blanks', (n) => `<A ${blanks(n / 2)}<${`/${blanks(100)}`.repeat(n / 202)}`],
  ['deep quotes', (n) => `${'>'.repeat(n / 2)} \`\`\`\n${'>\n'.repeat(n / 4)}`],
  ['a long list', (n) => '- a\n'.repeat(n / 4)],
  ['many paragraphs', (n) => 'a\n\n'.repeat(n / 3)],
  ['many lines of =', (n) => '=\n'.repeat(n / 2)],
  ['many headings', (n) => '# a\n'.repeat(n / 4)],
  ['a list with tabs', (n) => '-\t- a\n\t\tb\n'.repeat(n / 10)],
  ['many lines with a backslash', (n) => 'a\\\n'.repeat(n / 3)],
  ['deep lists', (n) => `${'- '.repeat(n / 4)}a\n${'  b\n'.repeat(n / 8)}`],
  ['many lists', (n) => parts(n, (i) => `${blanks(i % 300)}- a\n`)],
  ['markers and blanks', (n) => `-${blanks(n / 2)}\n>${blanks(n / 2)}x`],
])('finds the code in %s in linear time', async (label, fill) => {
  await expectFast(label, LENGTH, fill, (text) => findCode(text))
})

it('renders code in many children in linear time', async () => {
  const render = (mdx: string) =>
    renderMDXWithProps(mdx, {}, { components: { A: ({ children }) => `${children}!` } })
  await expectFast('code', LENGTH, (n) => '<A>`<A>`</A>'.repeat(n / 12), render)
  await expectFast(
    'changed',
    LENGTH,
    (n) => `<A>${'`<A>` '.repeat(n / 6)}</A>`,
    (mdx) => renderMDXWithProps(mdx, {}, { components: { A: () => '`<A'.repeat(mdx.length / 3) } })
  )
})

it.each<[string, (length: number) => string, (props: Record<string, unknown>) => string]>([
  [
    'code twice',
    (n) => `<A>${parts(n, (i) => `\`<B/>${i}\` `)}</A>`,
    ({ children }) => `${children}${children}`,
  ],
  [
    'code without its marks',
    (n) => `<A>${parts(n, (i) => `\`<B/>${i}\` <B/>`)}</A>`,
    ({ children }) => String(children).replaceAll('`', ''),
  ],
  [
    'many props with tags',
    (n) => `<A ${parts(n, (i) => `p${i}="<B/>${i}" `)}/>`,
    (props) => Object.values(props).join(' '),
  ],
  [
    'many props with tags in many elements',
    (n) => `<A ${parts(n / 2, (i) => `p${i}="<B/>${i}" `)}/>${'<A />'.repeat(n / 10)}`,
    () => '<B/>',
  ],
  [
    'props and children with the same tags',
    (n) => `<A x="${'<B/> '.repeat(n / 10)}" />${parts(n / 2, (i) => `<A><B/> ${i}</A>`)}`,
    ({ children }) => `${children}!`,
  ],
  [
    'a long prop with starts of itself',
    (n) => `<A x="${'<B '.repeat(n / 6)}" />`,
    () => `${'<B '.repeat(30_000)}/>`,
  ],
])('holds %s in linear time', async (label, fill, A) => {
  const components = { A, B: () => '' }
  await expectFast(label, LENGTH / 2, fill, (mdx) => renderMDXWithProps(mdx, {}, { components }))
})

it.each<[string, (length: number) => string, (length: number) => string]>([
  ['the caller', (n) => '<A><B/> x</A>'.repeat(n / 13), (n) => '<B/> '.repeat(n / 5)],
  [
    'the page',
    (n) => `<A t="${'<B/> '.repeat(n / 5)}" />${'<A><B/> x</A>'.repeat(n / 13)}`,
    () => '',
  ],
])('looks for props of %s in many children in linear time', async (label, fill, fillProp) => {
  const components = { A: (p: Record<string, unknown>) => `${p['children']}!`, B: () => '' }
  await expectFast(
    label,
    LENGTH / 4,
    (n) => ({ mdx: fill(n), t: fillProp(n) }),
    ({ mdx, t }) => renderMDXWithProps(mdx, { A: { t } }, { components })
  )
})

it.each([
  ['tags of HTML with open strings', '<a b="'],
  ['strings in tags of HTML', `<a b="'" c='"' > "`],
  ['escaped tags in tags of HTML', '&lt;<b>'],
  ['strings in one tag of HTML', '"a" \'b\' ', '<a '],
])('counts escaped code beside %s in linear time', async (label, part, start = '') => {
  const components = { A: () => `${html}<B>x</B>`, B: () => '' }
  let html = ''
  await expectFast(
    label,
    LENGTH / 2,
    (n) => start + part.repeat(n / part.length),
    (text) => {
      html = text
      return renderMDXWithProps('<A>`<B>` <B>y</B></A>', {}, { components })
    }
  )
})

it('compares elements in each other in linear time', async () => {
  const A = (p: Record<string, unknown>) => `*${String(p['children']).replace('`', '')}`
  await expectFast(
    'elements',
    LENGTH / 4,
    (n) => `<A>\`<B>\`${'<B>'.repeat(n / 8)}${'</B>'.repeat(n / 8)}</A>`,
    (mdx) => renderMDXWithProps(mdx, {}, { components: { A, B: () => '' } })
  )
})

it('renders many elements without an end in linear time', async () => {
  const render = (mdx: string) => renderMDXWithProps(mdx, {}, { components: { A: () => '' } })
  await expectFast('elements', LENGTH, (n) => '</A>'.repeat(n / 7) + '<A>'.repeat(n / 7), render)
  await expectFast(
    'blanks',
    LENGTH,
    (n) => `</A><A>${'</A '.repeat(n / 8)}${blanks(n / 2)}<`,
    render
  )
  await expectFast('closed elements', LENGTH, (n) => '<A>x</A  >'.repeat(n / 10), render)
})

it('finds an error behind code in backticks', () => {
  const mdx = '``{throw Error()}`` {throw Error()}'
  expect(findThrowInExpression(mdx)).toBe(mdx.lastIndexOf('throw'))
  expect(findThrowInExpression('```{ `` {throw Error()}')).toBe('```{ `` {'.length)
})

it('reads the same statements as before', () => {
  for (const statement of [
    'export enum a1 {\n  b\n}',
    'export class A extends B  {\n}',
    'export class A extends   {\n}',
    'export type a = 1 |\n  2',
    'export const a = 1\n\n\n  .b',
    'export const a = "\\";" + \'\\\';\' + /[/;"]\\/;/g; // c',
    'export const a = /[/;/]/g',
  ]) {
    expect(removeStatements(`${statement}\n\nText`), statement).toBe('\nText')
  }
})

it('reads what follows an empty key, and not what follows the first equal line', () => {
  expect(parseYAML('a:\n  x:\n    - 1\nb:\n  x:\n    c: 2')).toEqual({
    a: { x: [1] },
    b: { x: { c: 2 } },
  })
})

it('reads frontmatter as if its blank lines and comments were not there', () => {
  expect(parseYAML('a:\n\n  - 1')).toEqual({ a: [1] })
  expect(parseYAML('a:\n  # c\n  - 1\n# - 3\n\n  - 2')).toEqual({ a: [1, 2] })
  expect(parseYAML('a:\n  b:\n# c\n    - 1\n# d: 1\n    - 2\n  e: "# f"')).toEqual({
    a: { b: [1, 2], e: '# f' },
  })
  expect(parseYAML('a:\n\n# c\nb: 1')).toEqual({ a: {}, b: 1 })
})
