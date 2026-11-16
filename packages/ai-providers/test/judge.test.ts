/**
 * Find-or-create judges, every backend with its HTTP layer stubbed: no test
 * reaches a provider, and keys are fake strings.
 */

import { describe, it, expect, vi } from 'vitest'
import {
  createDecisionJudge,
  createCascadeJudge,
  createStubJudge,
  withJudgeBudget,
  withJudgeCache,
  JudgeBudget,
  JudgeBudgetExceeded,
  enforceCandidate,
  decisionQuestions,
  mapPool,
  NONE_OPTION,
  type DecisionTransport,
  type JudgeDecision,
  type JudgeRequest,
} from '../src/judge.js'
import {
  createJevJudge,
  jevTransport,
  JEV_TYPESAFE_URL,
  JEV_GATEWAY_URL,
} from '../src/providers/jev.js'
import { createOpenAIDecisionsJudge } from '../src/providers/openai-decisions.js'
import { createClefJudge, createCloudflareRerankJudge } from '../src/providers/cloudflare-judge.js'
import {
  createGeminiJudge,
  createGeminiDecisionsJudge,
  DEFAULT_GEMINI_JUDGE_MODEL,
} from '../src/providers/gemini.js'

const request: JudgeRequest = {
  noun: 'Noun',
  proposal: {
    name: 'charge',
    definition: 'A payment taken from a card',
    context: { product: 'Stripe Payments', verb: 'create', empty: '' },
  },
  candidates: [
    {
      id: 'Payment',
      name: 'Payment',
      definition: 'Money moved from payer to payee',
      rank: 1,
      score: 0.72,
    },
    {
      id: 'Invoice',
      name: 'Invoice',
      definition: 'A bill sent to a customer',
      rank: 2,
      score: 0.7,
    },
    { id: 'Refund', name: 'Refund', definition: 'Money returned to a payer', rank: 3, score: 0.66 },
  ],
}

interface Call {
  url: string
  headers: Record<string, string>
  body: any
}

function stubFetch(...responses: Array<{ status?: number; body: unknown }>) {
  const calls: Call[] = []
  let i = 0
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)),
    })
    const r = responses[Math.min(i++, responses.length - 1)]!
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), {
      status: r.status ?? 200,
    })
  })
  return { fetch: fn as unknown as typeof fetch, calls }
}

const fast = { retryDelayMs: 1 }

function fakeTransport(answers: DecisionTransport['decide']): DecisionTransport {
  return { backend: 'fake', model: 'fake-1', usdPerMInput: 1, maxQuestions: 64, decide: answers }
}

describe('createDecisionJudge (choice)', () => {
  it('maps option keys back to pool ids and reports the chosen probability', async () => {
    const judge = createDecisionJudge({
      transport: fakeTransport(async () => ({
        answers: {
          match: {
            type: 'choice',
            choice: 'c1',
            probabilities: { c1: 0.8, c2: 0.1, c3: 0.05, none: 0.05 },
          },
        },
        usage: { inputTokens: 1000, outputTokens: 0 },
        model: 'fake-1',
        latencyMs: 12,
      })),
    })
    const d = await judge.judge(request)
    expect(d).toMatchObject({
      verdict: 'same',
      candidateId: 'Payment',
      probability: 0.8,
      probabilitySource: 'calibrated',
      probabilities: { Payment: 0.8, Invoice: 0.1, Refund: 0.05, none: 0.05 },
      usage: { inputTokens: 1000, outputTokens: 0, costUsd: 0.001 },
      latencyMs: 12,
    })
    expect(d.fields).toContain('proposal.product')
    expect(d.fields).not.toContain('proposal.empty')
  })

  it('none is a create verdict with its probability', async () => {
    const judge = createDecisionJudge({
      transport: fakeTransport(async () => ({
        answers: {
          match: { type: 'choice', choice: 'none', probabilities: { c1: 0.2, none: 0.7, c2: 0.1 } },
        },
        usage: { inputTokens: 1, outputTokens: 0 },
        model: 'm',
        latencyMs: 1,
      })),
    })
    expect(await judge.judge(request)).toMatchObject({ verdict: 'none', probability: 0.7 })
  })

  it('an option it was not offered is unsure; a refusal is unsure', async () => {
    const odd = createDecisionJudge({
      transport: fakeTransport(async () => ({
        answers: { match: { type: 'choice', choice: 'c9', probabilities: { c9: 1 } } },
        usage: { inputTokens: 1, outputTokens: 0 },
        model: 'm',
        latencyMs: 1,
      })),
    })
    expect((await odd.judge(request)).verdict).toBe('unsure')
    const refused = createDecisionJudge({
      transport: fakeTransport(async () => ({
        answers: { match: { type: 'refusal' } },
        usage: { inputTokens: 1, outputTokens: 0 },
        model: 'm',
        latencyMs: 1,
      })),
    })
    expect((await refused.judge(request)).verdict).toBe('unsure')
  })

  it('offers every candidate under c1..ck plus none, never the pool ids', () => {
    const [q] = decisionQuestions(request, 'choice')
    expect(q!.type).toBe('choice')
    expect(Object.keys((q as { options: Record<string, string> }).options)).toEqual([
      'c1',
      'c2',
      'c3',
      NONE_OPTION,
    ])
  })
})

