/**
 * The parts of the workerd test environment that these tests use.
 *
 * `@cloudflare/workers-types` would also declare `cloudflare:workers` for the whole program, but
 * `src/worker.ts` is written for a compiler that does not know this module.
 */

interface DurableObjectStub {
  fetch(input: string | Request, init?: RequestInit): Promise<Response>
}

interface DurableObjectId {
  toString(): string
}

/** A global of the Workers runtime */
declare const scheduler: { wait(milliseconds: number): Promise<void> }

declare module 'cloudflare:test' {
  export function createExecutionContext(): ExecutionContext
  interface Namespace {
    idFromName(name: string): DurableObjectId
    get(id: DurableObjectId): DurableObjectStub
  }
  export const env: {
    DATABASE: Namespace
    /** Of digital-objects. The live suite does not bind it. */
    NS?: Namespace
  }
  export interface ObjectState {
    storage: { sql: { exec(query: string, ...params: unknown[]): { toArray(): unknown[] } } }
  }
  /** Runs a function inside the object, with the object itself and its state */
  export function runInDurableObject<T>(
    stub: DurableObjectStub,
    run: (instance: unknown, state: ObjectState) => T | Promise<T>
  ): Promise<T>
  export const SELF: { fetch(input: string | Request, init?: RequestInit): Promise<Response> }
}
