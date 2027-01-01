import { describe, expect, it } from 'vitest'
import { examples, listExamples, loadExample, saas, vcFirm, type ExampleType } from './index.js'
import * as snippets from './snippets/index.js'

/** The paths of all invalid dates in a value */
function invalidDates(value: unknown, path: string): string[] {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? [path] : []
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, inner]) => invalidDates(inner, `${path}.${key}`))
}

describe('examples', () => {
  it('lists every loadable example once', () => {
    const ids = listExamples().map(({ id }) => id)
    expect([...ids].sort()).toEqual(Object.keys(examples).sort())
  })

  it.each(listExamples())('$id loads and describes a complete business', async ({ id }) => {
    const example = await loadExample(id)
    const summary = example.getBusinessSummary() as Record<string, unknown>

    expect(example.default).toBeTypeOf('object')
    expect(summary['company']).toMatchObject({ name: expect.any(String) })
    for (const key of ['vision', 'goals', 'kpis', 'okrs', 'financials', 'metrics']) {
      expect(summary[key], key).toBeTruthy()
    }
    expect(invalidDates(summary, id)).toEqual([])
  })

  it('rejects an unknown example', async () => {
    await expect(loadExample('bakery' as ExampleType)).rejects.toThrow('Unknown example: bakery')
  })

  it('returns the values shown in the package documentation', () => {
    const { company, metrics } = saas.getBusinessSummary()
    expect(company.name).toBe('CloudMetrics Inc.')
    expect(metrics.mrr).toBe(780000)
    expect(vcFirm.getPortfolioSummary().unicorns).toBe(1)
  })
})

describe('snippets', () => {
  it('load against the current ai-functions exports', () => {
    for (const [name, snippet] of Object.entries(snippets)) {
      expect(snippet, name).toBeTypeOf('function')
    }
  })
})
