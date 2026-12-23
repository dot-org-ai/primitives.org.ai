import { describe, expect, it } from 'vitest'
import { parseMDX } from '../src/mdx.js'
import { parseYAML } from '../src/mdx-utils.js'

describe('objects in the frontmatter', () => {
  it.each<[string, Record<string, unknown>]>([
    [
      'faq:\n  - q: What?\n    a: This\n  - q: Why?\n    a: That\nend: 1',
      {
        faq: [
          { q: 'What?', a: 'This' },
          { q: 'Why?', a: 'That' },
        ],
        end: 1,
      },
    ],
    ['faq:\n- q: 1\n  a: 2\n- 3\nend: 1', { faq: [{ q: 1, a: 2 }, 3], end: 1 }],
    [
      'a:\n  -\n    b: 1\n    c: 2\n  -   d: 3\n      e: 4',
      {
        a: [
          { b: 1, c: 2 },
          { d: 3, e: 4 },
        ],
      },
    ],
    [
      'a:\n  - b:\n      c: 1\n      d:\n        - e: 2\n          f: 3\n        - 4\n    g: 5\nh: 6',
      { a: [{ b: { c: 1, d: [{ e: 2, f: 3 }, 4] }, g: 5 }], h: 6 },
    ],
    ['a:\n  - b:\n    - 1\n    - 2\n    c: 3\n  - 4', { a: [{ b: [1, 2], c: 3 }, 4] }],
    ['a:\n  - - 1\n    - b: 2\n      c: 3\n  - - 4\nd: 5', { a: [[1, { b: 2, c: 3 }], [4]], d: 5 }],
    ['a:\n  -\n    - 1\n    - 2\n  - 3', { a: [[1, 2], 3] }],
    // Block texts
    [
      'a:\n  - q: |\n      b: 2\n      - c\n    a: >-\n      x\n      y\n  - - |\n      z\nd: 1',
      { a: [{ q: 'b: 2\n- c\n', a: 'x y' }, ['z\n']], d: 1 },
    ],
    // Blank lines and comments
    ['a:\n  - b: 1\n\n# x\n    c: 2\n    # y\n\n  - b: 3', { a: [{ b: 1, c: 2 }, { b: 3 }] }],
    // Other keys
    [
      'my-key: 1\n"a: b": 2\n\'c d\':\n  e f: 3\nog:title: x\nmain: https://a.b',
      { 'my-key': 1, 'a: b': 2, 'c d': { 'e f': 3 }, 'og:title': 'x', main: 'https://a.b' },
    ],
    ['my-key: |\n  b: 2\nb: 1', { 'my-key': 'b: 2\n', b: 1 }],
    ['my-list:\n  - my-key: 1\n    "q": 2', { 'my-list': [{ 'my-key': 1, q: 2 }] }],
    // Texts, though they have a colon
    [
      'a:\n  - https://x.y\n  - 12:30\n  - "b: 1"\n  - \'c: 1\'\n  - -1\n  - -x',
      { a: ['https://x.y', '12:30', 'b: 1', 'c: 1', -1, '-x'] },
    ],
  ])('reads %j', (yaml, expected) => {
    expect(parseYAML(yaml)).toEqual(expected)
  })

  it('reads what it read before though YAML does not allow it', () => {
    expect(parseYAML('a:1\nb:\n  -x\n  -2\nc:\n    d: 1\n  e: 2\nf: 3')).toEqual({
      ...{ a: 1, b: ['x', 2], c: { d: 1, e: 2 }, f: 3 },
    })
    expect(parseYAML('a:\n- 1\nb:2')).toEqual({ a: [1], b: 2 })
    expect(parseYAML('a: b: c\nd: e # f: g')).toEqual({ a: 'b: c', d: 'e # f: g' })
    // No key, so the text stays
    expect(parseYAML('a:\n  - `b`: 1\n  - @c: 2\n  - {d: 3}')).toEqual({
      a: ['`b`: 1', '@c: 2', '{d: 3}'],
    })
  })

  it('refuses __proto__ in every form', () => {
    for (const yaml of ['a:\n  - __proto__: 1', '"__proto__": 1', "a:\n  - - '__proto__':"]) {
      expect(() => parseMDX(`---\n${yaml}\n---\n\nPage`), yaml).toThrow('__proto__')
    }
  })

  it('refuses objects in too many others', () => {
    expect(() => parseYAML(`a:\n  ${'- '.repeat(50_000)}x`)).toThrow('line 2 of the frontmatter')
    expect(() => parseYAML(`a:\n  ${'- '.repeat(50)}x`)).not.toThrow()
  })
})