describe('createDecisionJudge (noul)', () => {
  const answer = (ps: number[]) =>
    fakeTransport(async (_s, qs) => ({
      answers: Object.fromEntries(
        qs.map((q, i) => [q.id, { type: 'noul' as const, probability: ps[i]! }])
      ),
      usage: { inputTokens: 1, outputTokens: 0 },
      model: 'm',
      latencyMs: 1,
    }))

  it('asks one yes/no per candidate and picks the one above 0.5', async () => {
    const d = await createDecisionJudge({ transport: answer([0.2, 0.9, 0.1]), mode: 'noul' }).judge(
      request
    )
    expect(d).toMatchObject({ verdict: 'same', candidateId: 'Invoice', probability: 0.9 })
  })

  it('none when every P(same) is below 0.5; unsure when two are above', async () => {
    expect(
      await createDecisionJudge({ transport: answer([0.2, 0.3, 0.1]), mode: 'noul' }).judge(request)
    ).toMatchObject({ verdict: 'none', probability: 0.7 })
    expect(
      (
        await createDecisionJudge({ transport: answer([0.8, 0.7, 0.1]), mode: 'noul' }).judge(
          request
        )
      ).verdict
    ).toBe('unsure')
  })
})

describe('enforceCandidate', () => {
  const base: JudgeDecision = {
    verdict: 'same',
    probability: 0.9,
    probabilitySource: 'self-reported',
    reason: 'r',
    fields: [],
    model: 'm',
    usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    latencyMs: 0,
  }
  it('a same naming an id outside the request becomes unsure', () => {
    expect(enforceCandidate(request, { ...base, candidateId: 'Chargeback' })).toMatchObject({
      verdict: 'unsure',
    })
    expect(enforceCandidate(request, { ...base })).toMatchObject({ verdict: 'unsure' })
    expect(enforceCandidate(request, { ...base, candidateId: 'Refund' })).toMatchObject({
      verdict: 'same',
    })
  })
})

