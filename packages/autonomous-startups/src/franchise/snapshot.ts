import { sha256, ZERO } from 'digital-objects/durable-contract'
import type { State } from './state.js'

/**
 * Raise this whenever State, its nested records or the meaning of a transition changes.
 * Snapshots with another version are ignored and rebuilt from the original events.
 */
const VERSION = 1

/** Digest of an empty history. */
export const EMPTY = ZERO

/** Commit to every event through this one, in order. */
export function link(previous: string, event: string) {
  return sha256(previous + event)
}

export interface Snapshot {
  readonly revision: number
  /** Digest of the history before the event at this revision. */
  readonly before: string
  /** Digest of the history through this revision. */
  readonly digest: string
  readonly state: State
}

/**
 * Write each distinct record once. Orders share facts, steps and terms, so plain JSON would
 * repeat them for every job. A child record is stored as [index] of an earlier node. Equal
 * states produce equal text, whether or not their records are shared in memory.
 */
export function pack(state: State) {
  const nodes = new Map<string, number>()
  const seen = new Map<object, [number]>()
  function visit(value: unknown): unknown {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value !== 'object') throw Error('Expected JSON state')
    const known = seen.get(value)
    if (known) return known
    const list = Array.isArray(value)
    if (!list && Object.getPrototypeOf(value) !== Object.prototype)
      throw Error('Expected JSON state')
    const node = JSON.stringify(
      list
        ? value.map(visit)
        : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, visit(item)]))
    )
    const index = nodes.get(node) ?? nodes.size
    nodes.set(node, index)
    const pointer: [number] = [index]
    seen.set(value, pointer)
    return pointer
  }
  visit(state)
  return '[' + [...nodes.keys()].join(',') + ']'
}

function unpack(nodes: readonly unknown[]) {
  const values: unknown[] = []
  function child(item: unknown) {
    if (!Array.isArray(item)) return item
    const index = item[0]
    if (!Number.isSafeInteger(index) || index < 0 || index >= values.length)
      throw Error('Invalid snapshot pointer')
    return values[index]
  }
  for (const node of nodes) {
    values.push(
      Object.freeze(
        Array.isArray(node)
          ? node.map(child)
          : Object.fromEntries(Object.entries(node as object).map(([k, v]) => [k, child(v)]))
      )
    )
  }
  return values.at(-1) as State
}

export function sealSnapshot(stream: string, { revision, before, digest, state }: Snapshot) {
  const head = JSON.stringify({ version: VERSION, stream, revision, before, digest })
  const body = head.slice(0, -1) + ',"nodes":' + pack(state) + '}'
  return sha256(body) + body
}

/** Undefined for damaged text, another stream or another format. The caller checks history. */
export function readSnapshot(stream: string, text: string): Snapshot | undefined {
  const body = text.slice(64)
  if (text.slice(0, 64) !== sha256(body)) return undefined
  try {
    const { version, stream: source, revision, before, digest, nodes } = JSON.parse(body)
    if (version !== VERSION || source !== stream) return undefined
    if (!Number.isSafeInteger(revision) || revision < 1 || !Array.isArray(nodes) || !nodes.length)
      return undefined
    return { revision, before, digest, state: unpack(nodes) }
  } catch {
    return undefined
  }
}
