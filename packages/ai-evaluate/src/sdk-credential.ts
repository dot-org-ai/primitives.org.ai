/**
 * The token of `sdk`, which stays on the host.
 *
 * The script runs in the same scope as the clients of the SDK, so it can read what they have and
 * call what they call. So they have no token: they send their requests through a binding of the
 * host's `OutboundGateway` (`SDK_BINDING_KEY`) whose `props` hold it. The script can use that
 * binding too. That is no more than `ai` or the RPC client can do, because the gateway judges a
 * request by its form and not by its sender:
 *
 * - it takes only the requests that the SDK makes: a POST to one of its addresses;
 * - it sends only the body of the script, no header of it;
 * - it follows a redirect only at the same host;
 * - it answers with the status, the type and the text only, and leaves the token out of them.
 *
 * A request to the same address with the global `fetch()` gets no token.
 */
import type { SDKConfig } from './types.js'
import { NOT_A_MODEL_NAME } from './shared.js'
import { ValidationError } from './validation.js'

/** What the gateway needs to send the requests of one client. Structured-cloneable. */
export interface SdkCredential {
  client: 'ai' | 'rpc'
  /** `aiGatewayUrl` or `rpcUrl` */
  address: string
  token: string
}

const DEFAULT_RPC_URL = 'https://rpc.do'
const MAX_REDIRECTS = 5
/** A shorter text can be a word of an answer */
const MIN_HIDDEN_LENGTH = 8
const MB = 1024 * 1024
/** The host holds both in its memory. A prompt of 20 MB and an answer of 10 MB must stay possible. */
const MAX_REQUEST_MB = 64
const MAX_ANSWER_MB = 32

const headersOf = ({ client, token }: SdkCredential): Headers =>
  new Headers({
    'content-type': 'application/json',
    [client === 'ai' ? 'cf-aig-authorization' : 'authorization']: `Bearer ${token}`,
  })

/** The token that the host has to send for this SDK, or `null` without one */
export function sdkCredential(sdk: SDKConfig | boolean | undefined): SdkCredential | null {
  if (typeof sdk !== 'object' || sdk === null) return null
  const remote = sdk.context === 'remote'
  const token = remote ? sdk.token : sdk.aiGatewayToken
  const address = remote ? sdk.rpcUrl || DEFAULT_RPC_URL : sdk.aiGatewayUrl
  if (!token || !address) return null
  const credential: SdkCredential = {
    client: remote ? 'rpc' : 'ai',
    address: String(address),
    token: String(token),
  }
  if (!URL.canParse(credential.address)) {
    throw new ValidationError(`sdk.${remote ? 'rpcUrl' : 'aiGatewayUrl'} must be an http(s) URL`)
  }
  try {
    headersOf(credential)
  } catch {
    // The error of the runtime can have the token in it
    throw new ValidationError(
      `sdk.${remote ? 'token' : 'aiGatewayToken'} has a character that a header cannot have`
    )
  }
  return credential
}

/** The SDK as the sandbox gets it */
export function withoutTokens(sdk: SDKConfig | boolean): SDKConfig | boolean {
  if (typeof sdk !== 'object' || sdk === null) return sdk
  const { context, rpcUrl, ns, aiGatewayUrl } = sdk
  return {
    ...(context !== undefined && { context }),
    ...(rpcUrl !== undefined && { rpcUrl }),
    ...(ns !== undefined && { ns }),
    ...(aiGatewayUrl !== undefined && { aiGatewayUrl }),
  }
}

/** Whether an encoded part of an address is the name of a model, as `converse()` of the SDK says */
function isModelName(part: string): boolean {
  let name: string
  try {
    name = decodeURIComponent(part)
  } catch {
    return false
  }
  return !NOT_A_MODEL_NAME.test(name)
}