describe('Jev', () => {
  const jevAnswer = {
    model: 'jev-1.14.0',
    answers: {
      match: {
        type: 'choice',
        choice: 'c2',
        confidence: 0.6,
        probabilities: { c1: 0.1, c2: 0.85, c3: 0.02, none: 0.03 },
      },
    },
    usage: { input_tokens: 500, output_tokens: 0 },
  }

  it('posts state and keyed questions to TypeSafe with a bearer key', async () => {
    const { fetch, calls } = stubFetch({ body: jevAnswer })
    const judge = createJevJudge({
      apiKey: 'test-key',
      route: 'typesafe',
      http: { fetch, ...fast },
    })
    const d = await judge.judge(request)
    expect(calls[0]!.url).toBe(JEV_TYPESAFE_URL)
    expect(calls[0]!.headers['Authorization']).toBe('Bearer test-key')
    expect(calls[0]!.body.model).toBe('jev-1.14.0')
    expect(calls[0]!.body.state.proposal).toEqual({
      name: 'charge',
      definition: 'A payment taken from a card',
      product: 'Stripe Payments',
      verb: 'create',
    })
    expect(calls[0]!.body.questions.match.type).toBe('choice')
    expect(Object.keys(calls[0]!.body.questions.match.criteria)).toEqual(['c1', 'c2', 'c3', 'none'])
    expect(d).toMatchObject({ verdict: 'same', candidateId: 'Invoice', probability: 0.85 })
    expect(d.usage.costUsd).toBeCloseTo((500 * 0.042) / 1e6, 12)
  })

  it('noul mode asks same_c1..same_ck and reads P(yes)', async () => {
    const { fetch, calls } = stubFetch({
      body: {
        answers: {
          same_c1: { type: 'noul', noul: 0.1 },
          same_c2: { type: 'noul', noul: 0.2 },
          same_c3: { type: 'noul', noul: 0.05 },
        },
        usage: { input_tokens: 10 },
      },
    })
    const d = await createJevJudge({
      apiKey: 'k',
      route: 'typesafe',
      mode: 'noul',
      http: { fetch, ...fast },
    }).judge(request)
    expect(Object.keys(calls[0]!.body.questions)).toEqual(['same_c1', 'same_c2', 'same_c3'])
    expect(d).toMatchObject({ verdict: 'none', probability: 0.8 })
  })

  it('the gateway route uses AI_GATEWAY_API_KEY and its billed cost', async () => {
    const { fetch, calls } = stubFetch({
      body: {
        ...jevAnswer,
        provider_metadata: { gateway: { cost: '0.0001', marketCost: '0.00002' } },
      },
    })
    const t = jevTransport({ env: { AI_GATEWAY_API_KEY: 'gw-key' }, http: { fetch, ...fast } })
    expect(t.backend).toBe('jev-gateway')
    const d = await createDecisionJudge({ transport: t }).judge(request)
    expect(calls[0]!.url).toBe(JEV_GATEWAY_URL)
    expect(calls[0]!.body.model).toBe('typesafe-ai/jev')
    expect(d.usage.costUsd).toBe(0.00002)
  })

  it('retries 429 but not a 400', async () => {
    const retry = stubFetch({ status: 429, body: 'slow down' }, { body: jevAnswer })
    await createJevJudge({
      apiKey: 'k',
      route: 'typesafe',
      http: { fetch: retry.fetch, ...fast },
    }).judge(request)
    expect(retry.calls).toHaveLength(2)
    const bad = stubFetch({
      status: 400,
      body: { message: 'too many options', error_type: 'invalid_request' },
    })
    await expect(
      createJevJudge({ apiKey: 'k', route: 'typesafe', http: { fetch: bad.fetch, ...fast } }).judge(
        request
      )
    ).rejects.toThrow(/400/)
    expect(bad.calls).toHaveLength(1)
  })

  it('fails at construction with no key, naming the env vars', () => {
    expect(() => jevTransport({ env: {} })).toThrow(/TYPESAFE_API_KEY.*AI_GATEWAY_API_KEY/)
  })
})

describe('OpenAI Decisions', () => {
  it('posts questions as an array (choice / predicate) and reads answers by name', async () => {
    const { fetch, calls } = stubFetch({
      body: {
        model: 'gpt-6-luna',
        answers: [
          {
            type: 'choice',
            name: 'match',
            choice: 'c3',
            confidence: 0.7,
            probabilities: [
              { value: 'c1', probability: 0.1 },
              { value: 'c3', probability: 0.75 },
              { value: 'none', probability: 0.15 },
            ],
          },
        ],
        usage: { input_tokens: 2000, output_tokens: 0 },
      },
    })
    const d = await createOpenAIDecisionsJudge({
      apiKey: 'sk-test',
      http: { fetch, ...fast },
    }).judge(request)
    expect(calls[0]!.url).toBe('https://api.openai.com/v1/decisions')
    expect(calls[0]!.body.model).toBe('gpt-6-luna')
    expect(typeof calls[0]!.body.input).toBe('string')
    expect(calls[0]!.body.questions[0]).toMatchObject({ type: 'choice', name: 'match' })
    expect(calls[0]!.body.questions[0].choices.map((c: { value: string }) => c.value)).toEqual([
      'c1',
      'c2',
      'c3',
      'none',
    ])
    expect(d).toMatchObject({ verdict: 'same', candidateId: 'Refund', probability: 0.75 })
    expect(d.usage.costUsd).toBeCloseTo(0.0002, 10)
  })

  it('noul mode sends predicates; a refusal is unsure', async () => {
    const { fetch, calls } = stubFetch({
      body: {
        answers: [
          { type: 'predicate', name: 'same_c1', probability: 0.9 },
          { type: 'refusal', name: 'same_c2' },
        ],
        usage: { input_tokens: 1 },
      },
    })
    const d = await createOpenAIDecisionsJudge({
      apiKey: 'k',
      mode: 'noul',
      http: { fetch, ...fast },
    }).judge(request)
    expect(calls[0]!.body.questions.map((q: { type: string }) => q.type)).toEqual([
      'predicate',
      'predicate',
      'predicate',
    ])
    expect(d).toMatchObject({ verdict: 'same', candidateId: 'Payment' })
  })

  it('needs OPENAI_API_KEY', () => {
    expect(() => createOpenAIDecisionsJudge({ env: {} })).toThrow(/OPENAI_API_KEY/)
  })
})

