/**
 * NS - Namespace Durable Object
 *
 * Import from 'digital-objects/ns' when deploying to Cloudflare Workers.
 *
 * @example
 * ```typescript
 * // wrangler.jsonc
 * {
 *   "durable_objects": {
 *     "bindings": [{ "name": "NS", "class_name": "NS" }]
 *   },
 *   "migrations": [{ "tag": "v1", "new_sqlite_classes": ["NS"] }],
 *   "vars": { "NS_NAMESPACE": "my-namespace" }
 * }
 *
 * // worker.ts - serves the one namespace in NS_NAMESPACE to trusted callers
 * export { NS, default } from 'digital-objects/ns'
 * ```
 *
 * A host with several tenants authenticates each caller and uses `fetchNamespace`.
 */

export { NS, fetchNamespace, default } from './ns.js'
export type { Env, NSOptions, NSStorageMode, ActionGcMode, ActionColumn, ActionScanOptions } from './ns.js'
export type { NamespaceGrant } from './scope.js'
export { createNSClient } from './ns-client.js'
export type { NSClientOptions } from './ns-client.js'
