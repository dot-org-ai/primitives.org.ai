import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseMDX, renderMDXWithProps } from '../src/mdx.js'
import { parseYAML } from '../src/mdx-utils.js'

describe('lists and objects in brackets in the frontmatter', () => {
  it.each<[string, Record<string, unknown>]>([
    ['tags: [a, b c, 1, true, -2.5]\nb: 1', { tags: ['a', 'b c', 1, true, -2.5], b: 1 }],
    ['a: []\nb: {}\nc: [ ]\nd: [1, ]', { a: [], b: {}, c: [], d: [1] }],
    ['a: {b: 1, "c d": x y, \'e\': {f: [2]}}', { a: { b: 1, 'c d': 'x y', e: { f: [2] } } }],
    [
      'a: ["b, c", \'d]\', "}", https://x.y/z, e:f]',
      { a: ['b, c', 'd]', '}', 'https://x.y/z', 'e:f'] },
    ],
    ['a: [b: 1, {c}, {d: }, null, ~]', { a: [{ b: 1 }, { c: null }, { d: null }, null, null] }],
    ['a: [\n  b,\n  c\n]\nd: 1', { a: ['b', 'c'], d: 1 }],
    ['a:\n  [\n    b, # c, d\n\n    # ]\n    "e\n     f",\n  ]\ng: 1', { a: ['b', 'e f'], g: 1 }],
    ['a: { b: c\n    d\n\n    e, f: 1 } # g\nh: 1', { a: { b: 'c d\ne', f: 1 }, h: 1 }],
    [
      'a:\n  - [1, 2]\n  - {b: 3,\n     c: 4}\n  -\n    [5]\n  - d: [6]\n    e: 7',
      {
        a: [[1, 2], { b: 3, c: 4 }, [5], { d: [6], e: 7 }],
      },
    ],
    ['a: [b#c, d] # e]', { a: ['b#c', 'd'] }],
  ])('reads %j', (yaml, expected) => {
    expect(parseYAML(yaml)).toEqual(expected)
  })

  it('reads JSON as JSON.parse() does', () => {
    const json = String.raw`{"a":[1,-2.5e3,true,false,null,"\u00e9\ud83d\ude00\"\\\/\b\f\n\r\t"],"b":{"c":[],"d":{}},"":" x "}`
    expect(parseYAML(`a: ${json}`)).toEqual({ a: JSON.parse(json) })
    const lines = JSON.stringify(JSON.parse(json), null, 2).replace(/\n/g, '\n  ')
    expect(parseYAML(`a: ${lines}\nb: 1`)).toEqual({ a: JSON.parse(json), b: 1 })
  })

  it.each([
    'a: [*b]',
    'a: {b: !!str 1}',
    'a: {? b : c}',
    'a: {[b]: c}',
    'a: {__proto__: 1}',
    'a: [*b, "c # d"]',
    `a: ${'['.repeat(200)}${']'.repeat(200)}`,
    // Broken, but the page rendered before
    'a: [b](c) [d]',
    'a: [b [c]',
    'a: [b,, c]',
  ])('keeps the text of %s', (yaml) => {
    expect(parseYAML(`${yaml}\nz: 1`)).toEqual({ a: yaml.slice(3), z: 1 })
  })

  it('keeps the text of one over several lines that is not read', () => {
    expect(parseYAML('my-a: [\n  !b c, # d\n  *e\n] # f\nz: 1')).toEqual({
      'my-a': '[\n  !b c, # d\n  *e\n]',
      z: 1,
    })
    expect(() => parseYAML('a: [*b,\n  c\nz: 1')).toThrow('unclosed array')
  })

  it('refuses one without an end, as before', () => {
    expect(() => parseYAML('a: [b, c\nd: 1')).toThrow('unclosed array')
    expect(() => parseYAML('a: {b: c\nd: }')).toThrow('unclosed object')
    expect(() => parseYAML('a: [b](c)')).toThrow('unclosed array')
  })

  it('leaves the props of components to JSON.parse()', () => {
    expect(parseMDX('<A x={[1, "b"]} y={[a, b]} />').componentProps).toEqual({
      A: { x: [1, 'b'], y: '[a, b]' },
    })
  })
})

