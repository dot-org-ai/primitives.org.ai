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
  export const SELF: { fetch(input: string | Request, init?: RequestInit): Promise<Response> }
}
