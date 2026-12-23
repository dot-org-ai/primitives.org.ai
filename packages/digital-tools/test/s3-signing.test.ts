/**
 * Every S3 request and signed URL must carry the signature that AWS calculates for it.
 */

import { createHash, createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createS3Provider } from '../src/providers/storage/s3.js'

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest()

/** The encoding that AWS describes: all but the unreserved characters of RFC 3986 */
const encode = (text: string) =>
  [...Buffer.from(text)]
    .map((byte) =>
      /[A-Za-z0-9\-._~]/.test(String.fromCharCode(byte))
        ? String.fromCharCode(byte)
        : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`
    )
    .join('')

const secretAccessKey = 'test-key'
const config = { accessKeyId: 'test-id', secretAccessKey, bucket: 'my-bucket', region: 'eu-west-1' }

/** The signature that S3 calculates from what it receives, per the Signature Version 4 docs */
function s3Signature(
  request: { method: string; url: string; headers?: Record<string, string> },
  secret = secretAccessKey
) {
  const url = new URL(request.url)
  const headers = new Headers(request.headers)
  headers.set('host', url.host)
  const authorization = headers.get('authorization')
  const query = [...url.searchParams].filter(([name]) => name !== 'X-Amz-Signature')
  const param = (name: string) => url.searchParams.get(name)!
  const [credential, signedHeaders] = authorization
    ? authorization.match(/Credential=(\S+), ?SignedHeaders=([^,]+)/)!.slice(1)
    : [param('X-Amz-Credential'), param('X-Amz-SignedHeaders')]
  const date = headers.get('x-amz-date') ?? param('X-Amz-Date')
  const scope = credential!.split('/').slice(1)
  const canonicalRequest = [
    request.method,
    decodeURIComponent(url.pathname).split('/').map(encode).join('/'),
    query
      .map(([name, value]) => `${encode(name)}=${encode(value)}`)
      .sort()
      .join('&'),
    ...signedHeaders!
      .split(';')
      .map((name) => `${name}:${headers.get(name)!.trim().replace(/ +/g, ' ')}`),
    '',
    signedHeaders,
    authorization ? headers.get('x-amz-content-sha256') : 'UNSIGNED-PAYLOAD',
  ].join('\n')
  const key = scope.reduce<string | Buffer>(hmac, `AWS4${secret}`)
  return hmac(
    key,
    ['AWS4-HMAC-SHA256', date, scope.join('/'), sha256(canonicalRequest)].join('\n')
  ).toString('hex')
}

const send = vi.fn(async (_url: string, _init: RequestInit) => new Response(null))

async function s3(extra: Record<string, unknown> = {}) {
  const provider = createS3Provider({ ...config, ...extra })
  await provider.initialize({ ...config, ...extra })
  return provider
}

/** Checks the signature of the last request and returns the request */
function verifiedRequest() {
  const [url, init] = send.mock.lastCall!
  const headers = init.headers as Record<string, string>
  const signature = new Headers(headers).get('authorization')!.match(/Signature=([0-9a-f]+)/)![1]
  expect(signature).toBe(s3Signature({ method: init.method!, url, headers }))
  return { url, headers: new Headers(headers), body: init.body as Uint8Array }
}

beforeEach(() => {
  send.mockClear()
  vi.stubGlobal('fetch', send)
  vi.useFakeTimers({ now: new Date('2026-01-02T03:04:05Z') })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const keys = [
  'report.pdf',
  'folder/a b+c.txt',
  "it's (1)*!.txt",
  '100%/ü/日本.txt',
  'a?b#c&d=e@f:g,h.txt',
  'already%20encoded.txt',
]

describe('S3 signed URLs', () => {
  // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
  it('match the documented example', async () => {
    vi.setSystemTime(new Date('2013-05-24T00:00:00Z'))
    const secret = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'
    const provider = await s3({
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: secret,
      bucket: 'examplebucket',
      region: 'us-east-1',
      endpoint: 'https://examplebucket.s3.amazonaws.com',
    })
    const url = await provider.getSignedUrl!('test.txt', 86400)
    const documented = 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404'
    expect(s3Signature({ method: 'GET', url }, secret)).toBe(documented)
    expect(new URL(url).searchParams.get('X-Amz-Signature')).toBe(documented)
  })

  it.each(keys)('verify for the key %s', async (key) => {
    const url = await (await s3()).getSignedUrl!(key)
    const { host, pathname, searchParams } = new URL(url)
    expect(host).toBe('my-bucket.s3.eu-west-1.amazonaws.com')
    expect(decodeURIComponent(pathname)).toBe(`/${key}`)
    expect(searchParams.get('X-Amz-Expires')).toBe('3600')
    expect(searchParams.get('X-Amz-Signature')).toBe(s3Signature({ method: 'GET', url }))
  })

  it('carry the session token', async () => {
    const url = await (await s3({ sessionToken: 'to/ken+==' })).getSignedUrl!('report.pdf')
    const { searchParams } = new URL(url)
    expect(searchParams.get('X-Amz-Security-Token')).toBe('to/ken+==')
    expect(searchParams.get('X-Amz-Signature')).toBe(s3Signature({ method: 'GET', url }))
  })

  it('are signed for the host and path of a custom endpoint', async () => {
    const endpoint = 'https://storage.example.com:9000/my-bucket'
    const url = await (await s3({ endpoint })).getSignedUrl!('a b.txt')
    expect(url).toContain(`${endpoint}/a%20b.txt?`)
    expect(new URL(url).searchParams.get('X-Amz-Signature')).toBe(
      s3Signature({ method: 'GET', url })
    )
  })

  it('use one time throughout', async () => {
    vi.useRealTimers()
    let now = Date.parse('2026-01-02T23:59:59.999Z')
    vi.spyOn(Date, 'now').mockImplementation(() => now++)
    const RealDate = Date
    vi.stubGlobal(
      'Date',
      class extends RealDate {
        constructor(value?: number) {
          super(value ?? now++)
        }
      }
    )
    const url = await (await s3()).getSignedUrl!('report.pdf')
    const { searchParams } = new URL(url)
    const day = searchParams.get('X-Amz-Date')!.slice(0, 8)
    expect(searchParams.get('X-Amz-Credential')).toContain(`/${day}/`)
    expect(searchParams.get('X-Amz-Signature')).toBe(s3Signature({ method: 'GET', url }))
    vi.restoreAllMocks()
  })
})

describe('S3 requests', () => {
  it.each(keys)('are signed for the key %s', async (key) => {
    await (await s3()).download(key)
    expect(decodeURIComponent(new URL(verifiedRequest().url).pathname)).toBe(`/${key}`)
  })

  it('carry the hash of binary content', async () => {
    const content = Buffer.from([0xff, 0xfe, 0x00, 0x80])
    const { url } = await (await s3()).upload('a b.bin', content, { metadata: { Owner: 'a  b' } })
    expect(url).toBe('https://my-bucket.s3.eu-west-1.amazonaws.com/a%20b.bin')
    const { headers, body } = verifiedRequest()
    expect(headers.get('x-amz-content-sha256')).toBe(sha256(content))
    expect(sha256(body)).toBe(sha256(content))
  })

  it('sign and send the session token', async () => {
    await (await s3({ sessionToken: 'to/ken+==' })).download('report.pdf')
    const { headers } = verifiedRequest()
    expect(headers.get('x-amz-security-token')).toBe('to/ken+==')
    expect(headers.get('authorization')).toMatch(/SignedHeaders=[^,]*x-amz-security-token/)
  })

  it('are signed for the host and path of a custom endpoint', async () => {
    const provider = await s3({ endpoint: 'http://localhost:9000/my-bucket/' })
    await provider.download('report.pdf')
    expect(verifiedRequest().url).toBe('http://localhost:9000/my-bucket/report.pdf')
    await provider.healthCheck()
    verifiedRequest()
  })

  it('list with a prefix that has special characters', async () => {
    await (await s3()).list("it's (1)*/", { delimiter: '/' })
    expect(new URL(verifiedRequest().url).searchParams.get('prefix')).toBe("it's (1)*/")
  })

  it('encode the source of a copy', async () => {
    send.mockResolvedValueOnce(
      new Response('<CopyObjectResult><ETag>"a"</ETag></CopyObjectResult>')
    )
    await (
      await s3()
    ).copy!('ü/a b.txt', 'c d.txt')
    const [url, init] = send.mock.calls[0]!
    const headers = init.headers as Record<string, string>
    expect(headers['x-amz-copy-source']).toBe('/my-bucket/%C3%BC/a%20b.txt')
    expect(new Headers(headers).get('authorization')).toContain(
      s3Signature({ method: 'PUT', url, headers })
    )
  })

  it('list keys as they are stored', async () => {
    send.mockResolvedValueOnce(
      new Response(
        '<R><Contents><Key>a &amp; b/&lt;c&gt; &amp;lt;.txt</Key><ETag>&quot;tag&quot;</ETag></Contents>' +
          '<CommonPrefixes><Prefix>d &amp; e/</Prefix></CommonPrefixes>' +
          '<NextContinuationToken>1&#43;2</NextContinuationToken></R>'
      )
    )
    const { items, nextCursor } = await (await s3()).list()
    expect(items[0]).toMatchObject({
      path: 'a & b/<c> &lt;.txt',
      name: '<c> &lt;.txt',
      etag: 'tag',
    })
    expect(items[0]!.url).toMatch(/\/a%20%26%20b\/%3Cc%3E%20%26lt%3B\.txt$/)
    expect(items[1]).toMatchObject({ path: 'd & e/', name: 'd & e' })
    expect(nextCursor).toBe('1+2')
  })

  it('list each folder with its own name', async () => {
    send.mockResolvedValueOnce(
      new Response(
        '<R><Prefix>a/</Prefix><CommonPrefixes></CommonPrefixes>' +
          '<CommonPrefixes>\n<Prefix>a/b/</Prefix>\n</CommonPrefixes>' +
          '<CommonPrefixes><Prefix>a/c/</Prefix></CommonPrefixes>' +
          '<Contents>\n<Key>a/d</Key>\n<Size>5</Size></Contents></R>'
      )
    )
    const { items } = await (await s3()).list()
    expect(items.map(({ path, size }) => [path, size])).toEqual([
      ['a/d', 5],
      ['a/b/', 0],
      ['a/c/', 0],
    ])
  })

  it.each([
    'http://localhost:9000/a+b/my-bucket',
    'http://localhost:9000/a%2Bb/my-bucket/',
    "http://localhost:9000/it's (1)/ü%20/my-bucket",
  ])('are signed for the custom endpoint %s', async (endpoint) => {
    const provider = await s3({ endpoint })
    const path = decodeURIComponent(new URL(endpoint).pathname).replace(/\/$/, '')
    await provider.download('c+d.txt')
    const { pathname } = new URL(verifiedRequest().url)
    expect(decodeURIComponent(pathname)).toBe(`${path}/c+d.txt`)
    // S3 encodes the path that it received, so it must be encoded as S3 does
    expect(pathname).toBe(`${path}/c+d.txt`.split('/').map(encode).join('/'))
    await provider.list()
    verifiedRequest()
    const url = await provider.getSignedUrl!('c+d.txt')
    expect(new URL(url).pathname).toBe(pathname)
    expect(new URL(url).searchParams.get('X-Amz-Signature')).toBe(
      s3Signature({ method: 'GET', url })
    )
  })

  it.each<[string, (provider: Awaited<ReturnType<typeof s3>>) => Promise<unknown>]>([
    ['upload', (p) => p.upload('', 'x')],
    ['download', (p) => p.download('')],
    ['delete', (p) => p.delete('')],
    ['getMetadata', (p) => p.getMetadata('')],
    ['copy from', (p) => p.copy!('', 'b')],
    ['copy to', (p) => p.copy!('a', '')],
    ['move from', (p) => p.move!('', 'b')],
    ['move to', (p) => p.move!('a', '')],
    ['getSignedUrl', (p) => p.getSignedUrl!('')],
    ['createFolder', (p) => p.createFolder!('')],
  ])('refuse an empty key in %s, which would address the bucket', async (_, call) => {
    await expect(call(await s3())).rejects.toThrow('S3 key must not be empty')
    expect(send).not.toHaveBeenCalled()
  })

  it.each(['a/../b', './a', '..'])('refuse the key %s, which a URL cannot express', async (key) => {
    const provider = await s3()
    await expect(provider.download(key)).rejects.toThrow('must not have a "." or ".." part')
    await expect(provider.getSignedUrl!(key)).rejects.toThrow('must not have a "." or ".." part')
    expect(send).not.toHaveBeenCalled()
  })
})