describe('comments and quotes in the frontmatter', () => {
  it.each<[string, Record<string, unknown>]>([
    ['a: b # c\nd: 1 #e\nf: true\t# g', { a: 'b', d: 1, f: true }],
    [
      'a: b#c\nd: https://x.y/#z\ne: "f # g" # h\ni: \'j # k\'',
      { a: 'b#c', d: 'https://x.y/#z', e: 'f # g', i: 'j # k' },
    ],
    ['a: # b\n  - c # d: e\n  - # f\n    g: 1 # h\n  - "i" # j', { a: ['c', { g: 1 }, 'i'] }],
    [String.raw`a: "b\nc\t\"d\" \\ \u00e9\x41\/"`, { a: 'b\nc\t"d" \\ éA/' }],
    ["a: 'it''s \\n'\n'b''c': 1\n\"d\\\"e\": 2", { a: "it's \\n", "b'c": 1, 'd"e': 2 }],
    ['a: ""\nb: \'\'', { a: '', b: '' }],
    ['a: "\\U0001F600x\\N\\_\\L\\P\\ y"', { a: '\u{1F600}x\x85\xa0\u2028\u2029 y' }],
    ['a: "b\\\n  c \\\n\n\n  d\\ \n  e\\\t\n  \\  f"', { a: 'bc \n\nd  e\t   f' }],
    ['a: ["b\\\n  c", "d\\\\\n  e"]', { a: ['bc', 'd\\ e'] }],
    ['a: #b\n  c: 1\nd: #e\n- 1\nf:\n  - #g\n    h: 2', { a: { c: 1 }, d: [1], f: [{ h: 2 }] }],
  ])('reads %j', (yaml, expected) => {
    expect(parseYAML(yaml)).toEqual(expected)
  })

  it('reads a text in quotes over several lines', () => {
    const yaml = 'a: "b\n  my-c: [\n\n  d" # e\nf:\n  - \'g\n    h\'\ni: 1'
    expect(parseYAML(yaml)).toEqual({ a: 'b my-c: [\nd', f: ['g h'], i: 1 })
    // The next line is not a part of it
    expect(parseYAML('a: "b\nc: "d"\ne: \'f\ng: h\'')).toEqual({
      a: '"b',
      c: 'd',
      e: "'f",
      g: "h'",
    })
  })

  it('keeps what is no comment and no escape for sure', () => {
    // YAML has a comment in the first and errors in the others
    const yaml = String.raw`a: #fff
b: "C:\dir"
c: 'it's'
d: "e" or "f"
g: "h
i:
  - #fff
  - #000
  -[`
    expect(parseYAML(yaml)).toEqual({
      ...{ a: '#fff', b: 'C:\\dir', c: "it's", d: 'e" or "f', g: '"h', i: ['#fff', '#000', '['] },
    })
  })

  it('reads the example of the README', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
    expect(parseYAML(/```yaml\n([^]*?)```/.exec(readme)![1]!)).toEqual({
      title: 'Tabs\t and "quotes"',
      'my-key': "it's",
      tags: ['a', 'b', 1, true],
      author: { name: 'Ann', links: ['https://a.b/#c'] },
      questions: [{ q: 'What?', a: 'Several\nlines\n' }],
    })
  })

  it('keeps an escape that YAML does not know', () => {
    const text = '\\q \\xZZ \\u12 \\U00110000'
    expect(parseYAML(`a: "${text}"`)).toEqual({ a: text })
  })

  it.each([
    'a: { name: Ann, b: [1, { c: null }] }',
    'a:\n  name: Ann\n  b:\n    - 1\n    - { c: null }',
  ])('fills an object in as JSON from %j', async (yaml) => {
    const mdx = `---\n${yaml}\n---\n{a}, {a}`
    const json = '{"name":"Ann","b":[1,{"c":null}]}'
    expect(await renderMDXWithProps(mdx, {}, {})).toBe(`${json}, ${json}`)
  })

  it.each([
    ['a: {toString: 1}', '{"toString":1}'],
    ['a:\n  valueOf: 1\n  toString: 2', '{"valueOf":1,"toString":2}'],
    ['a: [b, {toString: 1}, [c, {d: 2}], null, 3]', 'b,{"toString":1},c,{"d":2},,3'],
    ['a:\n  - q: x\n  - q: y', '{"q":"x"},{"q":"y"}'],
    ['a: [b, [c, d]]', 'b,c,d'],
    ['a: []', ''],
    ['a:', '{}'],
  ])('fills %j in as %s', async (yaml, text) => {
    expect(await renderMDXWithProps(`---\n${yaml}\n---\n<{a}>`, {}, {})).toBe(`<${text}>`)
  })

  it('keeps the lines below an anchor or a tag out of the fields around them', () => {
    const yaml =
      'a: &b\n  c: 1\n\n  d:\n    e: 2\nf: !!str |\n  g: 3\nh:\n  - !i\n    j: 4\n  - 5\nk: 6'
    expect(parseYAML(yaml)).toEqual({ a: '&b', f: '!!str |', h: ['!i', 5], k: 6 })
  })

  it.each<[string, unknown]>([
    ['Infinity', 'Infinity'],
    ['-Infinity', '-Infinity'],
    ['.inf', Infinity],
    ['-.Inf', -Infinity],
    ['.NaN', NaN],
    ['1e999', '1e999'],
    ['9007199254740991', 9007199254740991],
    ['9007199254740993', '9007199254740993'],
    ['-12345678901234567890', '-12345678901234567890'],
    ['0xffffffffffffffff', '0xffffffffffffffff'],
    ['007', 7],
    ['+5', 5],
    ['0.1', 0.1],
    ['1e3', 1000],
  ])('reads the number %s', (text, value) => {
    expect(parseYAML(`a: ${text}\nb: [${text}]`)).toEqual({ a: value, b: [value] })
  })

  it('keeps a list at the indent of its key with a tag out of the fields around it', () => {
    const yaml =
      'a: !!seq\n- b: 1\n  c: 2\n- d: |\n    e: 3\nf:\n  - g: &h\n    - i: 4\n      j: 5\n    k: 6\n  - !l\n  - m\nn: 7'
    expect(parseYAML(yaml)).toEqual({ a: '!!seq', f: [{ g: '&h', k: 6 }, '!l', 'm'], n: 7 })
  })

  it('fills the values in', async () => {
    const mdx = '---\ntags: [a, b] # c\ntitle: "x\\ty" # z\n---\n{tags}: {title}'
    expect(await renderMDXWithProps(mdx, {}, {})).toBe('a,b: x\ty')
  })
})
