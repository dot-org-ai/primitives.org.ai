import type { NounEntity } from './noun-types.js'

declare const contextBrand: unique symbol

/** Type-only identity. The private runtime registry verifies actual handles. */
export interface ContextHandle {
  readonly [contextBrand]: true
}

export type ContextTag<Result = unknown> = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Result

/** A provider can return this shape without depending on this package. */
export interface ContextExtension<Members extends object = object, Result = unknown> {
  readonly id: string
  readonly members: Members
  readonly tag?: ContextTag<Result>
}

export interface ContextInfo {
  readonly id: string
  readonly members: readonly string[]
  readonly tag: boolean
}

// Some providers overload the tag with a second plain-string signature.
// Inference normally sees only the final overload. Expose only the template result.
type TagResult<Tag extends ContextTag> = Tag extends ContextTag<infer Result>
  ? Result
  : Tag extends {
      (strings: TemplateStringsArray, ...values: unknown[]): infer Result
      (...args: never[]): unknown
    }
  ? Result
  : unknown

/** Only a known, required tag makes a composed context callable in TypeScript. */
export type Context<Extensions extends readonly ContextExtension[] = []> =
  Extensions extends readonly [
    infer First extends ContextExtension,
    ...infer Rest extends ContextExtension[]
  ]
    ? Readonly<First['members']> &
        (First extends { readonly tag: ContextTag }
          ? ContextTag<TagResult<First['tag']>>
          : unknown) &
        Context<Rest>
    : ContextHandle

interface State {
  readonly info: readonly ContextInfo[]
  readonly tag: ContextTag | undefined
}

const contexts = new WeakMap<object, State>()

function stateOf(context: object): State {
  const state = contexts.get(context)
  if (!state) throw new TypeError('Expected a context created by this module')
  return state
}

function requireRecord(value: unknown): asserts value is object {
  if (value !== null && typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value)
    if (prototype === null || prototype === Object.prototype) return
  }
  throw new TypeError('Expected a plain context extension or member record')
}

// Read data properties only. Inspecting a binding must never call its getter.
function ownValue(record: object, key: string): unknown {
  const property = Object.getOwnPropertyDescriptor(record, key)
  if (property && (!property.enumerable || !('value' in property))) {
    throw new TypeError(`Expected an enumerable data property: ${key}`)
  }
  return property?.value
}

// Native template chunks are frozen, dense arrays. Even an invalid escape
// still has a raw string, but its cooked value is undefined.
function isTemplate(strings: TemplateStringsArray, count: number): boolean {
  if (!Array.isArray(strings) || strings.length !== count + 1 || !Object.isFrozen(strings))
    return false
  const property = Object.getOwnPropertyDescriptor(strings, 'raw')
  const raw = property?.value
  if (
    property?.enumerable ||
    !Array.isArray(raw) ||
    raw.length !== strings.length ||
    !Object.isFrozen(raw)
  )
    return false
  for (let index = 0; index < strings.length; index++) {
    const cooked = Object.getOwnPropertyDescriptor(strings, index)
    if (!cooked || !('value' in cooked)) return false
    if (typeof cooked.value !== 'string' && cooked.value !== undefined) return false
    if (typeof Object.getOwnPropertyDescriptor(raw, index)?.value !== 'string') return false
  }
  return true
}

function compose(
  extensions: readonly ContextExtension[],
  parent?: { context: object; state: State }
): object {
  const info = [...(parent?.state.info ?? [])]
  const ids = new Set(info.map((item) => item.id))
  let tag = parent?.state.tag

  const context = (strings: TemplateStringsArray, ...values: unknown[]) => {
    if (!tag) throw new TypeError('This context has no tag')
    if (!isTemplate(strings, values.length))
      throw new TypeError('Use the context as a tagged template')
    return tag(strings, ...values)
  }
  // The parent is a frozen function with only previously validated enumerable members.
  if (parent) Object.assign(context, parent.context)
  for (const extension of extensions) {
    requireRecord(extension)
    const id = ownValue(extension, 'id')
    const members = ownValue(extension, 'members')
    const handler = ownValue(extension, 'tag')
    if (typeof id !== 'string' || !id || id.trim() !== id)
      throw new TypeError('Invalid extension id')
    if (ids.has(id)) throw new TypeError(`Duplicate extension id: ${id}`)
    ids.add(id)
    if (handler !== undefined) {
      if (typeof handler !== 'function') throw new TypeError(`Invalid tag for ${id}`)
      if (tag) throw new TypeError('Only one extension may provide a tag')
      tag = handler as ContextTag
    }

    requireRecord(members)
    const names: string[] = []
    for (const key of Reflect.ownKeys(members)) {
      if (typeof key !== 'string' || !key || key.trim() !== key)
        throw new TypeError('Invalid member name')
      if (key in context || ['prototype', 'then', 'catch', 'finally', 'toJSON'].includes(key)) {
        throw new TypeError(`Reserved or duplicate context member: ${key}`)
      }
      Object.defineProperty(context, key, { value: ownValue(members, key), enumerable: true })
      names.push(key)
    }
    info.push(Object.freeze({ id, members: Object.freeze(names), tag: handler !== undefined }))
  }

  contexts.set(context, { info: Object.freeze(info), tag })
  return Object.freeze(context)
}

/** Capture named bindings without running providers or freezing their handles. */
export function createContext<Extensions extends readonly ContextExtension[]>(
  ...extensions: Extensions
): Context<Extensions> {
  return compose(extensions) as Context<Extensions>
}

/** Extend a snapshot, leaving the original context unchanged. */
export function extendContext<
  Base extends ContextHandle,
  Extensions extends readonly ContextExtension[]
>(context: Base, ...extensions: Extensions): Base & Context<Extensions> {
  return compose(extensions, { context, state: stateOf(context) }) as Base & Context<Extensions>
}

/** Provides names only, in installation order. */
export function inspectContext(context: ContextHandle): readonly ContextInfo[] {
  return stateOf(context).info
}

/** Mount already-created Noun handles, retaining their original providers and types. */
export function digitalObjectsContext<Members extends { [K in keyof Members]: NounEntity }>(
  members: Members
) {
  return { id: 'digital-objects', members } as const
}
