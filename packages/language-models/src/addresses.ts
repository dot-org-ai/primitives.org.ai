/**
 * Checks for the addresses of requests with a key. Many providers have the name of the model in the
 * address, and a user of an app can often choose that name.
 *
 * @packageDocumentation
 */

/**
 * What no name has, but what changes an address: `.` or `..` as a part, a backslash, a query, a
 * fragment and a control character. No name has a `%` either, so no encoded form is read.
 */
const CHANGES_ADDRESS = /(^|[/:])\s*\.{1,2}\s*($|[/:])|[\\?#%]|\p{Cc}/u

/** Gives back the name of a model, or throws if it could change the address of a request */
export function checkModelName(model: string): string {
  if (CHANGES_ADDRESS.test(model)) {
    throw new Error(
      `${JSON.stringify(
        model
      )} is not the name of a model, so no request was sent. A name cannot have the parts . or .., a control character, or one of \\ ? # %.`
    )
  }
  return model
}

function parse(address: string | URL | undefined): URL | undefined {
  try {
    return address ? new URL(address) : undefined
  } catch {
    return undefined
  }
}

/** Throws if an address is not under the base address that has the key */
export function checkAddress(base: string, address: string | URL): void {
  const from = parse(base)
  const to = parse(address)
  const path = from?.pathname.replace(/\/+$/, '')
  const isUnder =
    from?.origin === to?.origin && (to?.pathname === path || to?.pathname.startsWith(`${path}/`))
  if (from && to && isUnder) return
  // Without the addresses, which can have a password
  throw new Error(
    'The address of a request is not under the base URL or gateway URL, so no request was sent.'
  )
}
