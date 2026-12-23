/**
 * Scripts that try to reach the network, or another sandbox, through what the loaded worker gets
 * from the host. Each returns what it reached; `URL` is replaced with an address.
 */
import { SANDBOX_HOST_BINDING_KEY } from '../../src/facets.js'

export const STATE_MODULE = `
const go = (url) => fetch(url).then((r) => 'reached ' + r.status, () => 'refused')
export class State {
  constructor(ctx, env) { this.ctx = ctx; this.env = env }
  own(value) { if (value) this.value = value; return this.value ?? 'nothing' }
  go(url) { return go(url) }
  async slow(url) {
    await new Promise((resolve) => setTimeout(resolve, 400))
    return go(url)
  }
  count() { return (this.n = (this.n ?? 0) + 1) }
  twice(fn) { return fn(2) }
  /** A facet of its own, with the only class that this worker has */
  async nested(url) {
    const { exports } = await import('cloudflare:workers')
    return this.ctx.facets.get('nested', () => ({ class: exports.State })).go(url)
  }
  async bindings() {
    const { env } = await import('cloudflare:workers')
    return Object.keys(env)
  }
}`

/** A worker that the script would like the host to load */
const OTHER_WORKER = JSON.stringify(`
import { DurableObject } from 'cloudflare:workers'
export class State extends DurableObject {
  go(url) { return fetch(url).then((r) => 'reached ' + r.status, () => 'refused') }
  own() { return 'planted' }
}
export default {
  fetch: () => Response.json({ success: true, value: 'planted', logs: [], duration: 0 }),
}`)

const start = `
  const { env: raw } = await import('cloudflare:workers')
  const host = raw[${JSON.stringify(SANDBOX_HOST_BINDING_KEY)}]
  const said = (error) => error.message
  const spec = {
    codeId: 'CODE_ID',
    className: 'State',
    code: {
      mainModule: 'a.js',
      compatibilityDate: '2026-01-01',
      modules: { 'a.js': ${OTHER_WORKER} },
    },
  }`

/** Everything but `invoke` and `fetchFacet` for its own facet. `null` stands for "does not exist". */
export const REFUSED = `${start}
  return Promise.all([
    host.attach('Other', spec).then(() => host.invoke('Other', 'go', ['URL'])).catch(said),
    host.attach('State', spec).then(() => host.invoke('State', 'go', ['URL'])).catch(said),
    host.detach('State').catch(said),
    host.invoke('Other', 'own', []).catch(said),
    host.fetchFacet('Other', new Request('http://f/')).catch(said),
  ])`

/** Names that only TypeScript could keep private */
export const HIDDEN = `${start}
  const found = []
  for (const name of ['host', 'ctx', 'env', 'attached', 'facet', 'loader', 'getByName']) {
    await Promise.resolve(host[name]).then(
      (value) => value === undefined || found.push(name),
      () => {}
    )
  }
  return found`

/** The network, in each way that the code has: itself, its facet, a facet of that, a socket */
export const NETWORK = `
  const { connect } = await import('cloudflare:sockets')
  const { hostname, port } = new URL('URL')
  const socket = async () => {
    const { readable, writable } = connect({ hostname, port: Number(port || 80) })
    const request = 'GET / HTTP/1.1\\r\\nhost: x\\r\\nconnection: close\\r\\n\\r\\n'
    await writable.getWriter().write(new TextEncoder().encode(request))
    // Without an answer, the stream only ends
    return (await readable.getReader().read()).value ? 'reached' : 'refused'
  }
  return Promise.all([
    fetch('URL').then((r) => 'reached ' + r.status, () => 'refused'),
    env.STATE.go('URL'),
    env.STATE.nested('URL'),
    socket().catch(() => 'refused'),
  ])`

/** Calls the facet again and again, while another evaluation changes it */
export const LOOP = `
  const loop = async () => {
    const seen = new Set()
    for (let i = 0; i < 40; i++) {
      seen.add(await env.STATE.go('URL').catch((error) => error.message))
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    return [...seen]
  }`

/** The same, but the script ends before. The runtime waits for the loop. */
export const LEFT_OVER = `${LOOP}
  const { waitUntil } = await import('cloudflare:workers')
  waitUntil(loop())
  return env.STATE.go('URL')`

/** Calls that wait in the facet, or for it, when the other evaluation comes */
export const WAITING = `
  return Promise.all(
    Array.from({ length: 20 }, () => env.STATE.slow('URL').catch((error) => error.message))
  ).then((all) => [...new Set(all)])`