/** Whether the SDK itself makes such a request */
function isOfSdk({ client, address }: SdkCredential, request: Request): boolean {
  if (request.method !== 'POST') return false
  const { href: url } = new URL(request.url)
  const at = (path: string) => {
    const target = new URL(address + path)
    // The runtime does not send a login in an address either
    target.username = target.password = ''
    return target.href
  }
  if (client === 'rpc') return url === at('/rpc')
  if (url === at('/google-ai-studio/v1beta/models/gemini-embedding-001:embedContent')) return true
  const models = at('/aws-bedrock/model/')
  if (!url.startsWith(models)) return false
  const model = /^([^/?#]+)\/converse$/.exec(url.slice(models.length))?.[1]
  return model !== undefined && isModelName(model)
}

/** Whether a redirect stays at the host that has the token. Only the step from http to https is allowed. */
function staysAtHost(from: URL, to: URL): boolean {
  return (
    from.origin === to.origin ||
    (from.protocol === 'http:' &&
      to.protocol === 'https:' &&
      from.hostname === to.hostname &&
      !from.port &&
      !to.port)
  )
}

/** The forms in which a server can repeat a token, the longest first */
function formsOf(token: string): string[] {
  const json = JSON.stringify(token).slice(1, -1)
  const encoded = [
    encodeURIComponent(token),
    new URLSearchParams([['', token]]).toString().slice(1),
  ]
  // In base64, the characters depend on how many bytes are before the token. Only those that hold
  // nothing but bits of the token are always the same.
  const base64 = [0, 1, 2].map((before) =>
    btoa('\0'.repeat(before) + token).slice(
      Math.ceil((before * 8) / 6),
      Math.floor(((before + token.length) * 8) / 6)
    )
  )
  const forms = [
    token,
    json,
    json.replaceAll('/', '\\/'),
    ...encoded,
    ...encoded.map((each) => each.replace(/%../g, (code) => code.toLowerCase())),
    ...base64,
    ...base64.map((each) => each.replaceAll('+', '-').replaceAll('/', '_')),
  ]
  return [...new Set(forms)].sort((a, b) => b.length - a.length)
}

/** The text without the token, for a server that repeats the request in its answer */
function hide(token: string, text: string): string {
  if (token.length < MIN_HIDDEN_LENGTH) return text
  return formsOf(token).reduce((result, form) => result.replaceAll(form, '(token)'), text)
}

/** Reads a body, but stops when it is larger than the host should hold */
async function readAtMost(
  { body }: Request | Response,
  megabytes: number,
  what: string
): Promise<Blob> {
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  const reader = (body as ReadableStream<Uint8Array<ArrayBuffer>> | null)?.getReader()
  for (;;) {
    const { done, value } = (await reader?.read()) ?? { done: true, value: undefined }
    if (done || !value) return new Blob(chunks)
    size += value.byteLength
    if (size > megabytes * MB) {
      reader?.cancel().catch(() => {})
      throw new Error(`${what} is larger than ${megabytes} MB`)
    }
    chunks.push(value)
  }
}

/**
 * Send a request of the SDK with its token. `send` is the gateway with the policy of the sandbox,
 * which is asked for each step of a redirect.
 */
export async function sendForSdk(
  credential: SdkCredential,
  request: Request,
  send: (request: Request) => Promise<Response>
): Promise<Response> {
  if (!isOfSdk(credential, request)) {
    // Not an error, which the host would log for each try
    return new Response('The SDK makes no such request, so it was not sent', { status: 403 })
  }
  const { token } = credential
  let url = new URL(request.url)
  const given = await readAtMost(request, MAX_REQUEST_MB, 'The request of the SDK')
  let body: ArrayBuffer | null = await given.arrayBuffer()
  /** The interceptor of the host can quote the request in an error, and a stack names its files */
  const withoutToken = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work
    } catch (thrown) {
      const error = new Error(
        hide(token, thrown instanceof Error ? thrown.message : String(thrown))
      )
      error.stack = `Error: ${error.message}`
      throw error
    }
  }
  for (let count = 0; ; count++) {
    const headers = headersOf(credential)
    if (!body) headers.delete('content-type')
    const response = await withoutToken(
      send(
        new Request(url.href, { method: body ? 'POST' : 'GET', headers, body, redirect: 'manual' })
      )
    )
    const { status } = response
    const location = [301, 302, 303, 307, 308].includes(status) && response.headers.get('location')
    if (!location) {
      const answer = readAtMost(response, MAX_ANSWER_MB, 'The answer to the SDK')
      const text = hide(token, await (await withoutToken(answer)).text())
      return new Response(text || null, {
        status,
        statusText: hide(token, response.statusText),
        headers: {
          'content-type': hide(token, response.headers.get('content-type') ?? 'text/plain'),
        },
      })
    }
    if (!URL.canParse(location, url.href)) {
      throw new Error(`${url.host} redirects to an address that is not valid`)
    }
    const next = new URL(location, url)
    if (!staysAtHost(url, next)) {
      // The SDK refuses it and names the host
      return new Response(null, { status, headers: { location: hide(token, `${next.origin}/`) } })
    }
    if (count === MAX_REDIRECTS) throw new Error(`${url.host} redirects too many times`)
    // As fetch() does
    if (status <= 303) body = null
    url = next
  }
}
