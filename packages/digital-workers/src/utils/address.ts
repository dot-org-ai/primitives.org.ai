/** The bare address in a From header such as `Ann Lee <ann@example.com>`, in lower case */
export function emailAddress(value: string | undefined): string | undefined {
  const text = value?.trim() ?? ''
  const address = /<([^<>]*)>$/.exec(text)?.[1] ?? text
  return /^[^\s@,;<>]+@[^\s@,;<>]+$/.test(address.trim()) ? address.trim().toLowerCase() : undefined
}

/** Whether a value is one address. A name such as `Ann @ Acme` may precede it. */
export function isOneAddress(value: string): boolean {
  const unquoted = value.replace(/"[^"]*"/g, '')
  return emailAddress(value) !== undefined && !/;|@[^@,]*,/.test(unquoted)
}

/**
 * Whether the host verified the domain of the address in From.
 *
 * SPF and DKIM can pass for a domain of the sender's choice while From shows another one,
 * so the verified domain must be exactly the one that we read from From.
 */
export function isVerifiedSender(email: { from?: string; verifiedDomain?: string }): boolean {
  const { from = '', verifiedDomain } = email
  const domain = isOneAddress(from) ? emailAddress(from)!.split('@')[1] : undefined
  // An untyped host can pass anything, such as `true`
  return (
    domain !== undefined &&
    typeof verifiedDomain === 'string' &&
    verifiedDomain.trim().toLowerCase() === domain
  )
}

export const UNVERIFIED_SENDER =
  'the sender is not verified. Set `verifiedDomain` to the domain in From when it passed DMARC.'
