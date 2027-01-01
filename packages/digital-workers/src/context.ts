import type { WorkerRef } from './types.js'

export type WorkerOperation = (...args: never[]) => unknown
export type WorkerMethods = Record<string, WorkerOperation>

// A plain function retains its complete type, including generics and overloads.
// A decorated function supplies calls only. Extract both signatures of hybrid
// tag / ordinary functions without promising their unbound properties.
type Calls<Invoke extends WorkerOperation> = keyof Invoke extends never
  ? Invoke
  : Invoke extends {
      (...args: infer A): infer R
      (...args: infer B): infer S
    }
  ? ((...args: A) => R) & ((...args: B) => S)
  : never

export type AssignedWorker<
  Id extends string,
  Invoke extends WorkerOperation,
  Methods extends WorkerMethods
> = Calls<Invoke> & { readonly $id: Id } & Readonly<Methods>

/**
 * Calls use the host's bound functions. The ID labels this assignment and
 * cannot authorize a call. No default worker, channel or model is selected.
 */
export function assignedWorker<
  const Id extends WorkerRef['id'],
  Invoke extends WorkerOperation,
  Methods extends WorkerMethods = Record<never, never>
>(id: Id, invoke: Invoke, methods?: Methods): AssignedWorker<Id, Invoke, Methods> {
  if (typeof id !== 'string' || !id || id.trim() !== id) throw new TypeError('Invalid worker ID')
  if (typeof invoke !== 'function') throw new TypeError('Expected a bound worker function')

  const call = Object.assign((...args: never[]) => invoke(...args), { $id: id } as const)
  if (methods !== undefined) {
    const prototype = Object.getPrototypeOf(methods)
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError('Expected a plain object of bound worker methods')
    }
    for (const key of Reflect.ownKeys(methods)) {
      const descriptor = Object.getOwnPropertyDescriptor(methods, key)
      if (
        typeof key !== 'string' ||
        !key ||
        key.trim() !== key ||
        key in call ||
        ['prototype', 'then', 'catch', 'finally', 'toJSON'].includes(key) ||
        !descriptor?.enumerable ||
        typeof descriptor.value !== 'function'
      ) {
        throw new TypeError('Invalid or reserved worker method: ' + String(key))
      }
      Object.defineProperty(call, key, { value: descriptor.value, enumerable: true })
    }
  }
  // Every method was checked and copied from a data descriptor, without calling getters.
  return Object.freeze(call) as AssignedWorker<Id, Invoke, Methods>
}

/** Expose a single explicitly assigned worker as $.worker. */
export function workerContext<
  const Id extends WorkerRef['id'],
  Invoke extends WorkerOperation,
  Methods extends WorkerMethods = Record<never, never>
>(id: Id, invoke: Invoke, methods?: Methods) {
  const worker = assignedWorker(id, invoke, methods)
  return { id: 'digital-workers', members: { worker } } as const
}