describe('Gemini Decisions API', () => {
  it('posts to /v1beta/decisions with the AI Studio key and reads choice probabilities', async () => {
    const { fetch, calls } = stubFetch({
      body: {
        answers: {
          match: {
            choice: 'none',
            confidence: 0.6,
            probabilities: { c1: 0.2, c2: 0.1, c3: 0.1, none: 0.6 },
          },
        },
        usage: { total_input_tokens: 800, total_output_tokens: 0 },
      },
    })
    const d = await createGeminiDecisionsJudge({ apiKey: 'g-key', http: { fetch, ...fast } }).judge(
      request
    )
    expect(calls[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions')
    expect(calls[0]!.headers['x-goog-api-key']).toBe('g-key')
    expect(calls[0]!.body.model).toBe('gemini-decision-1')
    expect(calls[0]!.body.questions.match.criteria.none).toBeTruthy()
    expect(d).toMatchObject({ verdict: 'none', probability: 0.6, usage: { inputTokens: 800 } })
  })
})

describe('Cloudflare', () => {
  const env = { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_API_TOKEN: 'cf-token' }

  it('Clef: posts to the account run URL and unwraps the result envelope', async () => {
    const { fetch, calls } = stubFetch({
      body: {
        success: true,
        result: {
          answers: {
            match: {
              type: 'choice',
              choice: 'c1',
              confidence: 0.9,
              probabilities: { c1: 0.92, none: 0.08 },
            },
          },
          usage: { input_tokens: 300, output_tokens: 0 },
        },
      },
    })
    const d = await createClefJudge({ env, http: { fetch, ...fast } }).judge(request)
    expect(calls[0]!.url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acct/ai/run/@cf/cloudflare/clef-flash'
    )
    expect(calls[0]!.headers['Authorization']).toBe('Bearer cf-token')
    expect(calls[0]!.body.model).toBe('clef-flash')
    expect(d).toMatchObject({ verdict: 'same', candidateId: 'Payment', probability: 0.92 })
  })

  it('the reranker baseline: sigmoid of the top score against a threshold', async () => {
    const { fetch, calls } = stubFetch({
      success: true,
      body: {
        success: true,
        result: {
          response: [
            { id: 2, score: 2.0 },
            { id: 0, score: -1 },
            { id: 1, score: -3 },
          ],
        },
      },
    } as never)
    const d = await createCloudflareRerankJudge({ env, http: { fetch, ...fast } }).judge(request)
    expect(calls[0]!.body.contexts).toHaveLength(3)
    expect(d).toMatchObject({
      verdict: 'same',
      candidateId: 'Refund',
      probabilitySource: 'derived',
    })
    expect(d.probability).toBeCloseTo(1 / (1 + Math.exp(-2)), 6)

    const low = stubFetch({ body: { success: true, result: { response: [{ id: 0, score: -2 }] } } })
    expect(
      (
        await createCloudflareRerankJudge({ env, http: { fetch: low.fetch, ...fast } }).judge(
          request
        )
      ).verdict
    ).toBe('none')
  })

  it('needs both CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN', () => {
    expect(() => createClefJudge({ env: { CLOUDFLARE_ACCOUNT_ID: 'a' } })).toThrow(
      /CLOUDFLARE_API_TOKEN/
    )
  })
})

describe('Gemini structured-output judge', () => {
  const answer = (
    obj: unknown,
    usage = { promptTokenCount: 900, candidatesTokenCount: 60, thoughtsTokenCount: 0 }
  ) => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP' }],
    usageMetadata: usage,
    modelVersion: DEFAULT_GEMINI_JUDGE_MODEL,
  })

  it('sends a JSON schema whose candidate is an enum of the keys shown, at temperature 0', async () => {
    const { fetch, calls } = stubFetch({
      body: answer({
        reason: 'Both are a card payment taken.',
        verdict: 'same',
        candidate: 'c1',
        confidence: 0.85,
        fields: ['proposal.definition'],
      }),
    })
    const d = await createGeminiJudge({ apiKey: 'g', http: { fetch, ...fast } }).judge(request)
    const body = calls[0]!.body
    expect(calls[0]!.url).toContain(`/models/${DEFAULT_GEMINI_JUDGE_MODEL}:generateContent`)
    expect(body.generationConfig).toMatchObject({
      temperature: 0,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingLevel: 'minimal' },
    })
    expect(body.generationConfig.responseJsonSchema.properties.candidate.enum).toEqual([
      'c1',
      'c2',
      'c3',
      'none',
    ])
    expect(body.generationConfig.responseJsonSchema.$schema).toBeUndefined()
    expect(d).toMatchObject({
      verdict: 'same',
      candidateId: 'Payment',
      probability: 0.85,
      probabilitySource: 'self-reported',
    })
    expect(d.usage.costUsd).toBeCloseTo((900 * 0.25 + 60 * 1.5) / 1e6, 12)
  })

  it('no schema description carries an example (they get copied)', async () => {
    const { fetch, calls } = stubFetch({
      body: answer({
        reason: 'r',
        verdict: 'none',
        candidate: 'none',
        confidence: 0.7,
        fields: [],
      }),
    })
    await createGeminiJudge({ apiKey: 'g', http: { fetch, ...fast } }).judge(request)
    const text = JSON.stringify(calls[0]!.body.generationConfig.responseJsonSchema)
    expect(text).not.toMatch(/e\.g\.|for example|such as|"example/i)
  })

  it('a same with candidate none, or an unparseable answer, is unsure', async () => {
    const a = stubFetch({
      body: answer({
        reason: 'r',
        verdict: 'same',
        candidate: 'none',
        confidence: 0.9,
        fields: [],
      }),
    })
    expect(
      (await createGeminiJudge({ apiKey: 'g', http: { fetch: a.fetch, ...fast } }).judge(request))
        .verdict
    ).toBe('unsure')
    const b = stubFetch({ body: { candidates: [{ content: { parts: [{ text: 'not json' }] } }] } })
    expect(
      (await createGeminiJudge({ apiKey: 'g', http: { fetch: b.fetch, ...fast } }).judge(request))
        .verdict
    ).toBe('unsure')
  })

  it('counts thinking tokens as output', async () => {
    const { fetch } = stubFetch({
      body: answer(
        { reason: 'r', verdict: 'none', candidate: 'none', confidence: 0.7, fields: [] },
        { promptTokenCount: 1000, candidatesTokenCount: 50, thoughtsTokenCount: 450 }
      ),
    })
    const d = await createGeminiJudge({
      apiKey: 'g',
      model: 'gemini-3.1-pro-preview',
      http: { fetch, ...fast },
    }).judge(request)
    expect(d.usage).toMatchObject({ inputTokens: 1000, outputTokens: 500 })
    expect(d.usage.costUsd).toBeCloseTo((1000 * 2 + 500 * 12) / 1e6, 12)
  })
})

