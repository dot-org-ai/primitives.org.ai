import { describe, expect, it } from 'vitest'
import {
  compileMDX,
  extractComponentSchemas,
  parseMDX,
  renderMDXWithProps,
  type ParsedMDX,
} from '../src/mdx.js'

const components = { A: ({ children }: Record<string, unknown>) => `[A${children ?? ''}]` }
/** The same MDX, rendered both ways */
const render = async (mdx: string, renderers: Record<string, unknown> = components) => {
  const options = { components: renderers } as never
  const whole = await renderMDXWithProps(mdx, {}, options)
  expect((await compileMDX(mdx, options))({})).toBe(whole)
  return whole
}

describe.each(['Ab', 'A.B', 'A-b', 'A1', 'A_b', 'A$', 'Aé', 'A:b'])('beside A, %s', (name) => {
  it('is another component when it closes itself', async () => {
    expect(await render(`<A/> <${name} x="1" />`)).toBe(`[A] <${name} x="1" />`)
  })

  it('is another component around text', async () => {
    const mdx = `<${name} x="1">one</${name}> <A y="2">two</A>`
    expect(await render(mdx)).toBe(`<${name} x="1">one</${name}> [Atwo]`)
    expect(await render(`<A>1<${name}>2</${name}>3</A>`)).toBe(`[A1<${name}>2</${name}>3]`)
  })

  it('has its own renderer', async () => {
    expect(await render(`<A/><${name}/>`, { ...components, [name]: () => 'other' })).toBe(
      '[A]other'
    )
  })

  it('has its own props and schema', () => {
    const mdx = `<A y="2" /> <${name} x="1" />`
    const parsed: ParsedMDX = parseMDX(mdx)
    expect(parsed.components).toEqual(['A', name])
    expect(parsed.componentProps).toEqual({ A: { y: '2' }, [name]: { x: '1' } })
    expect(extractComponentSchemas(mdx)).toEqual({
      A: { y: 'y (string)' },
      [name]: { x: 'x (string)' },
    })
  })

  it('is not closed by the tag of A', () => {
    expect(() => parseMDX(`<${name}>text</A>`)).toThrow(`unclosed <${name}>`)
    expect(() => parseMDX(`<A/><${name}`)).toThrow(`incomplete tag <${name}`)
  })
})

it('fills a frontmatter field with $ in its name, and takes its value as it is', async () => {
  const mdx = `---\n$type: Page\ntitle: "$& costs $1"\ntitles: no\n---\n{$type}: {title}`
  expect(await render(mdx)).toBe('Page: $& costs $1')
})

it('closes an element with blanks in its closing tag, as MDX does', async () => {
  const mdx = '<A>x</A > <A>y</A\n> <A>z</A> </AB >'
  expect(await render(mdx)).toBe('[Ax] [Ay] [Az] </AB >')
})
