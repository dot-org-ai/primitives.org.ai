/** Checks that keep the credentials of a provider at its own host. */

/**
 * An address on a host that is made from the config, such as the subdomain of the customer.
 * It throws if the setting leads to another host, because that one would get the key.
 *
 * @param domain - What the host must end with, such as `.zendesk.com`
 * @param setting - Name of the setting in the config
 */
export function urlAt(domain: string, url: string, setting: string): string {
  let host = ''
  try {
    host = new URL(url).hostname
  } catch {
    // Not an address, so it is refused too
  }
  if (!host.endsWith(domain))
    throw new Error(`${setting} must give a host that ends with ${domain}`)
  return url
}

/** The text without the key, also as it is in the query of an address */
export function withoutKey(text: string, key: string): string {
  const inQuery = new URLSearchParams({ key }).toString().slice('key='.length)
  return [key, encodeURIComponent(key), inQuery].reduce(
    (result, form) => result.replaceAll(form, '[key]'),
    text
  )
}