describe('wrappers', () => {
  it('withJudgeBudget refuses a call that would pass the ceiling', async () => {
    const budget = new JudgeBudget(0.25)
    const stub = createStubJudge(() => ({ verdict: 'none' }), { costUsd: 0.1 })
    const judge = withJudgeBudget(stub, budget)
    await judge.judge(request)
    await judge.judge(request)
    await expect(judge.judge(request)).rejects.toBeInstanceOf(JudgeBudgetExceeded)
    expect(stub.calls).toHaveLength(2)
    expect(budget.spentUsd).toBeCloseTo(0.2)
    expect(budget.refused).toBe(1)
  })

  it('withJudgeCache answers a repeated request without calling the judge', async () => {
    const stub = createStubJudge(() => ({ verdict: 'same', candidateId: 'Payment' }))
    const map = new Map<string, JudgeDecision>()
    const judge = withJudgeCache(stub, {
      get: (k) => map.get(k),
      set: (k, v) => void map.set(k, v),
    })
    const a = await judge.judge(request)
    const b = await judge.judge(request)
    expect(stub.calls).toHaveLength(1)
    expect(b).toMatchObject({ verdict: a.verdict, candidateId: 'Payment', cached: true })
    await judge.judge({ ...request, candidates: request.candidates.slice(0, 2) })
    expect(stub.calls).toHaveLength(2)
  })

  it('createCascadeJudge asks the stronger judge only below the band', async () => {
    const cheap = createStubJudge((r) =>
      r.proposal.name === 'charge'
        ? { verdict: 'same', candidateId: 'Payment', probability: 0.95 }
        : { verdict: 'none', probability: 0.55 }
    )
    const strong = createStubJudge(() => ({
      verdict: 'same',
      candidateId: 'Refund',
      probability: 0.9,
    }))
    const judge = createCascadeJudge(cheap, strong, { escalateBelow: 0.8 })
    expect((await judge.judge(request)).candidateId).toBe('Payment')
    expect(strong.calls).toHaveLength(0)
    const d = await judge.judge({ ...request, proposal: { name: 'reversal' } })
    expect(strong.calls).toHaveLength(1)
    expect(d).toMatchObject({ verdict: 'same', candidateId: 'Refund' })
  })

  it('mapPool keeps order and isolates a failing item', async () => {
    const out = await mapPool([1, 2, 3, 4], 2, async (n) => {
      if (n === 3) throw new Error('boom')
      return n * 10
    })
    expect(out.map((r) => (r.ok ? r.value : 'err'))).toEqual([10, 20, 'err', 40])
  })
})

