/**
 * Keeps a test suite offline. A test that calls `fetch()` or opens a `WebSocket` for another machine
 * fails, also when it ignores the error or does not wait for the answer.
 *
 * It does not see `node:http`, other programs that a test starts, or the bindings of a Worker. A
 * binding of Workers AI calls the account of this machine even in a test, so no suite may load a
 * Wrangler file with one.
 *
 * A call that starts after its test has ended is refused too, but it fails the test that runs
 * then, or none after the last test of a file. Wait in a test for the work that it starts.
 *
 * Call it in a Vitest setup file, with the `afterEach` of that package. This file does not
 * import `vitest`, because the packages use different versions. A test may still replace
 * `fetch` or `WebSocket` with a stub.
 */
export function refuseNetwork(afterEach: (check: () => void) => unknown): void {
  const realFetch = globalThis.fetch
  const refused: string[] = []

  const refuse = (call: string, url: string): Error => {
    // Without the query, which may hold a credential
    const message = `This suite is offline, but a test called ${call}('${
      url.split('?')[0]
    }'). Use a stub.`
    refused.push(message)
    return new Error(message)
  }

  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (isLocal(url)) return realFetch(input, init)
    throw refuse('fetch', url)
  }

  // A proxy keeps the constants of the class, which the test runner in workerd reads
  if (globalThis.WebSocket) {
    globalThis.WebSocket = new Proxy(globalThis.WebSocket, {
      construct(target, args, newTarget) {
        const url = String(args[0])
        if (isLocal(url)) return Reflect.construct(target, args, newTarget)
        throw refuse('new WebSocket', url)
      },
    })
  }

  afterEach(() => {
    const messages = refused.splice(0)
    if (messages.length > 0) throw new Error(messages.join('\n'))
  })
}

function isLocal(url: string): boolean {
  if (!URL.canParse(url)) return true // The real fetch() reports it
  const { protocol, hostname } = new URL(url)
  return (
    !/^(?:http|ws)s?:$/.test(protocol) ||
    /^(?:(?:.+\.)?localhost|127\.[\d.]+|\[::1\])$/.test(hostname)
  )
}
