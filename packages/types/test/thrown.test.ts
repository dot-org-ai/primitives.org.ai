import { inspect } from 'node:util'
import { describe, expect, it } from 'vitest'
import { printableError, thrownMessage } from '../src/index.js'

type WithErrors = Error & { errors: unknown[] }

/** How many errors a copy has inside, itself included */
function count(error: unknown): number {
  if (typeof error !== 'object' || error === null) return 0
  const { cause, errors = [] } = error as { cause?: unknown; errors?: unknown[] }
  return 1 + count(cause) + errors.reduce<number>((sum, inner) => sum + count(inner), 0)
}

describe('thrownMessage()', () => {
  it.each<[string, unknown, string]>([
    ['an error', new Error('offline'), 'offline'],
    [
      'an object',
      { error: { message: 'refused' }, status: 403, config: 'x' },
      'refused (status 403)',
    ],
    ['nothing', undefined, 'The tool failed without a message'],
  ])('gives a text for %s', (_, thrown, text) => {
    expect(thrownMessage(thrown, 'The tool')).toBe(text)
  })
})

describe('printableError()', () => {
  it('keeps few copies of an error that contains itself many times', () => {
    const error = new AggregateError([], 'All failed') as WithErrors
    error.errors = Array.from({ length: 10 }, () => error)
    error.cause = error
    const copy = printableError(error) as WithErrors
    expect(count(copy)).toBeLessThanOrEqual(50)
    // The nearest ones come first
    expect(copy.cause).toBeInstanceOf(Error)
    expect(copy.errors).toHaveLength(10)
    expect(inspect(copy, { depth: 10 })).toMatch(/\d+ more errors? left out/)
  })

  it('says how many inner errors it leaves out', () => {
    const errors = Array.from({ length: 13 }, (_, i) => new Error(`no ${i}`))
    const copy = printableError(new AggregateError(errors, 'All failed')) as WithErrors
    expect(copy.errors).toHaveLength(11)
    expect(copy.errors[9]).toMatchObject({ message: 'no 9' })
    expect(copy.errors[10]).toBe('3 more errors left out')

    const deep = Array.from({ length: 8 }).reduce<Error>(
      (inner) => new AggregateError([inner], 'outer'),
      new Error('inner')
    )
    expect(inspect(printableError(deep), { depth: 20 })).toContain('1 more error left out')
  })

  it('survives inner errors that cannot be read', () => {
    const errors: unknown[] = [new Error('first'), undefined, new Error('last')]
    Object.defineProperty(errors, 1, {
      get() {
        throw new Error('no')
      },
    })
    const { proxy, revoke } = Proxy.revocable([], {})
    revoke()
    const copy = printableError(new AggregateError([], 'All failed')) as WithErrors
    expect(copy.errors).toEqual([])
    for (const [inner, expected] of [
      [errors, ['first', 'last', '1 more error left out']],
      [
        [proxy, new Error('last')],
        [{}, 'last'],
      ],
      [proxy, undefined],
    ] as const) {
      const { errors: copies } = printableError(
        Object.assign(new Error('x'), { errors: inner })
      ) as WithErrors
      expect(copies?.map((each) => (each instanceof Error ? each.message : each))).toEqual(expected)
    }
    expect(() => printableError(Object.assign(new Error('x'), { cause: proxy }))).not.toThrow()
  })
})