describe('closed choice (request.question.kind = choice)', () => {
  const verbs: JudgeRequest = {
    noun: 'Verb',
    proposal: {
      name: 'getBalance',
      definition: 'Returns the balance of an account',
      context: { noun: 'Account' },
    },
    candidates: [
      {
        id: 'get',
        name: 'get',
        definition: 'Read one record by its key',
        context: { covers: 'fetch, lookup' },
        rank: 1,
        score: 0,
      },
      { id: 'list', name: 'list', definition: 'Read many records', rank: 2, score: 0 },
    ],
    question: { kind: 'choice', noneLabel: 'No verb on the list covers this operation.' },
  }

  it('asks which option covers the proposal, keyed by the option ids, with covered wordings', () => {
    const [q] = decisionQuestions(verbs, 'choice')
    expect(q).toMatchObject({ type: 'choice' })
    const options = (q as { options: Record<string, string> }).options
    expect(Object.keys(options)).toEqual(['get', 'list', NONE_OPTION])
    expect(options['get']).toBe('Read one record by its key Also covers: fetch, lookup.')
    expect(options[NONE_OPTION]).toBe('No verb on the list covers this operation.')
    expect(q!.instructions).toMatch(/covers/)
    // The coarse-list question, not "is it the same thing": narrower is not a reason for none.
    expect(q!.instructions).not.toMatch(/narrower or merely related .* is not the same/)
  })

  it('reads the answer by option id, and refuses more options than the backend takes', async () => {
    const decide = vi.fn(async () => ({
      answers: {
        match: {
          type: 'choice' as const,
          choice: 'get',
          probabilities: { get: 0.8, list: 0.1, none: 0.1 },
        },
      },
      usage: { inputTokens: 100, outputTokens: 0 },
      model: 'fake-1',
      latencyMs: 1,
    }))
    const judge = createDecisionJudge({ transport: fakeTransport(decide) })
    const d = await judge.judge(verbs)
    expect(d).toMatchObject({ verdict: 'same', candidateId: 'get', probability: 0.8 })
    expect(d.probabilities).toEqual({ get: 0.8, list: 0.1, none: 0.1 })
    const state = (decide.mock.calls[0] as unknown[])[0] as Record<string, unknown>
    expect(Object.keys(state['options'] as object)).toEqual(['get', 'list'])

    const small = createDecisionJudge({ transport: { ...fakeTransport(decide), maxOptions: 2 } })
    await expect(small.judge(verbs)).rejects.toThrow(/at most 2 options/)
  })
})
