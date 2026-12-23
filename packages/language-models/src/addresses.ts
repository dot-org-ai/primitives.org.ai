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

/** Whether a text could change the address of a request in which it is a part of the path */
export const changesAddress = (text: string): boolean => CHANGES_ADDRESS.test(text)

/** Gives back the name of a model, or throws if it could change the address of a request */
export function checkModelName(model: string): string {
  // An object could give another text later
  if (typeof model !== 'string' || changesAddress(model)) {
    throw new Error(
      `${
        typeof model === 'string' ? JSON.stringify(model) : `A value of the type ${typeof model}`
      } is not the name of a model, so no request was sent. A name cannot have the parts . or .., a control character, or one of \\ ? # %.`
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

/** The host of the AI Gateway of Cloudflare, which all accounts share */
const GATEWAY_HOST = 'gateway.ai.cloudflare.com'

/** The name of a host. With a dot at its end it is the same host. */
const hostOf = (url: URL): string => url.hostname.replace(/\.$/, '')

/** Whether an address is at the AI Gateway of Cloudflare, with any scheme and port */
export function isCloudflareGateway(address: string | undefined): boolean {
  const url = parse(address)
  return url !== undefined && hostOf(url) === GATEWAY_HOST
}

/** The account and the name in the address of a gateway at Cloudflare. Undefined for any other address. */
export function cloudflareGateway(
  address: string | undefined
): { accountId: string; name: string } | undefined {
  if (!isCloudflareGateway(address)) return undefined
  const [, accountId, name] = /^\/v1\/([^/]+)\/([^/]+)/.exec(parse(address)!.pathname) ?? []
  return accountId && name ? { accountId, name } : undefined
}

/**
 * Whether an address may get the token of a gateway: it has the same scheme, host and port, and at
 * Cloudflare the same account. The gateways of one account have the same owner, so their names may
 * differ.
 */
export function isOfSameGateway(address: string, gatewayUrl: string): boolean {
  const [a, b] = [parse(address), parse(gatewayUrl)]
  if (!a || !b) return false
  if (a.protocol !== b.protocol || a.port !== b.port || hostOf(a) !== hostOf(b)) return false
  if (!isCloudflareGateway(address)) return true
  const accountId = cloudflareGateway(address)?.accountId
  return accountId !== undefined && accountId === cloudflareGateway(gatewayUrl)?.accountId
}
