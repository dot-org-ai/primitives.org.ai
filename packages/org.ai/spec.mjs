import { denialResponse } from './src/identity.ts'

const denials = {
  unauthenticated: 401,
  'missing-scope': 403,
  'missing-role': 403,
  'insufficient-level': 403,
  frozen: 403,
  forbidden: 403,
  'rate-limited': 429,
}
import { AuthBrokerImpl, wrap } from './src/identity.ts'

export default [
  {
    id: 'broker-gated-effect',
    given:
      'a resolved session and a handler requiring the business scope plus either publishing grant',
    when: 'the broker checks the session and the wrapped handler receives a request',
    then: 'insufficient, frozen or incompletely scoped sessions cannot run the effect',
    domains: {
      level: [0, 1, 2],
      frozen: [false, true],
      member: [false, true],
      grant: ['none', 'agent', 'founder', 'other'],
    },
    model({ level, frozen, member, grant }) {
      const allowed = level >= 1 && !frozen && member && ['agent', 'founder'].includes(grant)
      return { allowed, calls: allowed ? [['A', 'publish']] : [], status: allowed ? 204 : 403 }
    },
    async observe({ level, frozen, member, grant }) {
      const broker = new AuthBrokerImpl()
      const need = {
        minLevel: 1,
        scopes: ['business:A'],
        anyScopes: ['agent:publish', 'founder:publish'],
      }
      const scopes = member ? ['business:A'] : ['business:B']
      if (grant !== 'none') scopes.push(grant + ':publish')
      const identity = { id: 'A', level, frozen, scopes }
      const calls = []
      const run = wrap(broker, need, async (actor, ctx) => {
        calls.push([actor.id, ctx.action])
        return new Response(null, { status: 204 })
      })
      const response = await run(identity, { action: 'publish' })
      return { allowed: broker.check(identity, need).ok, calls, status: response.status }
    },
  },
  {
    id: 'broker-denial',
    given: 'every broker denial reason without a custom response',
    when: 'the identity facade renders the default HTTP denial',
    then: 'missing authentication returns 401, throttling 429 and other denials 403',
    domains: { reason: Object.keys(denials) },
    model: ({ reason }) => denials[reason],
    observe: ({ reason }) => denialResponse({ allowed: false, reason }).status,
  },
]
