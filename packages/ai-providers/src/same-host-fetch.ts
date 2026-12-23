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

/**
 * `fetch()` that refuses a redirect to another host.
 *
 * On such a redirect `fetch()` itself removes only `authorization`. The other host would get keys in
 * headers such as `x-api-key`, `x-goog-api-key` and `cf-aig-authorization`.
 */
export const sameHostFetch: typeof fetch = async (input, init) => {
  let url = new URL(input instanceof Request ? input.url : input)
  let request: RequestInit = { ...init, redirect: 'manual' }
  let response = await fetch(input, request)

  for (let count = 0; ; count++) {
    const { status } = response
    // What a browser gives, which does not tell where to
    const isHidden = (response.type as string) === 'opaqueredirect'
    const location = [301, 302, 303, 307, 308].includes(status) && response.headers.get('location')
    if (!isHidden && !location) return response

    const next = location ? new URL(location, url) : undefined
    if (!next || !staysAtHost(url, next)) {
      throw new Error(
        `${url.host} redirects to ${
          next?.origin ?? 'an unknown address'
        }, which must not get the API key. Set the final address as the base URL or gateway URL.`
      )
    }
    if (count === MAX_REDIRECTS) throw new Error(`${url.host} redirects too many times`)

    if (status < 307) {
      // As fetch() does with a POST
      const headers = new Headers(request.headers)
      for (const name of ['content-type', 'content-length']) headers.delete(name)
      request = { ...request, method: 'GET', body: null, headers }
    }
    url = next
    response = await fetch(url.href, request)
  }
}
