// Exercise the support desk through the installed package's public entry point.
import assert from 'node:assert/strict'
import { defineOperations, evaluateOperations } from 'business-as-code'

const model = defineOperations({
  id: 'support',
  version: '1',
  parts: {
    desk: { kind: 'team', checks: ['specialist-review'] },
    resolve: { kind: 'capability', checks: ['durable-credit'], requires: ['desk'] },
    plan: { kind: 'offer', checks: ['customer-fee'], requires: ['resolve'] },
  },
})

const report = evaluateOperations(model, [
  { id: 'specialist-review', status: 'pass' },
  { id: 'durable-credit', status: 'pass' },
  { id: 'customer-fee', status: 'pass' },
])
assert.equal(report.parts.plan.status, 'pass')

const broken = structuredClone(model)
delete broken.parts.desk
assert.throws(() => defineOperations(broken), /Unknown prerequisite desk$/)
