import { describe, expect, it } from 'vitest'
import { streamMDXWithProps } from '../src/streaming.js'

describe('streamMDXWithProps()', () => {
  it('finishes when several source chunks fit in one output chunk', async () => {
    const mdx = Array.from({ length: 20 }, (_, i) => `Line ${i}`).join('\n')

    const stream = await streamMDXWithProps(mdx, {}, { chunkSize: 64 })
    const chunks: Uint8Array[] = []
    for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) chunks.push(chunk)

    expect(chunks.length).toBeGreaterThan(1)
    expect(new TextDecoder().decode(Buffer.concat(chunks)).trim()).toBe(mdx)
  }, 20_000)
})
