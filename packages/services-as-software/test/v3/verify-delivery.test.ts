import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { Code } from 'digital-tools'
import {
  AND,
  OR,
  External,
  UnmetRequirementsPass,
  EvaluatorPass,
  HumanSign,
  LoadBearingPass,
  SchemaMatch,
  type ProofPredicate,
} from 'business-as-code/finance'
import {
  EvaluatorPanel,
  Service,
  verifyDelivery,
  type DeliverySubject,
  type DeliveryCheck,
  type EvaluationContext,
} from '../../src/v3/index.js'

const delivery = {
  assignmentRef: 'task:answer',
  assignee: 'writer',
  termsRef: 'terms:v1',
  revision: '2',
}
const correct = SchemaMatch(z.object({ days: z.literal(30) }))
const rubric = LoadBearingPass(['source'])
const handler = vi.fn((days: unknown): unknown => ({ days }))

function define(predicate: ProofPredicate = rubric, evaluators?: EvaluatorPanel) {
  return Service.define({
    $id: 'svc:answer',
    name: 'Answer',
    promise: 'Check a return window',
    audience: 'business',
    archetype: 'transactional-workflow',
    schema: { input: z.number(), output: z.object({ days: z.number() }) },
    binding: {
      cascade: [Code({ name: 'answer', handler })],
      toolPermissions: [],
      clarificationPolicy: { enabled: false },
    },
    ...(evaluators && { evaluators }),
    outcomeContract: {
      $id: delivery.termsRef,
      $type: 'OutcomeContract',
      serviceRef: 'svc:answer',
      buyer: 'buyer',
      seller: 'seller',
      amount: { amount: 0n, currency: 'USD' },
      timeoutDays: 1,
      predicate,
    },
  })
}

function invoke(service = define(), days = 30) {
  const assignment = { ...delivery }
  const handle = service.invoke(days, { delivery: assignment })
  const current = { ...assignment, serviceRef: service.$id, invocationRef: handle.id }
  const evidence = { subject: current, rubricBreakdown: [{ id: 'source', passed: true }] }
  return { handle, assignment, current, check: { current, predicate: correct, evidence } }
}

it('refuses invalid assignments or substituted terms before running a handler', () => {
  const service = define()
  handler.mockClear()
  for (const change of [{ revision: ' ' }, { assignee: ' writer' }, { termsRef: 'terms:v2' }]) {
    expect(() => service.invoke(30, { delivery: { ...delivery, ...change } })).toThrow()
  }
  expect(handler).not.toHaveBeenCalled()
})

it('only checks the original invocation after delivery, never an unbound result', async () => {
  const service = define()
  const { handle, check } = invoke(service)
  const plain = service.invoke(30)
  expect((await verifyDelivery(handle, check)).passed).toBe(false)
  await Promise.all([plain.result, handle.result])
  for (const other of [plain, { ...handle, result: Promise.resolve({ days: 30 }) }]) {
    expect((await verifyDelivery(other, check)).passed).toBe(false)
  }
})

it('snapshots assignment and output before exposing them and checks both predicates without rerunning', async () => {
  handler.mockClear()
  const { handle, assignment, check, current } = invoke()
  assignment.revision = '3'
  ;(await handle.result).days = 14
  const result = await verifyDelivery(handle, check)
  if (!result.passed) throw Error(result.failures.join())
  expect(result.output).toEqual({ days: 30 })
  result.output.days = 45
  result.subject.revision = '0'
  expect(await verifyDelivery(handle, check)).toEqual({
    passed: true,
    output: { days: 30 },
    subject: current,
  })
  expect((await verifyDelivery(handle, { current, predicate: correct })).passed).toBe(false)
  expect(handler).toHaveBeenCalledTimes(1)
  expect(handle.state).toBe('DELIVERED')
})

it('rejects substituted output in evidence, on the exposed handle and at the top level', async () => {
  const { handle, check } = invoke(define(), 14)
  const output = { days: 30 }
  Object.assign(await handle.result, output)
  const forged = { ...check, output, evidence: { ...check.evidence, output } }
  expect(await verifyDelivery(handle, forged)).toMatchObject({
    passed: false,
    failures: [expect.stringContaining('schema-match')],
  })
})

