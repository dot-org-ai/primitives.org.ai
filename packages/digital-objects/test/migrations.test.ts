/** A migration counts as done only after it finished. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DO, type DOContext, type DODefinition, type DOStorage } from '../src/index.js'

type Memory = DOStorage & { data: Map<string, unknown> }

/** Storage of an object. With the data of another, it is that object after a restart. */
function memory(data = new Map<string, unknown>([['$version', 1]])): Memory {
  return {
    data,
    get: <T>(key: string) => (data.get(key) as T) ?? null,
    put: (key, value) => void data.set(key, value),
    delete: (key) => data.delete(key),
    list: () => new Map(data),
  }
}

/** A promise that the test settles */
function gate() {
  let open = () => {}
  let fail = (_: Error) => {}
  const promise = new Promise<void>((resolve, reject) => {
    open = resolve
    fail = reject
  })
  return { promise, open, fail }
}

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 5))
const define = (migrations: Partial<DODefinition>, $version = 3) =>
  DO({ $type: 'Post', $version, ...migrations })

beforeEach(() => void vi.spyOn(console, 'log').mockImplementation(() => {}))
afterEach(() => vi.restoreAllMocks())

describe('async migrations', () => {
  it('run one after the other, and each counts only after it finished', async () => {
    const storage = memory()
    const seen: unknown[] = []
    const Post = define({
      'migrate.2': async () => {
        await later()
        seen.push(['2 done', storage.data.get('$version')])
      },
      'migrate.3': async () => {
        seen.push(['3 starts', storage.data.get('$version')])
        await later()
      },
    })
    Post.bind(storage)
    expect(storage.data.get('$version')).toBe(1)
    await Post.ready()
    expect(seen).toEqual([
      ['2 done', 1],
      ['3 starts', 2],
    ])
    expect(storage.data.get('$version')).toBe(3)
    expect(storage.data.get('$')).toMatchObject({ $type: 'Post' })
  })

  it('stop at the first that fails, and the next start goes on from there', async () => {
    const storage = memory()
    const ran: number[] = []
    let broken = true
    const Post = define({
      'migrate.2': async () => void ran.push(2),
      'migrate.3': async () => {
        ran.push(3)
        await later()
        if (broken) throw new Error('disk full')
      },
      'migrate.4': async () => void ran.push(4),
      $version: 4,
    })
    Post.bind(storage)
    await expect(Post.ready()).rejects.toThrow('disk full')
    expect(ran).toEqual([2, 3])
    expect(storage.data.get('$version')).toBe(2)
    expect(storage.data.has('$')).toBe(false)

    broken = false
    Post.bind(storage)
    await Post.ready()
    expect(ran).toEqual([2, 3, 3, 4])
    expect(storage.data.get('$version')).toBe(4)
  })

  it('run once when an object is started twice at once', async () => {
    const storage = memory()
    const ran: number[] = []
    const migrations = {
      'migrate.2': async () => {
        ran.push(2)
        await later()
      },
      'migrate.3': () => void ran.push(3),
    }
    const [first, second] = [define(migrations), define(migrations)]
    first.bind(storage)
    second.bind(storage)
    await Promise.all([first.ready(), second.ready()])
    expect(ran).toEqual([2, 3])
    expect(storage.data.get('$version')).toBe(3)
  })

  it('fail a second start that waits for the one that fails', async () => {
    const storage = memory()
    const run = vi.fn(async () => {
      await later()
      throw new Error('disk full')
    })
    const [first, second] = [define({ 'migrate.2': run }), define({ 'migrate.2': run })]
    first.bind(storage)
    second.bind(storage)
    await Promise.all([
      expect(first.ready()).rejects.toThrow('disk full'),
      expect(second.ready()).rejects.toThrow('disk full'),
    ])
    expect(run).toHaveBeenCalledTimes(1)
    expect(storage.data.get('$version')).toBe(1)
  })

  it('go on after a crash with the one that did not finish', async () => {
    const storage = memory()
    const ran: string[] = []
    const start = (from: Memory, name: string, third: Promise<void>) => {
      const Post = define({
        'migrate.2': async () => void ran.push(`${name} 2`),
        'migrate.3': async () => {
          ran.push(`${name} 3`)
          await third
        },
      })
      Post.bind(from)
      return Post
    }
    start(storage, 'crashed', gate().promise)
    await later()
    expect(storage.data.get('$version')).toBe(2)

    const restarted = memory(new Map(storage.data))
    await start(restarted, 'restarted', Promise.resolve()).ready()
    expect(ran).toEqual(['crashed 2', 'crashed 3', 'restarted 3'])
    expect(restarted.data.get('$version')).toBe(3)
  })

  it('are never recorded, and let no later one run, while one does not end', async () => {
    const storage = memory()
    const third = vi.fn()
    const migrations = { 'migrate.2': () => new Promise<void>(() => {}), 'migrate.3': third }
    const [first, second] = [define(migrations), define(migrations)]
    first.bind(storage)
    second.bind(storage)
    const settled = vi.fn()
    void first.ready().then(settled, settled)
    void second.ready().then(settled, settled)
    await later()
    expect(settled).not.toHaveBeenCalled()
    expect(third).not.toHaveBeenCalled()
    expect(storage.data.get('$version')).toBe(1)
  })

  it('stay with their own object when one definition starts several', async () => {
    const [a, b] = [memory(), memory(new Map([['$version', 3]]))]
    const wait = gate()
    const Post = define({
      'migrate.2': async ($: DOContext) => {
        await wait.promise
        $.create('new', { title: 'of A' })
        $.storage.put('note', 'of A')
      },
    })
    Post.bind(a)
    const ready = Post.ready()
    Post.bind(b)
    wait.open()
    await ready
    expect(a.data.get('new')).toMatchObject({ title: 'of A' })
    expect([...b.data.keys()].sort()).toEqual(['$', '$bound', '$version'])
  })
})

describe('migrations that are not async', () => {
  it('are done when bind() returns, and one that fails makes it throw', async () => {
    const storage = memory()
    const Post = define({
      'migrate.2': () => {},
      'migrate.3': () => {
        throw new Error('disk full')
      },
    })
    expect(() => Post.bind(storage)).toThrow('disk full')
    expect(storage.data.get('$version')).toBe(2)

    const Fixed = define({ 'migrate.3': () => {} })
    Fixed.bind(storage)
    expect(storage.data.get('$version')).toBe(3)
    await Fixed.ready()
  })
})

it('ready() has nothing to wait for without storage', async () => {
  await DO({ $type: 'Post' }).ready()
})
