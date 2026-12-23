/** What nothing here can do yet is refused, and is not reported as done. */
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
    expect(storage.data.size).toBe(0)
  })

  it('stores a record and warns that its event handler did not run', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const Post = DO.parse(source)
    expect(Post.create('p', { title: 'Hello' }).data).toMatchObject({ title: 'Hello' })
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/'onPostCreated'.*not run/))
  })
})