function approval(current: DeliverySubject, reviewer = 'editor') {
  const review = { reviewer, signerRole: 'editor', independent: true }
  const decision = {
    subject: current,
    signerRole: review.signerRole,
    resolvedBy: reviewer,
    verb: 'approve',
  }
  return { review, decision }
}

it.each(['assignmentRef', 'assignee', 'termsRef', 'revision', 'serviceRef', 'invocationRef'])(
  'binds the current work, evidence and approval to %s',
  async (key) => {
    const { handle, check, current } = invoke()
    await handle.result
    const { review, decision } = approval(current)
    const wrong = { ...current, [key]: 'other' }
    for (const change of [
      { current: wrong },
      { evidence: { ...check.evidence, subject: wrong } },
      { decision: { ...decision, subject: wrong } },
    ]) {
      expect((await verifyDelivery(handle, { ...check, review, decision, ...change })).passed).toBe(
        false
      )
    }
  }
)

it('only counts an authorized approval and enforces the buyer independence rule', async () => {
  const { handle, check, current } = invoke(define(HumanSign({ signerRoles: ['editor'] })))
  await handle.result
  const { review, decision } = approval(current)
  const self = approval(current, delivery.assignee)
  const failures: DeliveryCheck[] = [
    check,
    { ...check, review },
    { ...check, decision },
    { ...check, ...self },
    { ...check, review, decision: { ...decision, verb: 'reject' } },
    { ...check, review, decision: { ...decision, resolvedBy: 'other' } },
    { ...check, review, decision: { ...decision, signerRole: 'other' } },
  ]
  for (const options of failures) expect((await verifyDelivery(handle, options)).passed).toBe(false)
  expect((await verifyDelivery(handle, { ...check, review, decision })).passed).toBe(true)
  self.review.independent = false
  expect((await verifyDelivery(handle, { ...check, ...self })).passed).toBe(true)
})

it('requires the configured panel despite delivery, with one vote per persona', async () => {
  const panel = EvaluatorPanel.define({
    $id: 'panel:desk',
    personas: [{ name: 'editor', persona: 'Review', signOff: 'must-approve', config: {} }],
    signOffPolicy: 'all-approve',
    iterationPolicy: { maxRounds: 1, onMaxRoundsExceeded: 'auto-fail' },
  })
  const { handle, check } = invoke(define(rubric, panel))
  const events = []
  for await (const event of handle.events) events.push(event)
  expect(events.at(-1)).toMatchObject({ kind: 'delivered', notReviewed: true })
  expect((await verifyDelivery(handle, check)).passed).toBe(false)
  const vote = { reviewer: 'editor', rationale: 'Matches policy' }
  const panelVerdict = {
    panelRef: panel.$id,
    verdict: 'all-approved' as const,
    approvals: [vote],
    rejections: [],
    rounds: 1,
    costUsd: 0,
  }
  const evidence = { ...check.evidence, panelVerdict }
  for (const change of [{ approvals: [] }, { rejections: [vote] }, { panelRef: 'wrong' }]) {
    expect(
      (
        await verifyDelivery(handle, {
          ...check,
          evidence: { ...evidence, panelVerdict: { ...panelVerdict, ...change } },
        })
      ).passed
    ).toBe(false)
  }
  const predicate = EvaluatorPass({ panelRef: 'wrong', minScore: 'all-approved' })
  expect((await verifyDelivery(handle, { ...check, evidence, predicate })).passed).toBe(false)
  expect((await verifyDelivery(handle, { ...check, evidence })).passed).toBe(true)
})

it('rejects a disputed output even if a buyer verifier was already running', async () => {
  const { handle, check } = invoke()
  await handle.result
  const predicate: ProofPredicate = { kind: 'external', verifier: 'policy', spec: {} }
  const verifiers = {
    get: () => ({
      name: 'policy',
      async verify() {
        await handle.dispute('Incorrect terms')
        return { passed: true }
      },
    }),
  }
  const result = await verifyDelivery(handle, { ...check, predicate, verifiers })
  expect(result).toMatchObject({
    passed: false,
    failures: ['Delivery changed during verification'],
  })
})

