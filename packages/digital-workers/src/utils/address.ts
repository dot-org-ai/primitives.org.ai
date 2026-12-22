/** The bare address in a From header such as `Ann Lee <ann@example.com>`, in lower case */
export function emailAddress(value: string | undefined): string | undefined {
  const text = value?.trim() ?? ''
  const address = /<([^<>]*)>$/.exec(text)?.[1] ?? text
  return /^[^\s@,;<>]+@[^\s@,;<>]+$/.test(address.trim()) ? address.trim().toLowerCase() : undefined
}

/**
 * Whether a value names one address and nobody else.
 *
 * `emailAddress()` reads the last address, so the text before it must be only a name. Mail
 * software tolerates names that the standard does not allow, such as `Lee, Ann` or
 * `Ann @ Acme`, and so do we. Everything that may hold a second address is refused.
 */
export function isOneAddress(value: string): boolean {
  const address = emailAddress(value)
  if (address === undefined) return false
  // Long headers continue on the next line after a space. Other line breaks end the header.
  const text = value.trim().replace(/\r?\n[ \t]+/g, ' ')
  if (/[\r\n\0]/.test(text)) return false
  if (!text.endsWith('>')) return true
  const name = text.slice(0, text.lastIndexOf('<')).trim()
  return name.toLowerCase() === address || isOnlyName(name)
}

/** Whether the text before an address in angle brackets holds no other address */
function isOnlyName(name: string): boolean {
  // Separate quoted strings, where a backslash escapes the next character. A pattern
  // would take quadratic time on many quotes.
  let bare = ''
  let quoted = ''
  let isQuoted = false
  for (let i = 0; i < name.length; i++) {
    const char = name[i]!
    if (isQuoted && char === '\\') quoted += name[++i] ?? ''
    else if (char === '"') isQuoted = !isQuoted
    else if (isQuoted) quoted += char
    else bare += char
  }
  if (isQuoted || /[<>;\\]/.test(bare)) return false
  // In a comment, a quote is an ordinary character
  if (bare.includes('(') && name.includes('"')) return false
  // Software disagrees on `"eve@acme.test", <ann@example.com>`. Alone, the string is a name.
  if (quoted.includes('@')) return bare.trim() === ''
  // `Ann @ Acme Inc.` is a name, but `eve @ acme.test` and `eve@acme, Ann` are not
  const at = bare.indexOf('@')
  return at < 0 || !/[,([]|\.\s*\S/.test(bare.slice(at))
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
