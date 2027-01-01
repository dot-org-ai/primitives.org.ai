/**
 * Runs the built package in plain Node.
 *
 * Vitest gives every module a `require`, so a bare `require()` in this ESM package passes the other
 * suites and throws a ReferenceError for consumers. `turbo run test` builds the package first.
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const dist = (file: string) => new URL(`../dist/${file}`, import.meta.url).href

let scratch: string

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'ai-functions-node-esm-'))
})

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true })
})

/** Run an ES module in a new Node process and return the JSON that it prints. */
function runInNode(source: string): unknown {
  const output = execFileSync(process.execPath, ['--input-type=module', '--eval', source], {
    cwd: scratch,
    encoding: 'utf-8',
  })
  return JSON.parse(output)
}

describe('built package in plain Node', () => {
  it('compares embeddings', () => {
    const result = runInNode(`
      import { findSimilar, pairwiseSimilarity, clusterBySimilarity } from ${JSON.stringify(
        dist('embeddings.js')
      )}
      const embeddings = [[1, 0], [0, 1], [1, 0]]
      const items = ['a', 'b', 'c']
      console.log(JSON.stringify({
        similar: findSimilar([1, 0], embeddings, items, { minScore: 0.5 }).map((r) => r.item),
        pairwise: pairwiseSimilarity(embeddings),
        clusters: clusterBySimilarity(embeddings, items, { threshold: 0.9 }),
      }))
    `)

    expect(result).toEqual({
      similar: ['a', 'c'],
      pairwise: [
        [1, 0, 1],
        [0, 1, 0],
        [1, 0, 1],
      ],
      clusters: [['a', 'c'], ['b']],
    })
  })

  it('keeps the disk cache between processes', () => {
    const diskPath = join(scratch, 'nested', 'cache.json')
    const content = (text: string) => ({
      content: [{ type: 'text', text }],
      finishReason: 'stop',
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    })
    const generate = (text: string) =>
      runInNode(`
        import { cacheMiddleware } from ${JSON.stringify(dist('middleware/cache.js'))}
        const middleware = cacheMiddleware({
          store: 'disk',
          enabled: true,
          diskPath: ${JSON.stringify(diskPath)},
        })
        const result = await middleware.wrapGenerate({
          doGenerate: async () => (${JSON.stringify(content(text))}),
          params: { prompt: [] },
          model: { modelId: 'test-model' },
        })
        console.log(JSON.stringify(result))
      `)

    expect(generate('first')).toEqual(content('first'))
    expect(Object.keys(JSON.parse(readFileSync(diskPath, 'utf-8')))).toHaveLength(1)
    expect(generate('second')).toEqual(content('first'))
  })
})
