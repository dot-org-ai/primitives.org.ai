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
      '<code><B/></code> [B]',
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

const escape = (text: string) => text.replaceAll('<', '&lt;').replaceAll('>', '&gt;')
/** The usual page of docs: Markdown to HTML, with `show` for the text of the code */
const toHTML = (text: string, show: (code: string) => string) =>
  `<p>${text
    .replace(/```\w*\n([^]*?)\n```/g, (_, code: string) => `<pre>${show(code)}</pre>`)
    .replace(/`([^`]+)`/g, (_, code: string) => `<code>${show(code)}</code>`)}</p>`

describe.each<[string, (code: string) => string]>([
  ['escapes it', escape],
  ['escapes it with numbers', (code) => code.replaceAll('<', '&#60;').replaceAll('>', '&#x3e;')],
  ['colors it', (code) => escape(code).replace(/[A-Z]\w*/g, '<b>$&</b>')],
  ['drops it', () => ''],
])('tags beside code are rendered, if the renderer %s', (_, show) => {
  it.each([
    'Use `<B/>`: <B/>',
    'Use `<B/>`: <B>x</B>',
    `${F}tsx\n<B a="1" />\n${F}\n\n<B a="1" />`,
    'Use `<B a="1"/>`: <B b="2" />',
    '`<B/>` `<B/>` <B/> <B/> <B/>',
    '`<B/>` <B a="1"/> <B/>',
  ])('%s', async (children) => {
    const live = toHTML(children, () => '\0').replace(/<B[^>]*>x<\/B>|<B[^>]*>/g, '[B]')
    const codes = [...children.matchAll(/```\w*\n([^]*?)\n```|`([^`]+)`/g)]
    const expected = codes.reduce(
      (html, code) => html.replace('\0', () => show(code[1] ?? code[2]!)),
      live
    )
    expect(await render(`<A>\n${children}\n</A>`, (p) => toHTML(childrenOf(p).trim(), show))).toBe(
      expected
    )
  })
})

it('renders no more tags than the children have, if the code is there both escaped and raw', async () => {
  const both: Renderer = (p) => toHTML(childrenOf(p), (code) => `${escape(code)}|${code}`)
  expect(await render('<A>`<B a/>` <B/></A>', both)).toBe(
    '<p><code>&lt;B a/&gt;|<B a/></code> [B]</p>'
  )
  expect(await render('<A>`<B a/>`</A>', both)).toBe('<p><code>&lt;B a/&gt;|<B a/></code></p>')
})

describe('a prop that is not in the page is no tag', () => {
  const given = async (body: string, props: Record<string, unknown>, A: Renderer) => {
    const components = { A, B: () => '[B]' }
    const rendered = await renderMDXWithProps(`${body} <B/>`, { A: props }, { components })
    expect((await compileMDX(`${body} <B/>`, { components }))({ A: props })).toBe(rendered)
    return String(rendered).slice(0, -4)
  }
  const both: Renderer = (p) => `<h1>${p['t']}</h1>${childrenOf(p)}`

  it.each<[string, string, unknown, Renderer, string]>([
    ['alone', '<A/>', '<B/>', both, '<h1><B/></h1>'],
    ['in an element', '<A>x</A>', 'a <B>b</B>', both, '<h1>a <B>b</B></h1>x'],
    ['beside a tag in the children', '<A>x <B/></A>', '<B/>', both, '<h1><B/></h1>x [B]'],
    ['with the text of the children', '<A><B/></A>', 'a <B/> ', both, '<h1>a <B/> </h1><B/>'],
    ['trimmed', '<A><B/></A>', 'a <B/> ', (p) => `${p['t']}`.trim() + childrenOf(p), 'a <B/><B/>'],
    ['not returned', '<A><B/></A>', '<B/>', childrenOf, '[B]'],
    [
      'escaped, beside children as HTML',
      '<A>*x* <B/></A>',
      '<B/>',
      (p) => `${escape(`${p['t']}`)}${childrenOf(p).replace(/\*(.*?)\*/g, '<i>$1</i>')}`,
      '&lt;B/&gt;<i>x</i> [B]',
    ],
    ['in a list', '<A/>', [{ a: '<B/>' }], (p) => (p['t'] as [{ a: string }])[0].a, '<B/>'],
    [
      'in a map',
      '<A/>',
      new Map([['a', '<B/>']]),
      (p) => [...(p['t'] as Map<string, string>).values()].join(),
      '<B/>',
    ],
  ])('%s', async (_, body, t, A, expected) => {
    expect(await given(body, { t }, A)).toBe(expected)
  })

  it('except for the children', async () => {
    expect(await given('<A/>', { children: 'x <B/>', t: '<B/>' }, both)).toBe('<h1><B/></h1>x [B]')
    expect(await render('<A children="<B/>" />', childrenOf)).toBe('<B/>')
  })

  it('and may have a loop or a getter that throws', async () => {
    const t: Record<string, unknown> = { a: '<B/>', b: null, c: undefined }
    t['t'] = t
    Object.defineProperty(t, 'd', { enumerable: true, get: () => expect.unreachable() })
    expect(await given('<A/>', { t }, (p) => `${(p['t'] as typeof t)['a']}`)).toBe('<B/>')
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
  ['- a\n  - 2. ', false],
  ['- a\n  2. ', false],
  ['1. a\n\n   b\n   2. ', false],
  ['> a\n> - 2. ', false],
  ['- a\n2. ', true],
  ['- - a\n  2. ', true],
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
