import { beforeEach, describe, expect, it } from 'vitest'
import { TextFinder } from '../src/text-finder.js'
import { clearMDXCache, compileMDX, renderMDXWithProps } from '../src/mdx.js'

beforeEach(() => clearMDXCache())

type Renderer = (props: Record<string, unknown>) => string
const F = '```'
const childrenOf: Renderer = (props) => String(props['children'] ?? '')

/** Renders the page with `<B/>` behind it, so that `B` is a component of the page */
async function render(body: string, A: Renderer, more: Record<string, Renderer> = {}) {
  const components = { A, B: () => '[B]', ...more }
  const mdx = `${body} <B/>`
  const rendered = await renderMDXWithProps(mdx, {}, { components })
  expect((await compileMDX(mdx, { components }))({})).toBe(rendered)
  expect(rendered.endsWith(' [B]')).toBe(true)
  return rendered.slice(0, -4)
}

describe('code in the children of a component is no tag, if the renderer', () => {
  it.each<[string, string, Renderer, string]>([
    [
      'returns them twice',
      '<A>`<B/>` <B/></A>',
      (p) => `${childrenOf(p)}|${childrenOf(p)}`,
      '`<B/>` [B]|`<B/>` [B]',
    ],
    [
      'returns them trimmed and twice',
      `<A>\n${F}\n<B/>\n${F}\n<B/>\n</A>`,
      (p) => childrenOf(p).trim().repeat(2),
      `${F}\n<B/>\n${F}\n[B]`.repeat(2),
    ],
    [
      'returns the code once more',
      '<A>`<B/>` <B/></A>',
      (p) => `${childrenOf(p)}|${/`.*`/.exec(childrenOf(p))![0]}`,
      '`<B/>` [B]|`<B/>`',
    ],
    [
      'changes their order',
      '<A>`<B/>`x`<B a/>`x<B/></A>',
      (p) => childrenOf(p).split('x').reverse().join('x'),
      '[B]x`<B a/>`x`<B/>`',
    ],
    [
      'changes the text around it',
      '<A>a `<B/>` a <B/> a `<B/>`</A>',
      (p) => childrenOf(p).replaceAll('a ', 'b '),
      'b `<B/>` b [B] b `<B/>`',
    ],
    [
      'takes it out of its marks',
      '<A>`<B/>` <B a/></A>',
      (p) => childrenOf(p).replace(/`(.*?)`/g, '<code>$1</code>'),
      '<code><B/></code> <B a/>',
    ],
    ['returns an escaped one', '<A>\\<B/> <B/></A>', childrenOf, '\\<B/> [B]'],
    [
      'returns them whole and without the marks',
      '<A>`<B/>` <B/></A>',
      (p) => `${childrenOf(p).replaceAll('`', '')}|${childrenOf(p)}`,
      '<B/> <B/>|`<B/>` [B]',
    ],
    [
      'changes the tag in it',
      '<A>`<B\n  a="b" />` x</A>',
      (p) => childrenOf(p).replace(/\s+/g, ' ').replaceAll('"', "'"),
      "`<B a='b' />` x",
    ],
    [
      'has a tag of that name too, which could be the code',
      '<A>`<B/>`</A>',
      (p) => `<B/>${childrenOf(p)}`,
      '<B/>`<B/>`',
    ],
    [
      'has a tag of another name',
      '<A>`<C/>`</A>',
      (p) => `<B/>${childrenOf(p)}<B/>`,
      '[B]`<C/>`[B]',
    ],
  ])('%s', async (_, body, A, expected) => {
    expect(await render(body, A)).toBe(expected)
  })

  it('returns them twice in another one that does so too', async () => {
    const twice: Renderer = (props) => childrenOf(props).repeat(2)
    expect(await render('<A>`<B/>`<C>`<B/>`<B/></C></A>', twice, { C: twice })).toBe(
      '`<B/>``<B/>`[B]`<B/>`[B]'.repeat(2)
    )
  })
})

