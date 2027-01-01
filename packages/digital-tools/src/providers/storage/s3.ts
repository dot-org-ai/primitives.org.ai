/**
 * AWS S3 Storage Provider
 *
 * Concrete implementation of StorageProvider using AWS S3 REST API.
 *
 * @packageDocumentation
 */

import type {
  StorageProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  StorageUploadOptions,
  StorageFileData,
  StorageListOptions,
  PaginatedResult,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { refuseOptions } from '../refuse-options.js'

/**
 * S3 provider info
 */
export const s3Info: ProviderInfo = {
  id: 'storage.s3',
  name: 'AWS S3',
  description: 'Amazon S3 cloud object storage service',
  category: 'storage',
  website: 'https://aws.amazon.com/s3/',
  docsUrl: 'https://docs.aws.amazon.com/s3/',
  requiredConfig: ['accessKeyId', 'secretAccessKey', 'bucket', 'region'],
  optionalConfig: ['endpoint', 'baseUrl', 'sessionToken'],
}

/** RFC 3986 encoding, which Signature Version 4 requires. `encodeURIComponent` leaves `!'()*`. */
function encode(text: string): string {
  return encodeURIComponent(text).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )
}

/** A URL turns `a/../b` into `b`, so a key with such a part would reach another object. */
function encodeKey(key: string): string {
  if (!key) throw new Error('S3 key must not be empty') // That is the URL of the bucket itself
  const parts = key.split('/')
  if (parts.includes('.') || parts.includes('..')) {
    throw new Error(`S3 key "${key}" must not have a "." or ".." part`)
  }
  return parts.map(encode).join('/')
}

/** S3 signs its own encoding of the path, so `+` in the path of an endpoint must be sent as `%2B` */
function encodeEndpoint(endpoint: string): string {
  const { origin, pathname } = new URL(endpoint)
  const path = pathname.replace(/\/+$/, '').split('/').map(decodeURIComponent).map(encode)
  return origin + path.join('/')
}

function encodeQuery(params: Record<string, string>): string {
  return Object.keys(params)
    .sort()
    .map((name) => `${encode(name)}=${encode(params[name]!)}`)
    .join('&')
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decodeXml(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) =>
    name
      ? XML_ENTITIES[name.toLowerCase()]!
      : String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10))
  )
}

/** The content of each element with this name, up to its first end tag */
function* elements(xml: string, name: string): Generator<string> {
  const [start, end] = [`<${name}>`, `</${name}>`]
  for (let from = xml.indexOf(start); from >= 0; from = xml.indexOf(start, from)) {
    const to = xml.indexOf(end, from)
    if (to < 0) return
    yield xml.slice(from + start.length, to)
    from = to + end.length
  }
}

/** The content of the first element with this name */
const element = (xml: string, name: string): string | undefined =>
  elements(xml, name).next().value ?? undefined

/**
 * AWS Signature V4 helper
 */
class AwsSignatureV4 {
  constructor(
    private accessKeyId: string,
    private secretAccessKey: string,
    private region: string,
    private sessionToken?: string
  ) {}

