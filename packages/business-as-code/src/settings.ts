/**
 * Setting: a named value that a namespace sets, inherited from its parent and overridable.
 *
 * This module has no imports.
 *
 * @packageDocumentation
 */

/** A value set in one namespace. An instance of the Setting Noun. */
export interface Setting<T = unknown> {
  readonly namespace: string
  readonly name: string
  /** Any value counts as set, including `false`, `0`, an empty string and `null`. */
  readonly value: T
}

/** A value that a type of Thing gives to every instance. */
export interface SettingDefault<T = unknown> {
  readonly type: string
  readonly name: string
  readonly value: T
  /** The type depends on this value, so no namespace may override it. */
  readonly locked?: boolean
}

export interface SettingSources<T = unknown> {
  readonly settings: Iterable<Setting<T>>
  /** The defaults of the namespace's types, most specific type first. */
  readonly defaults?: readonly SettingDefault<T>[]
  /** The parent in the operating tree. That is who runs whom, not who owns whom or its address. */
  parentOf(namespace: string): string | undefined
}

export interface ResolvedSetting<T = unknown> {
  readonly value: T
  readonly source: 'locked' | 'own' | 'inherited' | 'default'
  /** The namespace or type that gave the value. */
  readonly from: string
}

/**
 * Find the value of a Setting for a namespace, and where it came from.
 *
 * The order is a locked default, the namespace's own value, the nearest parent's, then the most
 * specific type's default.
 *
 * @returns `undefined` when nothing sets it.
 * @throws if the parents loop, or a namespace sets the same name twice.
 */
export function resolveSetting<T = unknown>(
  name: string,
  namespace: string,
  { settings, defaults = [], parentOf }: SettingSources<T>
): ResolvedSetting<T> | undefined {
  const named = defaults.filter((d) => d.name === name)
  const locked = named.find((d) => d.locked)
  if (locked) return { value: locked.value, source: 'locked', from: locked.type }

  const set = new Map<string, T>()
  for (const s of settings) {
    if (s.name !== name) continue
    if (set.has(s.namespace)) throw Error(`Setting ${name} is set twice in ${s.namespace}`)
    set.set(s.namespace, s.value)
  }
  const seen = new Set<string>()
  for (let at: string | undefined = namespace; at !== undefined; at = parentOf(at)) {
    if (seen.has(at)) throw Error(`Namespace ${at} is its own ancestor`)
    seen.add(at)
    if (set.has(at)) {
      return { value: set.get(at) as T, source: at === namespace ? 'own' : 'inherited', from: at }
    }
  }

  const [first] = named
  return first && { value: first.value, source: 'default', from: first.type }
}
