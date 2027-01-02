// Copy this file to a clean npm consumer. Only public entry points are used.
import assert from 'node:assert/strict'
import { createInMemoryStateMachineStorage, createStateMachine, runMachine } from 'ai-workflows'
import {
  AND,
  External,
  HumanSign,
  LoadBearingPass,
  SchemaMatch,
  UnmetRequirementsPass,
} from 'business-as-code/finance'
import { createTask, startTask } from 'digital-tasks'
import { Code, Human } from 'digital-tools'
import { Role, ask } from 'digital-workers'
import { claim, resolve } from 'human-in-the-loop'
import { Service, verifyDelivery } from 'services-as-software/v3'
import { z } from 'zod'

const policy = { days: 30, source: 'returns/v4' }
const question = 'How long do I have to return my order?'
const correct = SchemaMatch(
  z.object({ days: z.literal(policy.days), source: z.literal(policy.source) })
)
const supported = LoadBearingPass(['cites-policy'])

function method(name, step, predicate) {
  const serviceRef = 'svc:' + name
  return Service.define({
    $id: serviceRef,
    name,
    promise: 'Explain the return window',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema: { input: z.string(), output: z.object({ days: z.number(), source: z.string() }) },
    binding: { cascade: [step], toolPermissions: [], clarificationPolicy: { enabled: true } },
    outcomeContract: {
      $id: 'terms:' + name + '/1',
      $type: 'OutcomeContract',
      serviceRef,
      buyer: 'buyer',
      seller: 'desk',
      timeoutDays: 1,
      amount: { amount: 0n, currency: 'USD' },
      predicate,
    },
  })
}

async function assign(worker, terms, parentId) {
  const task = await createTask({
    tool: { type: worker.type === 'agent' ? 'agentic' : 'human', name: 'reply' },
    input: question,
    parentId,
    metadata: { termsRef: terms.$id },
  })
  const started = await startTask(task.id, worker)
  assert.equal(started.assignment.worker.id, worker.id)
  return {
    assignmentRef: task.id,
    assignee: started.assignment.worker.id,
    termsRef: started.metadata.termsRef,
  }
}

async function submit(service, assignment, revision, response) {
  const delivery = { ...assignment, revision }
  const handle = service.invoke(question, { delivery })
  if (response) {
    for await (const event of handle.events) {
      if (event.kind === 'clarification-needed') {
        await handle.clarify({ requestId: event.request.id, payload: response })
      }
    }
  }
  const output = await handle.result
  const current = { ...delivery, serviceRef: service.$id, invocationRef: handle.id }
  const evidence = {
    subject: current,
    rubricBreakdown: [{ id: 'cites-policy', passed: output?.source === policy.source }],
  }
  return { handle, output, check: { current, evidence, predicate: correct } }
}

// Use the worker dispatch port with deterministic answers, with no model or channel calls.
const support = {
  type: 'agent',
  id: 'agent:desk',
  name: Role.ai({ name: 'Support' }).name,
  dispatch: { ask: async () => ({ answer: { days: 14, source: policy.source } }) },
}
const draft = method(
  'support',
  Code({
    name: 'answer',
    handler: async (input) => (await ask(support, input)).answer,
  }),
  supported
)
const first = await assign(support, draft.outcomeContract)
const wrong = await submit(draft, first, '1')
assert.equal(wrong.output.days, 14)
wrong.output.days = 30
const rejected = await verifyDelivery(wrong.handle, { ...wrong.check, output: policy })
assert.equal(rejected.passed, false)
assert.match(rejected.failures[0], /schema-match/)

// A verifier cannot edit the result or supply the next check's signature.
const external = External({ verifier: 'audit', spec: {} })
const verifiers = {
  get: () => ({
    name: 'audit',
    async verify(_, context) {
      context.output.days = 30
      context.humanSignatures = [{ signerRole: 'editor' }]
      return { passed: true }
    },
  }),
}
for (const rule of [correct, HumanSign({ signerRoles: ['editor'] })]) {
  const result = await verifyDelivery(wrong.handle, {
    ...wrong.check,
    predicate: AND(external, rule),
    verifiers,
  })
  assert.equal(result.passed, false)
  assert.ok(result.failures[0].includes(rule.kind))
}

