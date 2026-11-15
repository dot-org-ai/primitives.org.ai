/**
 * The offline suite must never reach the network or hold a real key.
 *
 * - Every environment variable that looks like a credential is removed before
 *   any test module loads, so a key in the shell (or a .env some tool loaded)
 *   cannot reach a provider. Tests that need one set a fake value themselves.
 * - `fetch` is replaced with one that throws and records the attempt, so any
 *   code path that tries to call out fails its test loudly. Tests that need
 *   HTTP stub `fetch` themselves (vi.stubGlobal / vi.spyOn / an injected fetch).
 *
 * Online tests live in a separate config (vitest.online.config.ts), run by
 * `pnpm test:online`, which needs an explicit opt-in.
 */

const CREDENTIAL = /(_API_KEY|_APIKEY|_TOKEN|_SECRET|_PASSWORD)$|^AI_GATEWAY_|^CLOUDFLARE_ACCOUNT_ID$/

for (const name of Object.keys(process.env)) {
  if (CREDENTIAL.test(name)) delete process.env[name]
}

export class OfflineNetworkError extends Error {
  constructor(readonly url: string) {
    super(`offline test suite: network call blocked (${url})`)
    this.name = 'OfflineNetworkError'
  }
}

/** Every URL a test tried to fetch, in order. */
export const blockedFetches: string[] = []

const guard = async (input: unknown): Promise<Response> => {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.href
      : (input as { url?: string })?.url ?? String(input)
  blockedFetches.push(url)
  throw new OfflineNetworkError(url)
}
;(guard as unknown as { offlineGuard: boolean }).offlineGuard = true

globalThis.fetch = guard as typeof fetch
