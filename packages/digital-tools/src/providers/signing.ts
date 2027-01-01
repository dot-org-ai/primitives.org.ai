/**
 * Web Crypto helpers for adapters that issue signed URLs and tokens.
 *
 * Errors raised here must never contain a secret.
 */

const encoder = new TextEncoder()

/** Unpadded base64url (RFC 4648 section 5) */
export function base64url(data: string | ArrayBuffer): string {
  const bytes = typeof data === 'string' ? encoder.encode(data) : new Uint8Array(data)
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** SHA-1 digest of a string */
export function sha1(data: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest('SHA-1', encoder.encode(data))
}

/** Compact HS256 JSON Web Token (RFC 7519) */
export async function signJwt(claims: Record<string, unknown>, secret: string): Promise<string> {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const content = `${header}.${base64url(JSON.stringify(claims))}`
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  return `${content}.${base64url(await crypto.subtle.sign('HMAC', key, encoder.encode(content)))}`
}