// Even a passing rubric cannot stand in for a missing answer.
const empty = method('empty', Code({ name: 'empty', handler: () => undefined }), supported)
const missing = await submit(empty, await assign(support, empty.outcomeContract), '1')
missing.check.evidence.rubricBreakdown[0].passed = true
const noOutput = await verifyDelivery(missing.handle, { ...missing.check, predicate: supported })
assert.equal(noOutput.passed, false)
assert.match(noOutput.failures[0], /schema-match/)

// Hand the correction to a specialist. The buyer retains its own signer policy.
const specialist = {
  type: 'human',
  id: 'person:writer',
  name: Role.human({ name: 'Specialist' }).name,
}
const review = { reviewer: 'person:editor', signerRole: 'editor', independent: true }
const revise = method(
  'correction',
  Human({ name: 'revise', rationale: 'premium', expirationPolicy: {} }),
  AND(supported, HumanSign({ signerRoles: [review.signerRole] }))
)
const second = await assign(specialist, revise.outcomeContract, first.assignmentRef)

function approval({ current }, reviewer) {
  const now = new Date()
  const request = {
    id: 'review:' + current.invocationRef,
    kind: 'approve',
    title: 'Check return policy',
    status: 'pending',
    artifact: { kind: 'reply', id: current.invocationRef, context: { subject: current } },
    assignee: reviewer,
    priority: 'normal',
    createdAt: now,
    updatedAt: now,
    slaDeadline: now,
  }
  const claimed = claim(request, { claimedBy: reviewer })
  const completed = resolve(claimed, { verb: 'approve', resolvedBy: reviewer })
  assert.equal(completed.status, 'completed')
  return {
    ...completed.resolution,
    signerRole: review.signerRole,
    subject: completed.artifact.context.subject,
  }
}

const prior = await submit(revise, second, '1', { ...policy, days: 31 })
const oldDecision = approval(prior.check, review.reviewer)
const incorrectRevision = await verifyDelivery(prior.handle, {
  ...prior.check,
  review,
  decision: oldDecision,
})
assert.equal(incorrectRevision.passed, false)
assert.match(incorrectRevision.failures[0], /schema-match/)
const latest = await submit(revise, second, '2', { ...policy })
const check = { ...latest.check, review, decision: approval(latest.check, review.reviewer) }
const machine = await runMachine(
  createStateMachine({
    initial: 'submitted',
    states: {
      submitted: {
        on: { check: { guard: ({ event }) => event.verification.passed, target: 'accepted' } },
      },
      accepted: { type: 'final' },
    },
  }),
  createInMemoryStateMachineStorage()
)

async function verify(options, failure) {
  const verification = await verifyDelivery(latest.handle, options)
  assert.equal(verification.passed, !failure)
  if (failure) assert.match(verification.failures[0], failure)
  machine.send({ type: 'check', verification })
  assert.equal(machine.getState(), failure ? 'submitted' : 'accepted')
  return verification
}

await verify({ ...check, evidence: undefined }, /missing rubric/)
await verify({ ...check, evidence: prior.check.evidence }, /Evidence is for another/)
await verify({ ...check, decision: undefined }, /Missing authorized approval/)
await verify({ ...check, decision: oldDecision }, /Approval is for another/)
await verify(
  {
    ...check,
    review: { ...review, reviewer: specialist.id },
    decision: approval(latest.check, specialist.id),
  },
  /Independent reviewer/
)
await verify({ ...check, current: { ...check.current, assignee: support.id } }, /not current/)
const complete = { ...check, predicate: AND(correct, UnmetRequirementsPass()) }
await verify(complete, /missing or invalid list/)
const verified = await verify({
  ...complete,
  evidence: { ...complete.evidence, unmetRequirements: [] },
})
assert.deepEqual(verified.output, policy)
assert.deepEqual(verified.subject, check.current)
assert.equal(latest.handle.state, 'DELIVERED')
machine.stop()
console.log(
  'PASS: wrong answer rejected, specialist revision 2 verified with current evidence and independent approval'
)
