import { describe, expect, it } from 'vitest'
import { compileMDX, parseMDX } from '../src/mdx.js'
import { parseYAML } from '../src/mdx-utils.js'

describe('block texts in the frontmatter', () => {
  it.each<[string, Record<string, unknown>]>([
    ['a: |\n  x\n  y\nb: 1', { a: 'x\ny\n', b: 1 }],
    ['a: |-\n  x\n  y\nb: 1', { a: 'x\ny', b: 1 }],
    ['a: |+\n  x\n\nb: 1', { a: 'x\n\n', b: 1 }],
    ['a: |+\n  x\n', { a: 'x\n\n' }],
    ['a: >\n  x\n  y\n\n  z\nb: 1', { a: 'x y\nz\n', b: 1 }],
    ['a: >-\n  x\n    code\n    more\n  y', { a: 'x\n  code\n  more\ny' }],
    ['a: >+\n\n  x\n\n\n  y\n\nb: 1', { a: '\nx\n\ny\n\n', b: 1 }],
    // What looks like YAML belongs to the text
    ['a: |\n  # x\n\n  b: 2\n  - c\n  "d\nb: 1', { a: '# x\n\nb: 2\n- c\n"d\n', b: 1 }],
    ['a: |\n    x\n      y\n\n    z', { a: 'x\n  y\n\nz\n' }],
    ['a: |2-\n    x\n  y', { a: '  x\ny' }],
    ['a: |-2 # comment\n    x\n  y', { a: '  x\ny' }],
    ['a: |\n  x\r\n  y\r\nb: 1', { a: 'x\ny\n', b: 1 }],
    ['a: |\n  x\n# comment\n\nb: 1', { a: 'x\n', b: 1 }],
    ['a: |\nb: >-\n\nc: |+\n\nd: 1', { a: '', b: '', c: '\n', d: 1 }],
    ['a:\n  b: |\n    x\n  c: 1', { a: { b: 'x\n', c: 1 } }],
    ['a:\n  - |\n    x\n    y\n  - >-\n    z\n  - 1\nb: 1', { a: ['x\ny\n', 'z', 1], b: 1 }],
    ['a:\n- |-\n  x\n- 2', { a: ['x', 2] }],
    // A key that is not read keeps its lines to itself
    ['`a`: |\n  b: 2\nb: 1', { b: 1 }],
    ['a:\n  - b: |\n      x', { a: [{ b: 'x\n' }] }],
    ['a:\n  - Weiter: >\n      b: 2\n  - 1\nb: 1', { a: [{ Weiter: 'b: 2\n' }, 1], b: 1 }],
    ['a:\n  - - |\n      x\nb: 1', { a: [['x\n']], b: 1 }],
    [
      'faq:\n  - q: |\n      One\n    a: 1\n  - q: |\n      Two\n    a: 2\nb: 3',
      {
        faq: [
          { q: 'One\n', a: 1 },
          { q: 'Two\n', a: 2 },
        ],
        b: 3,
      },
    ],
    ['my-list:\n  - q: |\n      One\n    a: 1\nb: 3', { 'my-list': [{ q: 'One\n', a: 1 }], b: 3 }],
    // No block texts
    ['a: "|"\nb: > 90%\nc: |x|', { a: '|', b: '> 90%', c: '|x|' }],
  ])('reads %j', (yaml, expected) => {
    expect(parseYAML(yaml)).toEqual(expected)
  })

  it('fills them in, and goes on with the page', async () => {
    const mdx = '---\nintro: >-\n  One\n  two\nnote: |\n  <Card>\n---\n\n{intro}'
    expect(parseMDX(mdx)).toMatchObject({
      ...{ frontmatter: { intro: 'One two', note: '<Card>\n' }, components: [] },
    })
    expect((await compileMDX(mdx))({})).toBe('\nOne two')
  })

  it.each([
    ['b: 1\n\na: |\n    x\n  y', 5, 'y'],
    ['a: |\n  x\n# c\n  y', 4, 'y'],
    ['a: >2x\n  y', 1, 'a: >2x'],
  ])('names the line of what it cannot read in %j', (yaml, line, text) => {
    const read = () => parseMDX(`---\n${yaml}\n---\n\nPage`)
    expect(read).toThrow(`line ${line} of the frontmatter`)
    expect(read).toThrow(text)
  })
})
