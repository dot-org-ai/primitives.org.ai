import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { renderMDXWithProps } from '../src/mdx.js'
import { extractMetadata, findThrowInExpression } from '../src/mdx-metadata.js'
import { removeStatements } from '../src/mdx-statements.js'
import { extractComponentProps, parseYAML, validateMDX } from '../src/mdx-utils.js'

const LENGTH = 200_000
const blanks = (length: number) => ' '.repeat(length)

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
])('reads %s in linear time', async (label, fill, read) => {
  await expectFast(label, LENGTH, fill, (text) => {
    try {
      read(text)
    } catch {
      // Only the time counts
    }
  })
})

it('renders many elements without an end in linear time', async () => {
  const render = (mdx: string) => renderMDXWithProps(mdx, {}, { components: { A: () => '' } })
  await expectFast('elements', LENGTH, (n) => '</A>'.repeat(n / 7) + '<A>'.repeat(n / 7), render)
})

it('finds an error behind code in backticks', () => {
  const mdx = '``{throw Error()}`` {throw Error()}'
  expect(findThrowInExpression(mdx)).toBe(mdx.lastIndexOf('throw'))
  expect(findThrowInExpression('```{ `` {throw Error()}')).toBe('```{ `` {'.length)
})
