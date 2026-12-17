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
export default [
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