it('requires explicit well-formed unresolved requirements only on the selected delivery path', async () => {
  const rule = UnmetRequirementsPass()
  const service = define(rule)
  const { handle, check, current } = invoke(service)
  await handle.result
  const item = { category: 'policy', description: 'No source', severity: 'blocking' as const }
  const verify = (unmetRequirements: unknown) =>
    verifyDelivery(handle, {
      ...check,
      evidence: { subject: current, unmetRequirements: unmetRequirements as never },
    })
  expect((await verifyDelivery(handle, { current, predicate: correct })).passed).toBe(false)
  for (const list of [
    undefined,
    null,
    {},
    [null],
    [{}],
    [item],
    [{ ...item, severity: 'minor' }],
    [{ ...item, category: '', severity: 'warning' }],
  ]) {
    expect((await verify(list)).passed).toBe(false)
  }
  expect((await verify([])).passed).toBe(true)
  expect((await verify([{ ...item, severity: 'warning' }])).passed).toBe(true)
  const fallback = invoke(define(OR(rule, correct)))
  await fallback.handle.result
  expect((await verifyDelivery(fallback.handle, fallback.check)).passed).toBe(true)
  expect((await define(rule).verify({ fixtures: [{ input: 30 }] })).passed).toBe(true)
})

it.each([undefined, null, {}, { days: '30' }])(
  'requires the declared output even for a passing rubric (%j)',
  async (value) => {
    handler.mockReturnValueOnce(value)
    const { handle, check } = invoke()
    await handle.result
    expect(await verifyDelivery(handle, { ...check, predicate: rubric })).toMatchObject({
      passed: false,
      failures: [expect.stringContaining('schema-match')],
    })
  }
)

it('delivers the same snapshot to readers and verification, even for a getter', async () => {
  let days = 30
  handler.mockReturnValueOnce({
    get days() {
      return days++
    },
  })
  const { handle, check } = invoke()
  for await (const event of handle.events) {
    if (event.kind === 'delivered') {
      expect(event.payload.days).toBe(30)
      event.payload.days = 14
    }
  }
  expect(await handle.result).toEqual({ days: 30 })
  expect(await verifyDelivery(handle, check)).toMatchObject({ passed: true, output: { days: 30 } })
  expect(days).toBe(31)
})

const external = External({ verifier: 'other', spec: {} })
const verifiers = {
  get: () => ({
    name: 'other',
    async verify(_spec: unknown, context?: unknown) {
      const ctx = context as EvaluationContext
      ;(ctx.output as { days: number }).days = 30
      ctx.humanSignatures = [{ signerRole: 'editor' }]
      if (ctx.rubricBreakdown?.[0]) ctx.rubricBreakdown[0].passed = true
      if (ctx.unmetRequirements?.[0]) ctx.unmetRequirements[0].severity = 'warning'
      return { passed: true }
    },
  }),
}

it.each([
  ['output', correct],
  ['human decision', HumanSign({ signerRoles: ['editor'] })],
  ['rubric', rubric],
  ['blocking requirement', UnmetRequirementsPass()],
] as const)('isolates the %s from a previous external verifier', async (_, rule) => {
  const { handle, check } = invoke(define(AND(external, rule)), 14)
  await handle.result
  const evidence = {
    ...check.evidence,
    rubricBreakdown: [{ id: 'source', passed: false }],
    unmetRequirements: [
      { category: 'policy', description: 'No source', severity: 'blocking' as const },
    ],
  }
  const result = await verifyDelivery(handle, {
    ...check,
    evidence,
    predicate: SchemaMatch(z.object({ days: z.literal(14) })),
    verifiers,
  })
  expect(result.passed).toBe(false)
  if (!result.passed) expect(result.failures[0]).toContain(rule.kind)
})

it('isolates a mutating schema from the next buyer predicate', async () => {
  const { handle, check } = invoke(define(), 14)
  await handle.result
  const mutating = SchemaMatch({
    safeParse(value: { days: number }) {
      value.days = 30
      return { success: true }
    },
  })
  const result = await verifyDelivery(handle, { ...check, predicate: AND(mutating, correct) })
  expect(result.passed).toBe(false)
})
