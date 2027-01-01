import { describe, expect, it } from 'vitest'
import { putAll, putEntries } from '../src/scope.js'

/** Storage that takes at most 100 characters for a value, and says it as an object without SQLite */
function storage() {
  let stored: Record<string, unknown> = {}
  const calls: number[] = []
  return {
    calls,
    stored: () => stored,
    async transaction<T>(
      run: (tx: { put(e: Record<string, unknown>): Promise<void> }) => Promise<T>
    ) {
      const written = { ...stored }
      const result = await run({
        async put(entries) {
          calls.push(Object.keys(entries).length)
          for (const [key, value] of Object.entries(entries)) {
            const { length } = JSON.stringify(value)
            if (length > 100) {
              throw Error(
                `Values cannot be larger than 100 bytes. A value of size ${length} was provided.`
              )
            }
            written[key] = value
          }
        },
      })
      stored = written
      return result
    },
  }
}

describe('putAll', () => {
  it('names the entry that is too large, and stores none of them', async () => {
    const target = storage()
    const entries = Array.from({ length: 300 }, (_, i): [string, unknown] => [`entry:${i}`, i])
    entries[200] = ['entry:200', 'x'.repeat(200)]
    await expect(putAll(target as never, entries)).rejects.toThrow(
      'The stored entry "entry:200" would be too large, so nothing was changed'
    )
    expect(target.stored()).toEqual({})
    entries[200] = ['entry:200', 1]
    target.calls.length = 0
    await putAll(target as never, entries)
    expect(target.calls).toEqual([128, 128, 44])
    expect(Object.keys(target.stored())).toHaveLength(300)
  })

  it('shortens a long key, and leaves every other error as it is', async () => {
    const put = async () => {
      throw Error('SQLITE_TOOBIG')
    }
    const error = await putEntries({ put }, [['k'.repeat(9999), 1]]).catch((e: Error) => e)
    expect((error as Error).message.length).toBeLessThan(300)
    const broken = Error('no room')
    await expect(putEntries({ put: () => Promise.reject(broken) }, [['a', 1]])).rejects.toBe(broken)
  })
})
