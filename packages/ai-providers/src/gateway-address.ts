/** The host of the AI Gateway of Cloudflare, which all accounts share */
export const CLOUDFLARE_GATEWAY = 'https://gateway.ai.cloudflare.com'

function parse(address: string | undefined): URL | undefined {
  try {
    return address ? new URL(address) : undefined
  } catch {
    return undefined
  }
}

/** The account and the name in the address of a gateway at Cloudflare, or undefined for any other address */
export function cloudflareGateway(
  address: string | undefined
): { accountId: string; name: string } | undefined {
  const url = parse(address)
  const [, accountId, name] = /^\/v1\/([^/]+)\/([^/]+)/.exec(url?.pathname ?? '') ?? []
  return url?.origin === CLOUDFLARE_GATEWAY && accountId && name ? { accountId, name } : undefined
}

/**
 * Whether an address may get the token of a gateway: it is on the same host, and at Cloudflare also
 * of the same account. The gateways of one account have the same owner, so their names may differ.
 */
export function isOfSameGateway(address: string, gatewayUrl: string): boolean {
  const origin = parse(address)?.origin
  if (!origin || origin !== parse(gatewayUrl)?.origin) return false
  if (origin !== CLOUDFLARE_GATEWAY) return true
  const accountId = cloudflareGateway(address)?.accountId
  return accountId !== undefined && accountId === cloudflareGateway(gatewayUrl)?.accountId
}
