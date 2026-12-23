import { expect, it } from 'vitest'
import { streamMDXWithProps } from '../src/mdx.js'

it('renders a component of the stream with its own renderer', async () => {
  const stream = await streamMDXWithProps(
    '<Hero />',
    { Hero: { title: 'Hi' } },
    { components: { Hero: ({ title }) => `<h1>${title}</h1>` } }
  )
  expect((await new Response(stream).text()).trim()).toBe('<h1>Hi</h1>')
})
