/**
 * Keeps a test suite offline. A test that calls `fetch()` for another machine fails, also when
 * it ignores the error or does not wait for the answer.
 *
 * A call that starts after its test has ended is refused too, but it fails the test that runs
 * then, or none after the last test of a file. Wait in a test for the work that it starts.
 *
 * Call it in a Vitest setup file, with the `afterEach` of that package. This file does not
 * import `vitest`, because the packages use different versions. A test may still replace
 * `fetch` with a stub.
 */
export function refuseNetwork(afterEach: (check: () => void) => unknown): void {
  const realFetch = globalThis.fetch
  const refused: string[] = []

  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (isLocal(url)) return realFetch(input, init)
    // Without the query, which may hold a credential
    const message = `This suite is offline, but a test called fetch('${
      url.split('?')[0]
    }'). Use a stub.`
    refused.push(message)
    throw new Error(message)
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
    !/^https?:$/.test(protocol) || /^(?:(?:.+\.)?localhost|127\.[\d.]+|\[::1\])$/.test(hostname)
  )
}
