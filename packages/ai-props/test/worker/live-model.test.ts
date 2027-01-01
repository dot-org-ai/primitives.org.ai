/**
 * Live tests: props from a real model, inside workerd
 *
 * These judge what a hosted model answers, so they cost money and run only on request:
 * `pnpm --filter ai-props test:live`. Every other worker test uses the fixture gateway.
 */

import { env } from 'cloudflare:test'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { configureRegistry } from 'ai-providers'
import { clearCache } from '../../src/cache.js'
import { generateProps } from '../../src/generate.js'
import { createMDXPropsGenerator } from '../../src/mdx.js'

const bindings = env as unknown as Record<string, string>
const skipReason = bindings['LIVE_SKIP_REASON']
const title = 'props from a real model'

describe.skipIf(skipReason)(skipReason ? `${title} [skipped: ${skipReason}]` : title, () => {
  beforeAll(() =>
    configureRegistry({
      gatewayUrl: bindings['LIVE_AI_GATEWAY_URL'] || undefined,
      gatewayToken: bindings['LIVE_AI_GATEWAY_TOKEN'] || undefined,
      openrouterApiKey: bindings['LIVE_OPENROUTER_API_KEY'] || undefined,
    })
  )

  afterAll(() =>
    configureRegistry({
      gatewayUrl: bindings['AI_GATEWAY_URL'],
      gatewayToken: bindings['AI_GATEWAY_TOKEN'],
    })
  )

  beforeEach(() => clearCache())

  it('generates props that match a schema and context', async () => {
    const { props } = await generateProps({
      schema: {
        productName: 'Name for a tech product',
        tagline: 'Marketing tagline for the product',
      },
      context: { industry: 'technology', audience: 'developers' },
    })

    expect(props['productName']).toEqual(expect.stringMatching(/\S/))
    expect(props['tagline']).toEqual(expect.stringMatching(/\S/))
  })

  it('generates contextual props from MDX content', async () => {
    const generator = createMDXPropsGenerator({
      schemas: {
        Hero: {
          headline: 'An engaging headline about the topic',
          subheadline: 'A supporting subheadline',
        },
      },
    })

    const { Hero } = await generator.generate(
      '---\ntopic: Cloud Computing\nindustry: Technology\n---\n\n<Hero />'
    )

    expect(Hero!['headline']).toEqual(expect.stringMatching(/\S/))
    expect(Hero!['subheadline']).toEqual(expect.stringMatching(/\S/))
  })

  it('generates different props for different frontmatter contexts', async () => {
    const generator = createMDXPropsGenerator({
      schemas: { Hero: { title: 'A title matching the page topic' } },
    })

    const tech = await generator.generate('---\ntopic: Machine Learning\n---\n<Hero />')
    const art = await generator.generate('---\ntopic: Renaissance Art\n---\n<Hero />')

    expect(tech['Hero']!['title']).toEqual(expect.stringMatching(/\S/))
    expect(art['Hero']!['title']).not.toBe(tech['Hero']!['title'])
  })
})
