/**
 * AsyncLocalStorage where the runtime has it: values that follow a call through its `await`s.
 *
 * @packageDocumentation
 */

/** The part of AsyncLocalStorage used here */
interface Storage<S> {
  getStore: () => S | undefined
  run: <T>(store: S, callback: () => T) => T
}

function isNode(): boolean {
  return typeof process !== 'undefined' && Boolean(process.versions?.node)
}

function isWorkerd(): boolean {
  const { navigator } = globalThis as { navigator?: { userAgent?: string } }
  return navigator?.userAgent === 'Cloudflare-Workers'
}

/** `storage` is null in a runtime without AsyncLocalStorage, and in some also for a moment at the start */
export function asyncLocal<S>(): { storage: Storage<S> | null } {
  const local: { storage: Storage<S> | null } = { storage: null }

  // Workers report no Node version at some compatibility settings, so do not ask for one
  if (typeof process !== 'undefined') {
    try {
      // Synchronous, because calls that run before the storage is ready lose their settings after
      // the first `await`
      const hooks = process.getBuiltinModule?.('node:async_hooks')
      if (hooks?.AsyncLocalStorage) local.storage = new hooks.AsyncLocalStorage<S>()
    } catch {
      // A partial polyfill of process: load it below
    }
  }

  if (!local.storage && (isNode() || isWorkerd())) {
    // Runtimes without a working getBuiltinModule() can only load it in the background
    import('node:async_hooks')
      .then(({ AsyncLocalStorage }) => {
        local.storage = new AsyncLocalStorage<S>()
      })
      .catch(() => {
        // No AsyncLocalStorage here: keep the fallback
      })
  }
  return local
}