  private async sha256(data: string | Uint8Array): Promise<string> {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
    return this.toHex(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
  }

  private async hmac(key: ArrayBuffer | string, data: string): Promise<ArrayBuffer> {
    const encoder = new TextEncoder()
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      typeof key === 'string' ? encoder.encode(key) : key,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )
    return await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(data))
  }

  private toHex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }

  private now(): { amzDate: string; scope: string } {
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '')
    return { amzDate, scope: `${amzDate.slice(0, 8)}/${this.region}/s3/aws4_request` }
  }

  /** @param headers - Every header to sign, with a lowercase name */
  private async signature(
    method: string,
    url: URL,
    headers: Record<string, string>,
    payloadHash: string,
    { amzDate, scope }: { amzDate: string; scope: string }
  ): Promise<string> {
    const names = Object.keys(headers).sort()
    const canonicalRequest = [
      method,
      url.pathname,
      url.search.slice(1),
      ...names.map((name) => `${name}:${headers[name]!.trim().replace(/ +/g, ' ')}`),
      '',
      names.join(';'),
      payloadHash,
    ].join('\n')
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      await this.sha256(canonicalRequest),
    ].join('\n')

    let key: ArrayBuffer | string = `AWS4${this.secretAccessKey}`
    for (const part of scope.split('/')) key = await this.hmac(key, part)
    return this.toHex(await this.hmac(key, stringToSign))
  }

  /** The headers of a signed request */
  async sign(
    method: string,
    url: URL,
    headers: Record<string, string> = {},
    body: Uint8Array | string = ''
  ): Promise<Record<string, string>> {
    const time = this.now()
    const payloadHash = await this.sha256(body)
    const signed: Record<string, string> = {
      host: url.host,
      'x-amz-date': time.amzDate,
      'x-amz-content-sha256': payloadHash,
      ...(this.sessionToken && { 'x-amz-security-token': this.sessionToken }),
    }
    for (const [name, value] of Object.entries(headers)) signed[name.toLowerCase()] = value

    const signature = await this.signature(method, url, signed, payloadHash, time)
    return {
      ...signed,
      Authorization:
        `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${time.scope}, ` +
        `SignedHeaders=${Object.keys(signed).sort().join(';')}, Signature=${signature}`,
    }
  }

  /** A URL that needs no headers. Whoever opens it sends only `host`, so only that is signed. */
  async presign(method: string, url: URL, expiresIn: number): Promise<string> {
    const time = this.now()
    const signed = new URL(url)
    signed.search = encodeQuery({
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${this.accessKeyId}/${time.scope}`,
      'X-Amz-Date': time.amzDate,
      'X-Amz-Expires': expiresIn.toString(),
      'X-Amz-SignedHeaders': 'host',
      ...(this.sessionToken && { 'X-Amz-Security-Token': this.sessionToken }),
    })
    const signature = await this.signature(
      method,
      signed,
      { host: url.host },
      'UNSIGNED-PAYLOAD',
      time
    )
    return `${signed.href}&X-Amz-Signature=${signature}`
  }
}

/**
 * Create AWS S3 storage provider
 */
export function createS3Provider(config: ProviderConfig): StorageProvider {
  let accessKeyId: string
  let secretAccessKey: string
  let bucket: string
  let region: string
  let endpoint: string
  let signer: AwsSignatureV4

  const bucketUrl = () => new URL(`${endpoint}/`)
  const objectUrl = (key: string) => new URL(`${endpoint}/${encodeKey(key)}`)

  return {
    info: s3Info,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      accessKeyId = cfg['accessKeyId'] as string
      secretAccessKey = cfg['secretAccessKey'] as string
      bucket = cfg['bucket'] as string
      region = cfg['region'] as string

      if (!accessKeyId || !secretAccessKey || !bucket || !region) {
        throw new Error('S3 requires accessKeyId, secretAccessKey, bucket, and region')
      }
      endpoint = encodeEndpoint(
        (cfg['endpoint'] as string) || `https://${bucket}.s3.${region}.amazonaws.com`
      )

      signer = new AwsSignatureV4(
        accessKeyId,
        secretAccessKey,
        region,
        cfg['sessionToken'] as string | undefined
      )
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        const url = bucketUrl()
        const headers = await signer.sign('HEAD', url)

        const response = await fetch(url.href, {
          method: 'HEAD',
          headers,
        })

        return {
          healthy: response.ok,
          latencyMs: Date.now() - start,
          message: response.ok ? 'Connected' : `HTTP ${response.status}`,
          checkedAt: new Date(),
        }
      } catch (error) {
        return {
          healthy: false,
          latencyMs: Date.now() - start,
          message: error instanceof Error ? error.message : 'Unknown error',
          checkedAt: new Date(),
        }
      }
    },

    async dispose(): Promise<void> {
      // No cleanup needed
    },

    async upload(
      path: string,
      content: Buffer | string,
      options?: StorageUploadOptions
    ): Promise<StorageFileData> {
      try {
        const buffer = typeof content === 'string' ? Buffer.from(content) : content
        const headers: Record<string, string> = {
          'content-type': options?.contentType || 'application/octet-stream',
          'content-length': buffer.length.toString(),
        }

        if (options?.acl) {
          headers['x-amz-acl'] = options.acl
        }

        if (options?.metadata) {
          Object.entries(options.metadata).forEach(([key, value]) => {
            headers[`x-amz-meta-${key}`] = value
          })
        }

        const url = objectUrl(path)
        const signedHeaders = await signer.sign('PUT', url, headers, buffer)

        const response = await fetch(url.href, {
          method: 'PUT',
          headers: signedHeaders,
          body: buffer,
        })

        if (!response.ok) {
          const errorText = await response.text()
          throw new Error(`S3 upload failed: ${response.status} ${errorText}`)
        }

        const etag = response.headers.get('etag')?.replace(/"/g, '')

        return {
          path,
          name: path.split('/').pop() || path,
          size: buffer.length,
          ...(options?.contentType !== undefined && { contentType: options.contentType }),
          ...(etag !== undefined && { etag }),
          isFolder: false,
          url: url.href,
        }
      } catch (error) {
        throw new Error(
          `Failed to upload to S3: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async download(path: string): Promise<Buffer> {
      try {
        const url = objectUrl(path)
        const headers = await signer.sign('GET', url)

        const response = await fetch(url.href, {
          method: 'GET',
          headers,
        })

        if (!response.ok) {
          throw new Error(`S3 download failed: ${response.status}`)
        }

        const arrayBuffer = await response.arrayBuffer()
        return Buffer.from(arrayBuffer)
      } catch (error) {
        throw new Error(
          `Failed to download from S3: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async delete(path: string): Promise<boolean> {
      try {
        const url = objectUrl(path)
        const headers = await signer.sign('DELETE', url)

        const response = await fetch(url.href, {
          method: 'DELETE',
          headers,
        })

        if (response.status === 404) return false
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return true
      } catch (error) {
        throw new Error(
          `Failed to delete from S3: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async list(
      prefix: string = '',
      options?: StorageListOptions
    ): Promise<PaginatedResult<StorageFileData>> {
      refuseOptions('s3.list', options, ['offset'])
      try {
        const queryParams: Record<string, string> = {
          'list-type': '2',
        }

        if (prefix) {
          queryParams['prefix'] = prefix
        }

        if (options?.delimiter) {
          queryParams['delimiter'] = options.delimiter
        } else if (options?.recursive === false) {
          queryParams['delimiter'] = '/'
        }

        if (options?.limit) {
          queryParams['max-keys'] = options.limit.toString()
        }

        if (options?.cursor) {
          queryParams['continuation-token'] = options.cursor
        }

        const url = bucketUrl()
        url.search = encodeQuery(queryParams)
        const headers = await signer.sign('GET', url)

        const response = await fetch(url.href, {
          method: 'GET',
          headers,
        })

        if (!response.ok) {
          throw new Error(`S3 list failed: ${response.status}`)
        }

        const xmlText = await response.text()
        const items: StorageFileData[] = []

        for (const content of elements(xmlText, 'Contents')) {
          const pathValue = decodeXml(element(content, 'Key') ?? '')
          if (!pathValue) continue
          const size = element(content, 'Size')
          const etag = element(content, 'ETag')
          const lastModified = element(content, 'LastModified')
          items.push({
            path: pathValue,
            name: pathValue.split('/').pop() || pathValue,
            size: size ? parseInt(size, 10) : 0,
            ...(etag && { etag: decodeXml(etag).replace(/"/g, '') }),
            ...(lastModified && { lastModified: new Date(lastModified) }),
            isFolder: false,
            url: `${endpoint}/${pathValue.split('/').map(encode).join('/')}`,
          })
        }

        // Common prefixes are folders
        for (const content of elements(xmlText, 'CommonPrefixes')) {
          const folderPath = decodeXml(element(content, 'Prefix') ?? '')
          if (!folderPath) continue
          items.push({
            path: folderPath,
            name: folderPath.split('/').filter(Boolean).pop() || folderPath,
            size: 0,
            isFolder: true,
          })
        }

        const isTruncated = xmlText.includes('<IsTruncated>true</IsTruncated>')
        const nextToken = element(xmlText, 'NextContinuationToken')

        return {
          items,
          hasMore: isTruncated,
          ...(nextToken !== undefined && { nextCursor: decodeXml(nextToken) }),
        }
      } catch (error) {
        throw new Error(
          `Failed to list S3 objects: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async getMetadata(path: string): Promise<StorageFileData | null> {
      try {
        const url = objectUrl(path)
        const headers = await signer.sign('HEAD', url)

        const response = await fetch(url.href, {
          method: 'HEAD',
          headers,
        })

        if (!response.ok) {
          if (response.status === 404) {
            return null
          }
          throw new Error(`S3 metadata fetch failed: ${response.status}`)
        }

        const contentLength = response.headers.get('content-length')
        const contentType = response.headers.get('content-type')
        const lastModified = response.headers.get('last-modified')
        const etag = response.headers.get('etag')?.replace(/"/g, '')

        return {
          path,
          name: path.split('/').pop() || path,
          size: contentLength ? parseInt(contentLength, 10) : 0,
          ...(contentType && { contentType }),
          ...(etag && { etag }),
          ...(lastModified && { lastModified: new Date(lastModified) }),
          isFolder: false,
          url: url.href,
        }
      } catch (error) {
        throw new Error(
          `Failed to get S3 metadata: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async copy(source: string, destination: string): Promise<StorageFileData> {
      try {
        const url = objectUrl(destination)
        const headers = await signer.sign('PUT', url, {
          'x-amz-copy-source': `/${bucket}/${encodeKey(source)}`,
        })

        const response = await fetch(url.href, {
          method: 'PUT',
          headers,
        })

        // S3 can send the status 200 before it copies, and then an <Error>
        const text = await response.text()
        if (!response.ok || !/<CopyObjectResult[\s/>]/.test(text)) {
          const code = text.match(/<Code>([^<]+)<\/Code>/)?.[1]
          throw new Error(`S3 copy failed: ${code ?? response.status}`)
        }

        // Get metadata of the new file
        const metadata = await this.getMetadata(destination)
        if (!metadata) {
          throw new Error('Failed to get metadata after copy')
        }

        return metadata
      } catch (error) {
        throw new Error(
          `Failed to copy in S3: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async move(source: string, destination: string): Promise<StorageFileData> {
      try {
        // The delete below would remove the only file
        if (source === destination) {
          const unmoved = await this.getMetadata(source)
          if (!unmoved) throw new Error(`S3 has no file ${source}`)
          return unmoved
        }

        // Copy to destination
        const metadata = await this.copy!(source, destination)

        // Delete source
        await this.delete(source)

        return metadata
      } catch (error) {
        throw new Error(
          `Failed to move in S3: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async getSignedUrl(path: string, expiresIn: number = 3600): Promise<string> {
      try {
        return await signer.presign('GET', objectUrl(path), expiresIn)
      } catch (error) {
        throw new Error(
          `Failed to generate signed URL: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`
        )
      }
    },

    async createFolder(path: string): Promise<boolean> {
      try {
        // S3 doesn't have real folders, but we can create an empty object with trailing slash
        if (!path) throw new Error('S3 key must not be empty')
        const folderPath = path.endsWith('/') ? path : `${path}/`
        await this.upload(folderPath, Buffer.from(''), { contentType: 'application/x-directory' })
        return true
      } catch (error) {
        throw new Error(
          `Failed to create folder in S3: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`
        )
      }
    },
  }
}

/**
 * S3 provider definition
 */
export const s3Provider = defineProvider(s3Info, async (config) => createS3Provider(config))
