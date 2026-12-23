import { checkAddress } from 'language-models/addresses'

const MAX_REDIRECTS = 5

/** Whether a redirect stays at the host that has the keys. Only the step from http to https is allowed. */
function staysAtHost(from: URL, to: URL): boolean {
  return (
    from.origin === to.origin ||
    (from.protocol === 'http:' &&
      to.protocol === 'https:' &&
      from.hostname === to.hostname &&
      !from.port &&
      !to.port)
  )
}

/** Whether fetch() goes on with a GET, as the fetch standard says */
function becomesGet(status: number, method: string): boolean {
  if (status === 303) return method !== 'GET' && method !== 'HEAD'
  return (status === 301 || status === 302) && method === 'POST'
}

/** The parts of a Request that a second request needs. Its body can be read only once. */
async function partsOf(input: Request, hasBody: boolean): Promise<RequestInit> {
  const { method, headers, signal } = input
  return {
    method,
    headers,
    signal,
    ...(!hasBody && input.body && { body: await input.arrayBuffer() }),
  }
}

/**
 * `fetch()` that refuses a redirect to another host.
 *
 * In a browser it refuses every redirect, also on the same host: a browser does not tell where to.
 *
 * On such a redirect `fetch()` itself removes only `authorization`. The other host would get keys in
 * headers such as `x-api-key`, `x-goog-api-key` and `cf-aig-authorization`.
 */
export const sameHostFetch: typeof fetch = async (input, init) => {
  const isRequest = input instanceof Request
  let url = new URL(isRequest ? input.url : input)
  let request: RequestInit = {
    ...(isRequest && (await partsOf(input, init?.body != null))),
    ...init,
    redirect: 'manual',
  }
  let response = await fetch(isRequest ? input.url : input, request)

  for (let count = 0; ; count++) {
    const { status } = response
    if ((response.type as string) === 'opaqueredirect') {
      throw new Error(
        `${url.host} redirects, and a browser does not tell where to. The other address could get the API key, so the redirect is refused. Set the final address as the base URL or gateway URL.`
      )
    }
    const location = [301, 302, 303, 307, 308].includes(status) && response.headers.get('location')
    if (!location) return response

    const next = new URL(location, url)
    if (!staysAtHost(url, next)) {
      throw new Error(
        `${url.host} redirects to ${next.origin}, which must not get the API key. Set the final address as the base URL or gateway URL.`
      )
    }
    if (count === MAX_REDIRECTS) throw new Error(`${url.host} redirects too many times`)

    if (becomesGet(status, (request.method ?? 'GET').toUpperCase())) {
      const headers = new Headers(request.headers)
      for (const name of ['type', 'length', 'encoding', 'language', 'location']) {
        headers.delete(`content-${name}`)
      }
      request = { ...request, method: 'GET', body: null, headers }
    } else if (request.body instanceof ReadableStream) {
      throw new Error(
        `${url.host} redirects to ${next.origin}${next.pathname}, but the body is a stream, which can be sent only once. Set the final address as the base URL or gateway URL.`
      )
    }
    url = next
    response = await fetch(url.href, request)
  }
}

/**
 * `fetch()` that sends nothing to an address outside of `base`, for which the keys are. A second line
 * of defence behind `checkModelName()`, because the name of a model is a part of many addresses.
 */
export function fetchUnder(base: string, send: typeof fetch = sameHostFetch): typeof fetch {
  return async (input, init) => {
    checkAddress(base, input instanceof Request ? input.url : input)
    return send(input, init)
  }
}
