/**
 * Keeps a test suite offline. A test that calls `fetch()` or opens a `WebSocket` or `EventSource` for
 * another machine fails, also when it ignores the error or does not wait for the answer. So does a
 * `fetch()` that a server of this machine redirects to another one.
 *
 * It does not see `node:http`, `node:net`, `connect()` of `cloudflare:sockets`, a thread of
 * `node:worker_threads`, other programs that a test starts, or the bindings of a Worker. A
 * binding of Workers AI calls the account of this machine even in a test, so no suite may load a
 * Wrangler file with one.
 *
 * It follows redirects by the rules of fetch(), so it sends no `Authorization` or `Cookie` on to another
 * origin. The real fetch() of workerd does: `Cookie` always, and `Authorization` with a compatibility
 * date before 2025-09-01. So a test for such a leak passes here and is wrong in production.
 *
 * It does not see where an `EventSource` goes that a server of this machine redirects.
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

  const guarded = async (
    input: Parameters<typeof fetch>[0],
    init: Parameters<typeof fetch>[1],
    redirects: number
  ): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input)
    if (!isLocal(url)) throw refuse('fetch', url)
    const redirect = init?.redirect ?? (input instanceof Request ? input.redirect : 'follow')
    if (redirect !== 'follow') return realFetch(input, init)

    // The real fetch() would follow a redirect to another machine
    const copy = input instanceof Request && input.body ? input.clone() : input // A body is sent once
    const response = await realFetch(input, { ...init, redirect: 'manual' })
    const location = response.headers.get('Location')
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) return response
    if (redirects === 20) throw new TypeError('Too many redirects')
    return guarded(...redirected(new Request(copy, init), response.status, location), redirects + 1)
  }
  globalThis.fetch = (input, init) => guarded(input, init, 0)

  // A proxy keeps the constants of the class, which the test runner in workerd reads
  const guard = <C extends new (...args: never[]) => object>(name: string, real: C): C =>
    new Proxy(real, {
      construct(target, args, newTarget) {
        const url = String(args[0])
        if (isLocal(url)) return Reflect.construct(target, args, newTarget)
        throw refuse(`new ${name}`, url)
      },
    })
  if (globalThis.WebSocket) globalThis.WebSocket = guard('WebSocket', globalThis.WebSocket)
  // Node.js has it only with a flag
  if (globalThis.EventSource) globalThis.EventSource = guard('EventSource', globalThis.EventSource)

  afterEach(() => {
    const messages = refused.splice(0)
    if (messages.length > 0) throw new Error(messages.join('\n'))
  })
}

/** The next request, by the rules of fetch(): https://fetch.spec.whatwg.org/#http-redirect-fetch */
function redirected(
  request: Request,
  status: number,
  location: string
): [url: string, init: RequestInit] {
  const url = new URL(location, request.url)
  const { method, signal, body } = request
  const headers = new Headers(request.headers)
  if (url.origin !== new URL(request.url).origin) {
    for (const name of ['Authorization', 'Cookie']) headers.delete(name)
  }
  const isGet = status === 303 ? method !== 'HEAD' : status < 303 && method === 'POST'
  if (isGet) for (const name of ['Content-Type', 'Content-Length']) headers.delete(name)
  return [
    url.href,
    {
      method: isGet ? 'GET' : method,
      headers,
      signal,
      ...(!isGet && body && { body, duplex: 'half' }),
    } as RequestInit,
  ]
}

function isLocal(url: string): boolean {
  if (!URL.canParse(url)) return true // The real fetch() reports it
  const { protocol, hostname } = new URL(url)
  return (
    !/^(?:http|ws)s?:$/.test(protocol) ||
    /^(?:(?:.+\.)?localhost|127\.[\d.]+|\[::1\])$/.test(hostname)
  )
}
