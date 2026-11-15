/**
 * Reference client to a managed verifier instance.
 *
 * The primitive is the definition; the managed instance (api.qa) is where the
 * held-out signing key and politeness/cooldown machinery actually live. This
 * client just reads verdicts a managed instance publishes — it does no judging
 * of its own, so a consumer can never confuse "I graded you" with "the held-out
 * third party graded you."
 */

import type { ClientConfig, Fetcher, PinnedSpec, Verdict, VerifierClient } from './types.js'

const DEFAULT_BASE_URL = 'https://api.qa'

/** A `Fetcher` backed by the global `fetch`, used when none is injected. */
const globalFetcher: Fetcher = async (req) => {
  const headers: Record<string, string> = { ...(req.headers ?? {}) }
  if (req.accept) headers['Accept'] = req.accept
  try {
    const init: RequestInit = { method: req.method ?? 'GET', headers }
    if (req.body !== undefined) init.body = req.body
    const res = await fetch(req.url, init)
    const body = await res.text()
    return {
      status: res.status,
      contentType: res.headers.get('content-type'),
      headers: Object.fromEntries(res.headers.entries()),
      body,
    }
  } catch (err) {
    return {
      status: null,
      contentType: null,
      headers: {},
      body: null,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * Create a client bound to a managed verifier instance.
 *
 * @example
 * ```ts
 * const qa = Client() // defaults to https://api.qa
 * const verdict = await qa.verify('stripe.com')
 * if (verdict.attested && verdict.grade >= 'B') { ... }
 * ```
 */
export function Client(config: ClientConfig = {}): VerifierClient {
  const baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
  const fetcher = config.fetcher ?? globalFetcher
  const authHeaders: Record<string, string> = config.token
    ? { Authorization: `Bearer ${config.token}` }
    : {}

  async function readVerdict(url: string, body?: unknown): Promise<Verdict> {
    const req = {
      url,
      method: body === undefined ? 'GET' : 'POST',
      accept: 'application/json',
      headers: {
        ...authHeaders,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }
    const res = await fetcher(req)
    if (res.status === null) {
      throw new Error(`autonomous-qa client: transport error for ${url}: ${res.error ?? 'unknown'}`)
    }
    if (res.status >= 400) {
      throw new Error(`autonomous-qa client: ${res.status} for ${url}`)
    }
    if (res.body === null) throw new Error(`autonomous-qa client: empty body for ${url}`)
    return JSON.parse(res.body) as Verdict
  }

  return {
    verify(subject: string) {
      return readVerdict(`${baseUrl}/${encodeURIComponent(stripScheme(subject))}`)
    },
    self() {
      return readVerdict(`${baseUrl}/self`)
    },
    verifyPinned(subject: string, spec: PinnedSpec) {
      return readVerdict(`${baseUrl}/verify`, { subject: stripScheme(subject), spec })
    },
  }
}

function stripScheme(subject: string): string {
  return subject.replace(/^https?:\/\//, '').replace(/\/+$/, '')
}
