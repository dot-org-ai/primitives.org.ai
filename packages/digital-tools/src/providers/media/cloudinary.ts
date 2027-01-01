/**
 * Cloudinary Media Provider
 *
 * Concrete implementation of MediaProvider using Cloudinary API.
 *
 * @packageDocumentation
 */

import type {
  MediaProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  UploadOptions,
  MediaAssetData,
  MediaListOptions,
  PaginatedResult,
  TransformOptions,
  UrlOptions,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { base64url, sha1 } from '../signing.js'
import { refuseOptions } from '../refuse-options.js'

const CLOUDINARY_API_VERSION = 'v1_1'

// =============================================================================
// Cloudinary API Response Types
// =============================================================================

/** Cloudinary error response */
interface CloudinaryErrorResponse {
  error?: {
    message?: string
  }
}

/** Cloudinary upload response */
interface CloudinaryUploadResponse {
  public_id: string
  url: string
  secure_url: string
  resource_type: string
  format: string
  bytes: number
  width?: number
  height?: number
  duration?: number
  created_at: string
}

/** Cloudinary resource from API */
interface CloudinaryResource {
  public_id: string
  url: string
  secure_url: string
  resource_type: string
  format: string
  bytes: number
  width?: number
  height?: number
  duration?: number
  created_at: string
}

/** Cloudinary resources list response */
interface CloudinaryResourcesResponse {
  resources?: CloudinaryResource[]
  next_cursor?: string
}

/** Cloudinary delete response */
interface CloudinaryDeleteResponse {
  deleted?: Record<string, string>
}

/**
 * Cloudinary provider info
 */
export const cloudinaryInfo: ProviderInfo = {
  id: 'media.cloudinary',
  name: 'Cloudinary',
  description: 'Cloud-based image and video management service',
  category: 'media',
  website: 'https://cloudinary.com',
  docsUrl: 'https://cloudinary.com/documentation',
  requiredConfig: ['cloudName', 'apiKey', 'apiSecret'],
  optionalConfig: ['uploadPreset', 'secure'],
}

/**
 * Sign the part of a delivery URL that follows the signature
 *
 * @see https://cloudinary.com/documentation/delivery_url_signatures
 */
export async function signDeliveryPath(path: string, apiSecret: string): Promise<string> {
  return `s--${base64url(await sha1(path + apiSecret)).slice(0, 8)}--`
}

/**
 * Create Cloudinary media provider
 */
export function createCloudinaryProvider(config: ProviderConfig): MediaProvider {
  let cloudName: string
  let apiKey: string
  let apiSecret: string
  let secure: boolean

  function getApiUrl(): string {
    return `https://api.cloudinary.com/${CLOUDINARY_API_VERSION}/${cloudName}`
  }

  function getAuthHeader(): string {
    return 'Basic ' + Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')
  }

  /** The transformation and public ID, which is the part of the URL a signature covers. */
  function deliveryPath(publicId: string, transforms: TransformOptions = {}): string {
    const parts: string[] = []
    if (transforms.width) parts.push(`w_${transforms.width}`)
    if (transforms.height) parts.push(`h_${transforms.height}`)
    if (transforms.crop) parts.push(`c_${transforms.crop}`)
    if (transforms.quality) parts.push(`q_${transforms.quality}`)
    if (transforms.format) parts.push(`f_${transforms.format}`)

    return parts.length > 0 ? `${parts.join(',')}/${publicId}` : publicId
  }

  function deliveryUrl(resourceType: string, path: string): string {
    const protocol = secure ? 'https' : 'http'
    return `${protocol}://res.cloudinary.com/${cloudName}/${resourceType}/upload/${path}`
  }

  return {
    info: cloudinaryInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      cloudName = cfg['cloudName'] as string
      apiKey = cfg['apiKey'] as string
      apiSecret = cfg['apiSecret'] as string
      secure = cfg['secure'] !== false

      if (!cloudName || !apiKey || !apiSecret) {
        throw new Error('Cloudinary requires cloudName, apiKey, and apiSecret')
      }
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        const response = await fetch(`${getApiUrl()}/resources/image`, {
          method: 'GET',
          headers: {
            Authorization: getAuthHeader(),
          },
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

    async upload(file: Buffer | string, options?: UploadOptions): Promise<MediaAssetData> {
      const resourceType = options?.resourceType || 'auto'
      const formData = new FormData()

      if (typeof file === 'string') {
        // URL or base64
        formData.append('file', file)
      } else {
        // Buffer - convert to ArrayBuffer for Blob
        const arrayBuffer = file.buffer.slice(
          file.byteOffset,
          file.byteOffset + file.byteLength
        ) as ArrayBuffer
        const blob = new Blob([arrayBuffer])
        formData.append('file', blob)
      }

      if (options?.publicId) {
        formData.append('public_id', options.publicId)
      }
      if (options?.folder) {
        formData.append('folder', options.folder)
      }
      if (options?.tags?.length) {
        formData.append('tags', options.tags.join(','))
      }
      if (options?.metadata) {
        formData.append(
          'context',
          Object.entries(options.metadata)
            .map(([k, v]) => `${k}=${v}`)
            .join('|')
        )
      }

      try {
        const response = await fetch(`${getApiUrl()}/${resourceType}/upload`, {
          method: 'POST',
          headers: {
            Authorization: getAuthHeader(),
          },
          body: formData,
        })

        if (!response.ok) {
          const errorData = (await response.json().catch(() => ({}))) as CloudinaryErrorResponse
          throw new Error(errorData.error?.message || `Upload failed: HTTP ${response.status}`)
        }

        const data = (await response.json()) as CloudinaryUploadResponse

        return {
          id: data.public_id,
          publicId: data.public_id,
          url: data.url,
          secureUrl: data.secure_url,
          resourceType: data.resource_type as 'image' | 'video' | 'raw',
          format: data.format,
          bytes: data.bytes,
          createdAt: new Date(data.created_at),
          ...(data.width != null && { width: data.width }),
          ...(data.height != null && { height: data.height }),
          ...(data.duration != null && { duration: data.duration }),
        }
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : 'Upload failed')
      }
    },

    async get(assetId: string): Promise<MediaAssetData | null> {
      // Try image first
      const response = await fetch(`${getApiUrl()}/resources/image/upload/${assetId}`, {
        method: 'GET',
        headers: {
          Authorization: getAuthHeader(),
        },
      })

      if (response.status === 404) {
        // Try video
        const videoResponse = await fetch(`${getApiUrl()}/resources/video/upload/${assetId}`, {
          method: 'GET',
          headers: {
            Authorization: getAuthHeader(),
          },
        })

        if (videoResponse.status === 404) return null
        if (!videoResponse.ok) {
          throw new Error(`Cloudinary API error: ${videoResponse.status}`)
        }

        const data = (await videoResponse.json()) as CloudinaryResource
        return {
          id: data.public_id,
          publicId: data.public_id,
          url: data.url,
          secureUrl: data.secure_url,
          resourceType: data.resource_type as 'image' | 'video' | 'raw',
          format: data.format,
          bytes: data.bytes,
          createdAt: new Date(data.created_at),
          ...(data.width != null && { width: data.width }),
          ...(data.height != null && { height: data.height }),
          ...(data.duration != null && { duration: data.duration }),
        }
      }

      if (!response.ok) {
        throw new Error(`Cloudinary API error: ${response.status}`)
      }

      const data = (await response.json()) as CloudinaryResource
      return {
        id: data.public_id,
        publicId: data.public_id,
        url: data.url,
        secureUrl: data.secure_url,
        resourceType: data.resource_type as 'image' | 'video' | 'raw',
        format: data.format,
        bytes: data.bytes,
        createdAt: new Date(data.created_at),
        ...(data.width != null && { width: data.width }),
        ...(data.height != null && { height: data.height }),
        ...(data.duration != null && { duration: data.duration }),
      }
    },

    async delete(assetId: string): Promise<boolean> {
      const failure = async (response: Response) => {
        const { error } = (await response.json().catch(() => ({}))) as CloudinaryErrorResponse
        return new Error(`Delete failed: ${error?.message || `HTTP ${response.status}`}`)
      }
      // An ID says nothing of its type, and assets of several types can have the same one
      const path = assetId.split('/').map(encodeURIComponent).join('/')
      const types: string[] = []
      for (const type of ['image', 'video', 'raw']) {
        const response = await fetch(`${getApiUrl()}/resources/${type}/upload/${path}`, {
          method: 'GET',
          headers: { Authorization: getAuthHeader() },
        })
        if (response.ok) types.push(type)
        else if (response.status !== 404) throw await failure(response)
      }
      if (types.length === 0) return false
      if (types.length > 1) {
        throw new Error(
          `Cloudinary has ${assetId} as ${types.join(
            ', '
          )}, so nothing was deleted. Delete the right one at Cloudinary.`
        )
      }

      const response = await fetch(`${getApiUrl()}/resources/${types[0]}/upload`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: getAuthHeader(),
        },
        body: JSON.stringify({ public_ids: [assetId] }),
      })
      if (!response.ok) throw await failure(response)
      const { deleted } = (await response.json()) as CloudinaryDeleteResponse
      return deleted?.[assetId] === 'deleted'
    },

    async list(options?: MediaListOptions): Promise<PaginatedResult<MediaAssetData>> {
      refuseOptions('cloudinary.list', options, ['offset'])
      try {
        const resourceType = options?.resourceType || 'image'
        const params = new URLSearchParams()

        if (options?.limit) params.append('max_results', options.limit.toString())
        if (options?.cursor) params.append('next_cursor', options.cursor)
        if (options?.folder) params.append('prefix', options.folder)
        if (options?.tags?.length) {
          params.append('tags', 'true')
        }

        const response = await fetch(
          `${getApiUrl()}/resources/${resourceType}?${params.toString()}`,
          {
            method: 'GET',
            headers: {
              Authorization: getAuthHeader(),
            },
          }
        )

        if (!response.ok) {
          throw new Error(`List failed: HTTP ${response.status}`)
        }

        const data = (await response.json()) as CloudinaryResourcesResponse

        const items: MediaAssetData[] = (data.resources || []).map((resource) => ({
          id: resource.public_id,
          publicId: resource.public_id,
          url: resource.url,
          secureUrl: resource.secure_url,
          resourceType: resource.resource_type as 'image' | 'video' | 'raw',
          format: resource.format,
          bytes: resource.bytes,
          createdAt: new Date(resource.created_at),
          ...(resource.width != null && { width: resource.width }),
          ...(resource.height != null && { height: resource.height }),
          ...(resource.duration != null && { duration: resource.duration }),
        }))

        return {
          items,
          hasMore: !!data.next_cursor,
          ...(data.next_cursor != null && { nextCursor: data.next_cursor }),
        }
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : 'List failed')
      }
    },

    async transform(assetId: string, transformations: TransformOptions): Promise<string> {
      // Get asset to determine resource type
      const asset = await this.get(assetId)
      if (!asset) {
        throw new Error(`Asset not found: ${assetId}`)
      }

      return deliveryUrl(asset.resourceType, deliveryPath(assetId, transformations))
    },

    async getUrl(assetId: string, options?: UrlOptions): Promise<string> {
      if (options?.expiration) {
        throw new Error(
          'Cloudinary delivery URLs cannot expire: a URL signature does not cover an expiration time'
        )
      }

      // Get asset to determine resource type
      const asset = await this.get(assetId)
      if (!asset) {
        throw new Error(`Asset not found: ${assetId}`)
      }

      if (!options?.signed) {
        return deliveryUrl(asset.resourceType, deliveryPath(assetId, options?.transformation))
      }

      // Cloudinary checks the signature against the public ID as encoded in the URL
      const encodedId = encodeURIComponent(assetId).replace(/%3A/g, ':').replace(/%2F/g, '/')
      const path = deliveryPath(encodedId, options.transformation)
      const signature = await signDeliveryPath(path, apiSecret)
      return deliveryUrl(asset.resourceType, `${signature}/${path}`)
    },
  }
}

/**
 * Cloudinary provider definition
 */
export const cloudinaryProvider = defineProvider(cloudinaryInfo, async (config) =>
  createCloudinaryProvider(config)
)
