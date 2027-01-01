/* eslint-disable @typescript-eslint/no-unused-vars -- only the types count */
/** Checked by map-types.test.ts. Never runs. */
import { ai, createBatchMap, is, list, write, type AIPromise, type Answers } from '../src/index.js'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
  ? true
  : false
const same = <A, B>(..._: Equal<A, B> extends true ? [] : ['not the same']) => {}

class Client {
  constructor(readonly name: string) {}
}

export async function check(names: AIPromise<string[]>, untyped: any, unknown: unknown) {
  const ideas = await names.map((idea, i) => ({
    idea,
    i,
    good: is`${idea}`,
    post: write`${idea}`,
    parts: [list`${idea}`],
    deep: { later: Promise.resolve({ text: write`${idea}` }) },
    inner: names.map((n) => ({ n, good: is`${n}` })),
    date: new Date(),
    map: new Map<string, number>(),
    call: (n: number) => n,
    maybe: i ? write`${idea}` : null,
  }))
  type Idea = (typeof ideas)[number]
  same<Idea['idea'], string>()
  same<Idea['good'], boolean>()
  same<Idea['post'], string>()
  same<Idea['parts'], string[][]>()
  same<Idea['deep'], { later: { text: string } }>()
  same<Idea['inner'], { n: string; good: boolean }[]>()
  same<Idea['date'], Date>()
  same<Idea['map'], Map<string, number>>()
  same<Idea['call'], (n: number) => number>()
  same<Idea['maybe'], string | null>()

  const posts = await names.mapImmediate((n) => write`${n}`)
  same<typeof posts, string[]>()
  const pairs = await names.mapDeferred((n) => [n, is`${n}`] as const)
  same<typeof pairs, (readonly [string, boolean])[]>()
  const direct = await createBatchMap([1], () => is`x`)
  same<typeof direct, boolean[]>()

  // What compiled before still does
  const loose = await names.map(() => untyped)
  same<typeof loose, any[]>()
  void loose[0].anything.at.all
  const strange = await names.map(() => unknown)
  same<typeof strange, unknown[]>()
  const nothing = await names.map((n) => {
    void write`${n}`
  })
  same<typeof nothing, void[]>()
  const clients: Client[] = await names.map((n) => new Client(n))
  const objects: unknown[] = await names.map((n) => ai`${n}`)
  return [clients, objects]
}

export async function generic<T>(items: T[]): Promise<Answers<T>[]> {
  return createBatchMap(items, (item) => item)
}
