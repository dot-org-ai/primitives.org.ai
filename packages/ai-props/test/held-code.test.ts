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
    ['takes the \\ away', '<A>\\<B/> x</A>', (p) => childrenOf(p).replace('\\', ''), '<B/> x'],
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

/** A renderer of Markdown that also changes what stands in a component */
const toFullHTML = (text: string, show: (code: string) => string) => {
  const codes: string[] = []
  const hold = (html: string) => `⟦${codes.push(html) - 1}⟧`
  return text
    .replace(/```\w*\n([^]*?)\n```/g, (_, code: string) =>
      hold(`<pre class="shiki" style="color: #fff"><code>${show(code)}</code></pre>`)
    )
    .replace(/`([^`]+)`/g, (_, code: string) => hold(`<code>${show(code)}</code>`))
    .replace(/!\[(.*?)\]\((.*?)\)/g, '<img src="$2" alt="$1">')
    .replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2">$1</a>')
    .replace(/^## (.*)$/gm, (_, title: string) => `<h2 id="${title.toLowerCase()}">${title}</h2>`)
    .replace(
      /^\|(.*)\|$/gm,
      (_, row: string) => `<tr><td align="left">${row.split('|').join('</td><td>')}</td></tr>`
    )
    .replaceAll('---', '—')
    .replace(/⟦(\d+)⟧/g, (_, index: string) => codes[Number(index)]!)
}
const spans = (code: string) =>
  escape(code).replace(/&lt;\/?|[A-Z]\w*/g, '<span style="color: red">$&</span>')

describe.each([
  ['a link', 'see [x](/y)'],
  ['an image', '![x](/y.png)'],
  ['a heading', '\n\n## Title\n\n'],
  ['a fence', '\n\n```ts\nconst a = 1\n```\n\n'],
  ['a table', '\n\n| a | b |\n| c | d |\n\n'],
  ['a dash', 'a --- b'],
  ['a link in a component', '<C>[x](/y)</C>'],
  ['its own code', 'see [x](/y) and `<B>`'],
])('a tag beside code is rendered with %s in it', (_, content) => {
  it.each<[string, string, (code: string) => string]>([
    ['escaped code', '`<B>`', escape],
    ['escaped code with a content', '`<B>x</B>`', escape],
    ['a fence with colors', '\n\n```tsx\n<B>\n  x\n</B>\n```\n\n', spans],
  ])('and %s', async (_, code, show) => {
    const got: string[] = []
    const components = {
      A: (p: Record<string, unknown>) => toFullHTML(childrenOf(p), show),
      B: (p: Record<string, unknown>) => `[B${got.push(childrenOf(p))}]`,
      C: (p: Record<string, unknown>) => `[C ${childrenOf(p)}]`,
    }
    const rendered = await renderMDXWithProps(
      `<A>\n${code} <B>${content}</B>\n</A>`,
      {},
      { components }
    )
    expect(got).toHaveLength(1)
    expect(rendered).toBe(`\n${toFullHTML(code, show)} [B1]\n`)
    expect(got[0]!.replace(/\[C (.*)\]/, '<C>$1</C>')).toBe(toFullHTML(content, show))
  })
})

it.each<[string, string, (code: string) => string]>([
  [
    'data-code on a fence',
    '\n\n```tsx\n<B>\n  x\n</B>\n```\n\n',
    (code) => `<pre data-code="${escape(code)}">${escape(code)}</pre>`,
  ],
  [
    'data-code with colors',
    '\n\n```tsx\n<B>\n  x\n</B>\n```\n\n',
    (code) => `<pre data-code='${escape(code)}'>${spans(code)}</pre>`,
  ],
  ['a title on inline code', '`<B>`', (code) => `<b title="${escape(code)}">${escape(code)}</b>`],
  [
    'a raw > in an attribute',
    '`a > b <B>`',
    (code) => `<b title="${code.replaceAll('<', '&lt;')}">${escape(code)}</b>`,
  ],
])('a tag with a link is rendered beside code with %s', async (_, code, show) => {
  const A: Renderer = (p) => toFullHTML(childrenOf(p), show)
  expect(await render(`<A>\n${code} <B>See [docs](/d)</B>\n</A>`, A)).toBe(
    `\n${toFullHTML(code, show)} [B]\n`
  )
})

describe('code beside a tag with a changed content stays text, if the renderer', () => {
  const page = '`<B>evil</B>` x\n\n<B>[ok](/y)</B>'
  const raw = (code: string) => code
  const both = (code: string) => `${escape(code)}${code}`
  const first = (p: Record<string, unknown>) => childrenOf(p).trim().split('\n\n')[0]!
  const meta = (p: Record<string, unknown>) => `<meta content="${escape(childrenOf(p))}">`

  it.each<[string, Renderer]>([
    ['returns it raw', (p) => toFullHTML(childrenOf(p), raw)],
    ['returns it raw and escaped', (p) => toFullHTML(childrenOf(p), both)],
    ['returns it raw and escaped, without the tag', (p) => toFullHTML(first(p), both)],
    [
      'returns it raw, and escaped in an attribute',
      (p) => toFullHTML(first(p), (code) => `<b title="${escape(code)}">${code}</b>`),
    ],
    ['returns the first paragraph', (p) => toFullHTML(first(p), raw)],
    ['returns the first paragraph without marks', (p) => first(p).replaceAll('`', '')],
    ['has the children in a meta tag', (p) => meta(p) + toFullHTML(childrenOf(p), raw)],
    ['has the children in a meta tag, without the tag', (p) => meta(p) + toFullHTML(first(p), raw)],
    [
      'changes it, with a meta tag',
      (p) => meta(p) + toFullHTML(first(p), raw).replace('evil', '<i class="a">evil</i>'),
    ],
  ])('%s', async (_, A) => {
    const got: string[] = []
    const B: Renderer = (p) => `[B${got.push(childrenOf(p))}]`
    await renderMDXWithProps(`<A>\n${page}\n</A>`, {}, { components: { A, B } })
    expect(got.filter((text) => text.includes('evil'))).toEqual([])
  })
})

