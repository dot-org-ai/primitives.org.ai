/** Name of the worker below in a Miniflare instance */
export const OFFLINE_WORKER = 'offline'

/** Where the worker below lists the calls that it refused, and forgets them */
export const REFUSED_URL = 'http://refused.localhost/'

/**
 * The outbound service of every runtime in these suites: what a sandbox, or the host around it,
 * asks of another machine ends here. packages/config/testing/refuse-network.ts cannot see a
 * sandbox, which has a `fetch` of its own.
 */
export const OFFLINE_WORKER_SOURCE = `
const refused = []
export default {
  async fetch(request, env) {
    const { origin, pathname, hostname } = new URL(request.url)
    if (hostname === '${new URL(REFUSED_URL).hostname}') return Response.json(refused.splice(0))
    if (/^(?:localhost|127\\.0\\.0\\.1|\\[::1\\])$/.test(hostname)) return fetch(request)
    const message = \`This suite is offline, but a Worker called fetch('\${origin}\${pathname}').\`
    if (env.REPORT) await env.REPORT.fetch('http://report/', { method: 'POST', body: message })
    else refused.push(message)
    throw new Error(message)
  }
}
`
