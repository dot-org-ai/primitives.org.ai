import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearMDXCache,
  compileMDX,
  extractComponentSchemas,
  parseMDX,
  renderMDXWithProps,
} from '../src/mdx.js'

beforeEach(() => clearMDXCache())

const F = '```'
const components = {
  A: (props: Record<string, unknown>) => `[A ${props['children'] ?? props['x'] ?? ''}]`,
  B: () => '[B]',
}
/** The page with a title, from both functions that render */
async function render(body: string, title: unknown = 'T'): Promise<unknown> {
  const mdx = `---\nname: ${JSON.stringify(title)}\n---\n${body}`
  const rendered = await renderMDXWithProps(mdx, {}, { components })
  expect((await compileMDX(mdx, { components }))({})).toBe(rendered)
  return rendered
}

describe('code in a page', () => {
  it.each([
    '`<B/>`',
    '``<B/> ` {name}``',
    '`<B/>\n{name}`',
    '\\``<B/>`',
    `${F}\n<B/>\n{name}\n</A>\n${F}`,
    `${F}jsx {name}\n<A>\n${F}`,
    `~~~ \`x\`\n<B/>\n${F}\n~~~`,
    `${F}${F}\n<B/>\n${F}\n{name}\n${F}${F}`,
    `   ${F}\n   <B/>\n\n   {name}\n   ${F}`,
    `        ~~~\n        <B/>\n  ~~~`,
    `- ${F}\n  <B/>\n\n  {name}\n  ${F}`,
    `> ${F}\n> <B/>\n> {name}`,
    `${F}\n<B/>\n\n{name}`,
    '{"<B/> {name}"}',
    "{'<B/>'}",
    '{`<B/> ${x ? `<B/>` : "}"} {name}`}',
    '{f("a", \'<B/>\')}',
    '{/* <B/> {name} */}',
    '\\<B/> \\{name}',
  ])('stays as it is written: %j', async (code) => {
    expect(await render(code)).toBe(code)
    expect(await render(`<B/> {name}\n\n${code}`)).toBe(`[B] T\n\n${code}`)
    expect(await render(`${code}`.replace(/^/, 'x\n\n'))).toBe(`x\n\n${code}`)
    const parsed = parseMDX(`x\n\n${code.replaceAll('<B/>', '<B y="1" z={2}/>')}`)
    expect(parsed.components).toEqual([])
    expect(parsed.componentProps).toEqual({})
    expect(extractComponentSchemas(code.replaceAll('<B/>', '<B y="1" z={2}/>'))).toEqual({})
  })

  it.each([
    [`${F}\n<B/>\n${F}\n<B/> {name}`, `${F}\n<B/>\n${F}\n[B] T`],
    [`> ${F}\n> <B/>\n<B/>`, `> ${F}\n> <B/>\n[B]`],
    [`- ${F}\n  <B/>\n\n<B/>`, `- ${F}\n  <B/>\n\n[B]`],
    ['a ` b\n\n<B/> `', 'a ` b\n\n[B] `'],
    ['# a ` b\n<B/> `', '# a ` b\n[B] `'],
    ['- a ` b\n- <B/> `', '- a ` b\n- [B] `'],
    [`a\n2. ${F}\n<B/>`, `a\n2. ${F}\n[B]`],
    ['a ` b\n2. c\n*\n<A>` <B/></A>`', 'a ` b\n2. c\n*\n<A>` [B]</A>`'],
    ['``<B/>`', '``[B]`'],
    ['\\`<B/>`', '\\`[B]`'],
    ['\\\\<B/> \\\\{name}', '\\\\[B] \\\\T'],
    ['`a\\` <B/>', '`a\\` [B]'],
    [`${F} a\`b\n<B/>`, `${F} a\`b\n[B]`],
    ['{x && <B/>}', '{x && [B]}'],
    ["{x && <p>don't <B/> can't</p>}", "{x && <p>don't [B] can't</p>}"],
    ["it's <B/> isn't {name}", "it's [B] isn't T"],
    ['a { b "<B/>"', 'a { b "[B]"'],
    ['"<B/>"', '"[B]"'],
  ])('reads what is not in code: %j', async (body, expected) => {
    expect(await render(body)).toBe(expected)
  })

  it.each([
    [`- ${F}js\n\t<B/>\n\t${F}\n\n<B/>`, `- ${F}js\n\t<B/>\n\t${F}\n\n[B]`],
    [`- ${F}\n\t<B/>\n\n<B/>`, `- ${F}\n\t<B/>\n\n[B]`],
    [`-\t${F}\n\t<B/>\n\t${F}\n\n<B/>`, `-\t${F}\n\t<B/>\n\t${F}\n\n[B]`],
    [`-\t${F}\n    <B/>\n<B/>`, `-\t${F}\n    <B/>\n[B]`],
    [`1.\t${F}\n\t<B/>\n\t${F}\n2. <B/>`, `1.\t${F}\n\t<B/>\n\t${F}\n2. [B]`],
    [`- a\n\t- ${F}\n\t\t<B/>\n\t\t${F}\n\t- <B/>`, `- a\n\t- ${F}\n\t\t<B/>\n\t\t${F}\n\t- [B]`],
    [`- a\n\n\t${F}\n\t<B/>\n<B/>`, `- a\n\n\t${F}\n\t<B/>\n[B]`],
    [`> -\t${F}\n> \t<B/>\n> <B/>`, `> -\t${F}\n> \t<B/>\n> [B]`],
  ])('counts a tab in a list up to the next column: %j', async (body, expected) => {
    expect(await render(body)).toBe(expected)
  })

  it.each(['\n', '\r\n'])('sees what is below a backslash at the end of a line: %j', async (br) => {
    for (const [body, expected] of [
      [`a\\\n${F}\n<B/>\n${F}\n<B/>`, `a\\\n${F}\n<B/>\n${F}\n[B]`],
      ['a ` b\\\n- <B/> `', 'a ` b\\\n- [B] `'],
      ['a ` b\\\n# <B/> `', 'a ` b\\\n# [B] `'],
      ['a\\\n`<B/>` <B/>', 'a\\\n`<B/>` [B]'],
    ]) {
      expect(await render(body!.replaceAll('\n', br))).toBe(expected!.replaceAll('\n', br))
    }
  })

  it('puts what a renderer returns into the page as a text', async () => {
    for (const value of [null, undefined, 5]) {
      const options = { components: { A: () => value as unknown as string } }
      const mdx = '<A /> <A x="<B/>" /> <A>`<B/>`</A>'
      expect(await renderMDXWithProps(mdx, {}, options)).toBe(`${value} ${value} ${value}`)
      expect((await compileMDX(mdx, options))({})).toBe(`${value} ${value} ${value}`)
    }
  })

  it.each([false, true])('takes no text for the mark of held code, in the page: %s', async (is) => {
    const mark = ['\uE0000:0;', '\uE0000;', '\uE0001;', '\uE000'].join(' ')
    const inPage = is ? mark : ''
    const value = mark.replaceAll('\uE000', '\\uE000')
    const mdx = `---\nt: "${value}"\n---\n\`<A/>\` {t} ${inPage} <L x="{t}">\`${inPage}\`</L> <A /> <A>${inPage}{t}\`<A/>\`</A>`
    const A = ({ children }: Record<string, unknown>) => `(${children ?? ''}${mark})`
    expect(await renderMDXWithProps(mdx, {}, { components: { A } })).toBe(
      `\`<A/>\` ${mark} ${inPage} <L x="${mark}">\`${inPage}\`</L> (${mark}) (${inPage}${mark}\`<A/>\`${mark})`
    )
  })

  it('stays in the children of a component', async () => {
    expect(await render('<A>`</A>` <B/> `<B/>` {name}</A>')).toBe('[A `</A>` [B] `<B/>` T]')
    const trimmed = await renderMDXWithProps(
      '<A> `<B/>` x <B/> </A>',
      {},
      {
        components: { ...components, A: ({ children }) => `<p>${String(children).trim()}</p>` },
      }
    )
    expect(trimmed).toBe('<p>`<B/>` x [B]</p>')
  })

  it('does not end a tag in a string', async () => {
    expect(await render('<A x="a > b <B/>" /> <B/>')).toBe('[A a > b <B/>] [B]')
    expect(await render('<A x={"</A> > {name}"}>y</A>')).toBe('[A y]')
    const mdx = '<A x={"<B/> > \\"q\\""} n={1} />'
    expect(parseMDX(mdx)).toMatchObject({
      components: ['A'],
      componentProps: { A: { x: '<B/> > "q"', n: 1 } },
    })
    expect(extractComponentSchemas('<A x={"<B/> >"} y="a > b" n={1} />')).toEqual({
      A: { x: 'x', y: 'y (string)', n: 'n (number)' },
    })
    expect(await renderMDXWithProps(`${mdx} <B/>`, {})).toBe(
      '<A x={"<B/> > \\"q\\""} n={1} /> <B  />'
    )
  })

  it('reads no names of props in a string', () => {
    expect(parseMDX('<A x="hello big world" ok />').componentProps).toEqual({
      A: { x: 'hello big world', ok: true },
    })
  })

  it('does not take a tag in code for one without an end', () => {
    expect(parseMDX('`<A>` and `</B>` and `<C` and `<D x=>`').components).toEqual([])
    expect(() => parseMDX('`</A>` <A>')).toThrow('unclosed <A>')
  })

  it('keeps the place in an error', () => {
    const mdx = '`<A>`\n\n x <B'
    expect(() => parseMDX(mdx)).toThrow(expect.objectContaining({ line: 3, column: 4 }))
  })
})

describe('a value of the frontmatter in a tag', () => {
  it.each<[unknown, string]>([
    ['a > b', 'a > b'],
    ['say "hi" />', 'say &quot;hi&quot; />'],
    [{ a: '>' }, '{&quot;a&quot;:&quot;>&quot;}'],
    ['<B/>', '<B/>'],
  ])('stays in it: %j', async (value, text) => {
    expect(await render('<A x="{name}">y</A> <B/>', value)).toBe('[A y] [B]')
    expect(await render('<L x="{name}">y</L>', value)).toBe(`<L x="${text}">y</L>`)
    expect(await render('<A x={name}>y</A>', value)).toBe('[A y]')
  })

  it('escapes the quote that is around it', async () => {
    expect(await render("<L x='{name}'>y</L>", `it's "x"`)).toBe(`<L x='it&#39;s "x"'>y</L>`)
  })
})
