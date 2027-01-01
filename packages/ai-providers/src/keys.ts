/** Blank keys and tokens: empty, or only blanks such as a line break */

const isSet = (key: string | undefined) => key !== undefined

/** The first key that is not blank. Else '' if one is set but blank, and undefined if none is set. */
export function firstKey(...keys: (string | undefined)[]): string | undefined {
  return keys.find((key) => key?.trim()) ?? (keys.some(isSet) ? '' : undefined)
}

/**
 * The first gateway token that is not blank. Else one of only blanks, which `isBlankToken` finds.
 *
 * An empty token is no token, as in the line `AI_GATEWAY_TOKEN=` of an `.env` file.
 */
export function firstToken(...tokens: (string | undefined)[]): string | undefined {
  return tokens.find((token) => token?.trim()) ?? tokens.find(Boolean)
}

/** Whether a token has only blanks. It is a mistake, and without the token the gateway would get the key of the provider. */
export const isBlankToken = (token: string | undefined) => !!token && !token.trim()

export const BLANK_TOKEN =
  'The gateway token has only blanks, so no request was sent. Set `gatewayToken` or AI_GATEWAY_TOKEN. For a gateway without a token leave it out or empty.'

/** What to set for a server that needs no key, as a blank key sends no request */
export const NO_KEY_HINT = 'If your own server needs no key, set any text, such as `none`.'