describe('a prop is no tag, if it', () => {
  it.each<[string, string, Renderer, string]>([
    ['is a list', '<A x={["<B/>"]} />', (p) => (p['x'] as string[]).join(), '<B/>'],
    ['is a list as JSON', '<A x={["\\"<B/>"]} />', (p) => JSON.stringify(p['x']), '["\\"<B/>"]'],
    ['has a tag without an end', '<A x="<B" /> y />', (p) => `(${p['x']})`, '(<B) y />'],
    ['has the character of a mark', '<A x="\uE0000;<B/>" />', (p) => `${p['x']}`, '\uE0000;<B/>'],
    [
      'has code that is in the children too',
      '<A x="`<B/>` <B/>">`<B/>`</A>',
      (p) => `${p['x']}${childrenOf(p)}`,
      '`<B/>` <B/>`<B/>`',
    ],
    ['is trimmed', '<A x=" <B/> " />', (p) => `${p['x']}`.trim(), '<B/>'],
    ['is not used', '<A x="<B/> x">a <B/></A>', (p) => childrenOf(p).replace('a', 'b'), 'b [B]'],
    ['is there twice', '<A x="<B/>" />', (p) => `${p['x']}${p['x']}`, '<B/><B/>'],
  ])('%s', async (_, body, A, expected) => {
    expect(await render(body, A)).toBe(expected)
  })
})

it('fills in a key with the character of a mark', async () => {
  const mdx = '---\n"\uE000k": v\n---\n{\uE000k} `{\uE000k}` {k} <L x={\uE000k} y="{\uE000k}">'
  expect(
    await renderMDXWithProps(mdx.replace(/>$/, ' />'), {}, { components: { L: String } })
  ).toBe(`v \`{\uE000k}\` {k} ${String({})}`)
})

it.each([
  ['a\n- 2. ', false],
  ['a\n- - 2) ', false],
  ['a\n> 2. ', false],
  ['a\n1. 2. - ', false],
  ['a\n- 1. ', true],
  ['a\n- * ', true],
  ['a\n\n- 2. ', true],
  ['- a\n- 2. ', true],
  ['> a\n- 2. ', true],
  ['> a\nb\n- 2. ', true],
  ['<B/>\n2. a\n- 2. ', true],
  ['# a\n- 2. ', true],
  ['# a\n2. ', true],
  ['---\n2. ', true],
  ['<B/>\n2. ', true],
  ['> a\n2. ', true],
  ['> a\nb\n2. ', true],
  ['> a\n- > 2. ', true],
  ['---\na\n2. ', false],
  ['b\n\n  a\n2. ', false],
  ['a\n2. b\n3. ', false],
  ['a\n---\n- 2. ', true],
  ['<B/>\n- 2. ', true],
])('reads a fence behind these marks as MDX does: %j', async (start, isCode) => {
  const inside = start.split('\n').at(-1)!.replace(/[^>]/g, ' ')
  const body = `${start}${F}\n${inside}<B/>\n\n`
  const expected = body.replaceAll(/<B\/>/g, (tag, at) => (isCode && at > 5 ? tag : '[B]'))
  expect(await render(body, String)).toBe(expected)
})

it('finds each place of many texts', () => {
  let seed = 3
  const random = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return Math.floor((seed / 2147483648) * max)
  }
  const text = (length: number) => Array.from({ length }, () => 'ab<'[random(3)]).join('')
  for (let i = 0; i < 300; i++) {
    const texts = Array.from({ length: random(5) }, () => text(1 + random(4)))
    const source = text(random(20))
    const held = new Array<boolean>(source.length).fill(false)
    for (const part of texts) {
      for (let at = source.indexOf(part); at >= 0; at = source.indexOf(part, at + 1)) {
        held.fill(true, at, at + part.length)
      }
    }
    const ranges = new TextFinder(texts).find(source)
    const found = new Array<boolean>(source.length).fill(false)
    for (const { start, end } of ranges) found.fill(true, start, end)
    expect(found, JSON.stringify([texts, source])).toEqual(held)
  }
})
