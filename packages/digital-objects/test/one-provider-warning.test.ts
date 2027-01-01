import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** A new process, as far as this package can see */
async function start() {
  vi.resetModules()
  const { MemoryNounProvider, Noun, setProvider } = await import('../src/index.js')
  const Note = Noun('Note', { text: 'string' })
  const [first, second, third] = [1, 2, 3].map(() => new MemoryNounProvider())
  const use = () => Note.find()
  return { setProvider, use, first, second, third }
}

describe('a second store for setProvider()', () => {
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('warns once when the first store was used', async () => {
    const { setProvider, use, first, second, third } = await start()
    for (const store of [first, second, third, first]) {
      setProvider(store!)
      await use()
    }
    expect(warn).toHaveBeenCalledOnce()
    const text = String(warn.mock.calls[0]![0])
    expect(text).toContain('Noun(name, definition, { provider })')
    expect(text).toContain('the store of another')
    expect(text).toContain('Durable Object that restarted')
    expect(warn.mock.calls[0]).toHaveLength(1)
  })

  it('says nothing for the same store, one that was not used, or one that was cleared', async () => {
    const { setProvider, use, first, second, third } = await start()
    setProvider(first!)
    setProvider(second!)
    await use()
    setProvider(second!)
    await use()
    setProvider(null)
    await expect(async () => use()).rejects.toThrow('No NounProvider configured')
    setProvider(third!)
    expect(warn).not.toHaveBeenCalled()

    // It was used before it was set again
    setProvider(second!)
    await use()
    setProvider(second!)
    setProvider(third!)
    expect(warn).toHaveBeenCalledOnce()
  })
})
