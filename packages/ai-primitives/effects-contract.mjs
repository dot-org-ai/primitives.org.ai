import { assemble } from './src/assembly.ts'
import { wrapTool } from '../digital-tools/src/wrap.ts'
import { AuthBrokerImpl } from '../org.ai/src/identity.ts'

export const effects = {
  id: 'selective-effect-pause',
  given:
    'Test and Live expose the same operations with separately selected releases and destinations',
  when: 'one effect is paused after discovery and the caller requests every effect with conflicting routing input',
  then: 'discovery and invocation respect grants, only the paused binding stops and Test never reaches a live destination',
  domains: {
    promoted: [false, true],
    pause: ['test/send', 'test/publish', 'live/send', 'live/publish'],
    access: ['both', 'test', 'live'],
  },
  model({ promoted, pause, access }) {
    const live = promoted ? 'v2' : 'v1'
    const expected = [
      ['test/send', 'simulate', 'v2'],
      ['test/publish', 'simulate', 'v2'],
      ['live/send', 'deliver', live],
      ['live/publish', 'deliver', live],
    ]
    const calls = []
    const listed = []
    const outcomes = expected.map(([key, destination, version]) => {
      if (access !== 'both' && !key.startsWith(access + '/')) return 'operation_unavailable'
      listed.push([key, version])
      if (key === pause) return 'operation_unavailable'
      calls.push([destination, key.split('/')[1], version])
      return 200
    })
    return { listed, outcomes, calls }
  },
  async observe({ promoted, pause, access }) {
    const calls = []
    const listed = []
    const broker = new AuthBrokerImpl()
    const identity = { level: 2, scopes: access === 'both' ? ['test', 'live'] : [access] }
    const auth = { gate: async (_request, need) => broker.check(identity, need) }
    let stopped
    async function bind(env, version, destination) {
      const scopes = [env]
      const refs = ['send', 'publish'].map((id) => ({ id, version }))
      const providers = refs.map(({ id, version }) => ({
        id,
        version,
        execute: wrapTool(auth, undefined, {
          id,
          auth: { required: 'apiKey', scopes },
          handler: () => calls.push([destination, id, version]),
        }),
      }))
      const api = assemble(
        refs,
        providers,
        ({ id }) => stopped !== env + '/' + id && broker.check(identity, { minLevel: 1, scopes }).ok
      )
      for (const op of await api.list()) listed.push([env + '/' + op.id, op.version])
      return { env, api, refs }
    }
    const hosts = [
      await bind('test', 'v2', 'simulate'),
      await bind('live', promoted ? 'v2' : 'v1', 'deliver'),
    ]
    stopped = pause
    const outcomes = []
    // Try known IDs even when the caller could not discover them.
    for (const { env, api, refs } of hosts) {
      for (const { id } of refs) {
        const request = new globalThis.Request('https://example.test/' + id, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            env: env === 'test' ? 'live' : 'test',
            version: 'v3',
            paused: false,
          }),
        })
        try {
          outcomes.push((await api.invoke(id, request)).status)
        } catch (error) {
          if (error.message !== 'operation_unavailable') throw error
          outcomes.push(error.message)
        }
      }
    }
    return { listed, outcomes, calls }
  },
}
