/**
 * Worker Export - WorkerEntrypoint for RPC access to NS
 *
 * Import from 'digital-objects/worker' when deploying to Cloudflare Workers.
 *
 * @example
 * ```typescript
 * // wrangler.jsonc
 * {
 *   "main": "src/worker.ts",
 *   "durable_objects": {
 *     "bindings": [{ "name": "NS", "class_name": "NS" }]
 *   },
 *   "migrations": [{ "tag": "v1", "new_sqlite_classes": ["NS"] }],
 *   "vars": { "NS_NAMESPACE": "my-namespace" }
 * }
 *
 * // worker.ts - the digital-objects service
 * export { NS, DigitalObjectsWorker as default } from 'digital-objects/worker'
 * ```
 *
 * @example
 * ```typescript
 * // consuming-worker.ts
 * interface Env {
 *   DIGITAL_OBJECTS: Service<typeof import('digital-objects/worker').DigitalObjectsWorker>
 * }
 *
 * export default {
 *   async fetch(request: Request, env: Env) {
 *     const service = env.DIGITAL_OBJECTS.open()
 *     const post = await service.create('Post', { title: 'Hello' })
 *     return Response.json(post)
 *   }
 * }
 * ```
 */

export { DigitalObjectsWorker, DigitalObjectsService, default } from './worker.js'
export type { Env } from './worker.js'
export { NS } from './ns.js'
export type { NamespaceGrant } from './scope.js'
export { DurableOwner } from './durable-worker.js'
