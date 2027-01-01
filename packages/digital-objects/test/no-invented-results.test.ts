/** What nothing here can do yet is refused, and is not reported as done. */
import { inspect } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DO, type DOContext, type DOStorage } from '../src/index.js'

function memory(): DOStorage & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    get: <T>(key: string) => (data.get(key) as T) ?? null,
    put: (key, value) => void data.set(key, value),
    delete: (key) => data.delete(key),
    list: () => new Map(data),
  }
}

afterEach(() => vi.restoreAllMocks())

describe('a generative function', () => {
  it('is refused by call(), and its definition stays readable', async () => {
    const Startup = DO({ $type: 'Startup', pitch: 'Generate pitch for {name}' })
    await expect(Startup.call('pitch', { name: 'Acme' })).rejects.toThrow(
      /'pitch'.*generative.*not supported/
    )
    expect(Startup.functions['pitch']).toEqual({ mdx: 'Generate pitch for {name}' })
  })
})

describe('the context of a handler', () => {
  function context(): DOContext {
    let seen: DOContext | undefined
    const Post = DO({ $type: 'Post', onPostCreated: (_: unknown, $: DOContext) => void (seen = $) })
    Post.create('p', {})
    return seen!
  }
  const post = { $id: 'p', $type: 'Post', $version: 1, data: {} }

  it('refuses cascade(), search() and emit(), which did only log', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const $ = context()
    await expect($.cascade(post, 'author')).rejects.toThrow(/cascade\(\).*not supported/)
    await expect($.search(post, 'author')).rejects.toThrow(/search\(\).*not supported/)
    expect(() => $.emit('Post.read', {})).toThrow(/emit\(\).*not supported/)
    expect(log).not.toHaveBeenCalled()
  })
})

describe('a definition that was parsed from its text', () => {
  const source = {
    $type: 'Post',
    $version: 2,
    shout: '(text) => text.toUpperCase()',
    'migrate.2': '($) => $.create("migrated", {})',
    onPostCreated: '(post, $) => $.put(post.$id, {})',
  }

  it('refuses a function, because its text is not run', async () => {
    await expect(DO.parse(source).call('shout', 'a')).rejects.toThrow(/'shout'.*not supported/)
  })

  it('keeps the text of its functions when it is stored again', () => {
    expect(DO.parse(DO.parse(source).toString()).toJSON()).toEqual(source)
  })

  it('does not record a migration that did not run', () => {
    const storage = memory()
    expect(() => DO.parse(source).bind(storage)).toThrow(/'migrate\.2'.*not supported/)
    // Only the ID of the storage, see bind()
    expect([...storage.data.keys()]).toEqual(['$bound'])
  })

  it('stores a record and warns that its event handler did not run', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const Post = DO.parse(source)
    expect(Post.create('p', { title: 'Hello' }).data).toMatchObject({ title: 'Hello' })
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/'onPostCreated'.*not run/))
  })
})

describe('an event handler that fails after the record is stored', () => {
  const warnings = () => vi.spyOn(console, 'warn').mockImplementation(() => {})
  const define = (onPostCreated: (post: never, $: DOContext) => unknown) =>
    DO({ $type: 'Post', onPostCreated })

  it('gives a warning if it is async, and does not end the process', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const warn = warnings()
    const Post = define(async (post, $) => {
      await $.cascade(post, 'author')
    })
    expect(Post.create('p', { title: 'Hello' }).$id).toBe('p')
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1), 10_000)
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/'onPostCreated' of Post failed/),
      expect.objectContaining({ message: expect.stringContaining('$.cascade()') })
    )
    await new Promise((resolve) => setTimeout(resolve, 5))
    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
  })

  it('gives a warning without the request of an error, also for a thenable', async () => {
    const warn = warnings()
    const thrown = { message: 'refused', headers: { authorization: 'Bearer hidden' } }
    const thenable = { then: (_: unknown, reject: (error: unknown) => void) => reject(thrown) }
    for (const failing of [() => thenable, async () => Promise.reject(thrown)]) {
      warn.mockClear()
      define(failing).create('p', {})
      await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1), 10_000)
      expect(warn.mock.calls[0]![1]).toMatchObject({ message: 'refused' })
      expect(inspect(warn.mock.calls, { depth: 9 })).not.toContain('hidden')
    }
  })

  it('gives a warning if it is not async and calls $.emit(), so that nobody stores it twice', () => {
    const warn = warnings()
    const Post = define((_, $) => $.emit('Post.read', {}))
    expect(Post.create('p', { title: 'Hello' }).$id).toBe('p')
    expect(warn.mock.calls[0]![1]).toMatchObject({ message: expect.stringContaining('$.emit()') })
  })

  it('still throws an error of its own if it is not async', () => {
    const Post = define(() => {
      throw new Error('too long')
    })
    expect(() => Post.create('p', {})).toThrow('too long')
  })
})
