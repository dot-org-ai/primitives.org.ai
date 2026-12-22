/**
 * Proxy mechanics behind `$`. No transport is imported here: a remote client is
 * injected, and its own proxy accumulates paths and pipelines promises.
 */

// Reading these must never look like a remote path. A `then` would make `await $`
// hang or call out, and `toJSON` would do the same for JSON.stringify.
const NEVER_PATHS = new Set(['then', 'catch', 'finally', 'toJSON'])

export function isPathSegment(key: PropertyKey): key is string {
  return typeof key === 'string' && key !== '' && !NEVER_PATHS.has(key)
}

/** Read a member of an injected client, keeping the client as `this` when it is called. */
export function readRemote(remote: object, key: string): unknown {
  const value: unknown = Reflect.get(remote, key)
  if (typeof value !== 'function') return value
  // A Proxy rather than bind(), because on an RPC stub `bind` is itself a remote path.
  return new Proxy(value, {
    apply: (method, _self, args) => Reflect.apply(method, remote, args),
  })
}

/** Resolve `a.b.c` on a remote and call it. Used for names computed at runtime. */
export function callRemote(remote: object, name: string, data: unknown): Promise<unknown> {
  try {
    const path = name.split('.')
    let owner: unknown = remote
    let member: unknown = remote
    for (const key of path) {
      // Names may come from input, so inherited members like `constructor` are unreachable.
      if (!isPathSegment(key) || key in Object.prototype) {
        throw new TypeError(`Invalid action name: ${name}`)
      }
      owner = member
      member = isObject(owner) ? Reflect.get(owner, key) : undefined
    }
    if (typeof member !== 'function') throw new TypeError(`No remote action named ${name}`)
    const result: unknown = Reflect.apply(member, owner, [data])
    // Return a remote promise itself, so callers can still pipeline on it.
    return isObject(result) && typeof Reflect.get(result, 'then') === 'function'
      ? (result as Promise<unknown>)
      : Promise.resolve(result)
  } catch (error) {
    return Promise.reject(error)
  }
}

/** Accumulate property reads into a path and dispatch it when called. */
export function createPath(
  path: readonly string[],
  call: (path: readonly string[], args: unknown[]) => unknown
): unknown {
  return new Proxy(() => {}, {
    get: (_target, key) => (isPathSegment(key) ? createPath([...path, key], call) : undefined),
    apply: (_target, _self, args) => call(path, args),
  })
}

type AnyFunction = (...args: unknown[]) => unknown

/**
 * Wrap `$.on` or `$.every` so every handler passed through it is bound first,
 * however deep the chain: `on.Order.placed(h)`, `every.minutes(5)(h)`.
 */
export function bindRegistrar(
  node: object,
  bind: (handler: AnyFunction) => AnyFunction,
  owner?: object
): object {
  return new Proxy(typeof node === 'function' ? () => {} : {}, {
    get(_target, key) {
      const next: unknown = Reflect.get(node, key)
      return typeof key === 'string' && isObject(next) ? bindRegistrar(next, bind, node) : next
    },
    apply(_target, _self, args: unknown[]) {
      const bound = args.map((arg) => (typeof arg === 'function' ? bind(arg as AnyFunction) : arg))
      const result: unknown = Reflect.apply(node as AnyFunction, owner, bound)
      return typeof result === 'function' ? bindRegistrar(result, bind) : result
    },
  })
}

/** Replace the context argument at `position`, keeping the author's source for registries. */
export function bindHandler(
  handler: AnyFunction,
  position: number,
  contextFor: (delivered: unknown) => unknown
): AnyFunction {
  const bound = (...args: unknown[]) => {
    args[position] = contextFor(args[position])
    return handler(...args)
  }
  // Workflow registries store handler.toString() for remote execution.
  return Object.defineProperty(bound, 'toString', {
    value: () => Function.prototype.toString.call(handler),
  })
}

export function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}