it('takes no escaped tag in a prop for the code of the children', async () => {
  const got: string[] = []
  const components = {
    A: (p: Record<string, unknown>) =>
      `${p['t']}${childrenOf(p).slice(0, 15).replaceAll('`', '').replace('evil', 'an evil')}`,
    B: (p: Record<string, unknown>) => `[B${got.push(childrenOf(p))}]`,
  }
  const mdx = '<A>`<B>evil</B>` and <B>ok</B></A>'
  for (const t of ['&lt;B&gt;&lt;/B&gt;', '&lt;<b>B</b>&gt;&lt;/<b>B</b>&gt;']) {
    await renderMDXWithProps(mdx, { A: { t } }, { components })
  }
  expect(got).toEqual([])
})

it('renders no more tags than the children have, if the code is there both escaped and raw', async () => {
  const both: Renderer = (p) => toHTML(childrenOf(p), (code) => `${escape(code)}|${code}`)
  expect(await render('<A>`<B a/>` <B/></A>', both)).toBe(
    '<p><code>&lt;B a/&gt;|<B a/></code> [B]</p>'
  )
  expect(await render('<A>`<B a/>`</A>', both)).toBe('<p><code>&lt;B a/&gt;|<B a/></code></p>')
})

describe('a prop is no tag, if the children have a real one with the same name', () => {
  const evil = '<B>evil</B>'
  const h1 = (p: Record<string, unknown>) => `<h1 title="${escape(`${p['t']}`)}">${p['t']}</h1>`
  const cut = (length: number) => (p: Record<string, unknown>) => `${p['t']}`.slice(0, length)
  const html: Renderer = (p) => toHTML(childrenOf(p), escape).replace(/\*(\w+)\*/g, '<i>$1</i>')
  const first: Renderer = (p) => childrenOf(p).split('\n\n')[0]!

  it.each<[string, string, string, Renderer]>([
    ['is returned alone', 'x <B>ok</B>', evil, (p) => `<h2>${p['t']}</h2>`],
    [
      'stands before children that are cut',
      'long x <B>ok</B>',
      evil,
      (p) => `${p['t']}${childrenOf(p).slice(0, 5)}`,
    ],
    ['is in a title too', 'Use `<B/>` *x* <B>ok</B>', evil, (p) => h1(p) + html(p)],
    ['has the code too', 'Use `<B/>` *x* <B>ok</B>', `\`<B/>\` ${evil}`, (p) => h1(p) + html(p)],
    ['is cut', '*x* <B>ok</B>', `${evil} and more`, (p) => cut(12)(p) + html(p)],
    ['is cut in the tag', '*x* <B>ok</B>', evil, (p) => cut(7)(p) + html(p)],
    [
      'gets a capital letter',
      '*x* <B>ok</B>',
      `a ${evil}`,
      (p) => `A${`${p['t']}`.slice(1)}${html(p)}`,
    ],
    ['stands before the first paragraph', 'x\n\n<B>ok</B>', evil, (p) => `${p['t']}${first(p)}`],
    ['has other properties', 'x <B a="b.c"/>', "<B a='b/c'/><B a='evil'/>", (p) => `${p['t']}`],
    ['starts as the real one', 'x <B>ok</B>', '<B>ok evil</B>', (p) => `${p['t']}`],
    ['ends in the real one', '*x* <B>ok</B>', '<B>evil ', (p) => `${p['t']}${html(p)}`],
    ['has another component', 'x <B><B/></B>', '<B>evil<B/></B>', (p) => `${p['t']}`],
    ['is upper case', 'x <B>ok</B>', evil, (p) => `${p['t']}`.toUpperCase()],
  ])('and it %s', async (_, children, t, A) => {
    for (const isInPage of [true, false]) {
      const got: unknown[] = []
      const given: unknown[] = []
      const components = {
        A: (p: Record<string, unknown>) => {
          given.push(p['t'])
          return A(p)
        },
        B: (p: Record<string, unknown>) => (got.push(p['children'], p['a']), '[B]'),
      }
      const page = `<A${isInPage ? ` t="${t}"` : ''}>${children}</A>`
      await renderMDXWithProps(page, isInPage ? {} : { A: { t } }, { components })
      expect(given).toEqual([t])
      expect(got.filter((text) => /evil|b\/c/i.test(`${text}`))).toEqual([])
    }
  })

  it('and the real one is still rendered', async () => {
    const A: Renderer = (p) => `<h1>${p['t']}</h1>${html(p)}`
    const page = `<A t="${evil}">Use \`<B/>\` *x* <B>*ok* \`<B/>\` it</B></A>`
    expect(await render(page, A)).toBe(
      `<h1>${evil}</h1><p>Use <code>&lt;B/&gt;</code> <i>x</i> [B]</p>`
    )
  })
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
    ['with the text of the children', '<A><B/></A>', 'a <B/> ', both, '<h1>a <B/> </h1>[B]'],
    ['trimmed', '<A><B/></A>', 'a <B/> ', (p) => `${p['t']}`.trim() + childrenOf(p), 'a <B/>[B]'],
    ['not returned', '<A><B/></A>', '<B/>', childrenOf, '[B]'],
    ['the same as the children', '<A><B/></A>', '<B/>', both, '<h1><B/></h1><B/>'],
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
    const proxy = new Proxy({}, { ownKeys: () => expect.unreachable() })
    expect(await given('<A/>', { p: proxy, t: '<B/>' }, both)).toBe('<h1><B/></h1>')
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
  ['- > f\n> - 2. ', true],
  ['> g\n- > f\n> 2. ', true],
  ['- > f\n> > 2. ', true],
  ['- a\n\n  > f\n> - 2. ', true],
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
