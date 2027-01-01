/** A result that a provider stopped at the limit of output tokens fails, with what there is. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { anthropicAdapter, configureAnthropic } from '../src/batch/anthropic.js'
import { bedrockFlexAdapter, configureAWSBedrock } from '../src/batch/bedrock.js'
import { cloudflareAdapter, configureCloudflare } from '../src/batch/cloudflare.js'
import { configureGoogleGenAI, googleFlexAdapter } from '../src/batch/google.js'
import { configureOpenAI, openaiAdapter, openaiFlexAdapter } from '../src/batch/openai.js'
import type { BatchResult } from '../src/batch-queue.js'

const item = { id: '1', prompt: 'Hi', status: 'pending' as const }
const text = 'Once upon'
const openaiUsage = { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 }
const claudeUsage = { input_tokens: 1, output_tokens: 2 }

const chat = (finish_reason: string) => ({
  choices: [{ message: { content: text }, finish_reason }],
  usage: openaiUsage,
})
const claude = (stop_reason: string) => ({
  content: [{ type: 'text', text }],
  stop_reason,
  usage: claudeUsage,
})
const fetch = vi.fn<typeof globalThis.fetch>()

/** Answer the requests in turn */
const answers = (...bodies: unknown[]) => {
  for (const body of bodies) {
    fetch.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 200 }))
  }
}

beforeEach(() => {
  fetch.mockReset()
  vi.stubGlobal('fetch', fetch)
  configureOpenAI({ apiKey: 'test' })
  configureAnthropic({ apiKey: 'test' })
  configureGoogleGenAI({ apiKey: 'test' })
  configureCloudflare({ accountId: 'a', gatewayId: 'g', apiToken: 'test' })
  configureAWSBedrock({
    region: 'us-east-1',
    s3Bucket: 'b',
    accessKeyId: 'test',
    secretAccessKey: 'test',
  })
})
afterEach(() => vi.unstubAllGlobals())

const bedrock = (model: string) => () => bedrockFlexAdapter.submitFlex([item], { model })
const cases: Array<
  [string, string, string, (end: string) => unknown[], () => Promise<BatchResult[]>]
> = [
  [
    'OpenAI batch',
    'length',
    'stop',
    (end) => [
      {
        id: 'b',
        status: 'completed',
        output_file_id: 'f',
        request_counts: { total: 1, completed: 1, failed: 0 },
      },
      { custom_id: '1', response: { status_code: 200, body: chat(end) }, error: null },
    ],
    () => openaiAdapter.getResults('b'),
  ],
  [
    'OpenAI flex',
    'length',
    'stop',
    (end) => [chat(end)],
    () => openaiFlexAdapter.submitFlex([item], { model: 'gpt-4o' }),
  ],
  [
    'Anthropic batch',
    'max_tokens',
    'end_turn',
    (end) => [
      ...[1, 2].map(() => ({
        id: 'b',
        processing_status: 'ended',
        results_url: 'https://example.com/results',
        request_counts: { processing: 0, succeeded: 1, errored: 0, canceled: 0, expired: 0 },
      })),
      { custom_id: '1', result: { type: 'succeeded', message: claude(end) } },
    ],
    () => anthropicAdapter.getResults('b'),
  ],
  [
    'Google',
    'MAX_TOKENS',
    'STOP',
    (finishReason) => [{ candidates: [{ content: { parts: [{ text }] }, finishReason }] }],
    () => googleFlexAdapter.submitFlex([item], { model: 'gemini-2.5-flash' }),
  ],
  [
    'Cloudflare to OpenAI',
    'length',
    'stop',
    (end) => [chat(end)],
    async () => (await cloudflareAdapter.submit([item], { model: 'gpt-4o' } as never)).completion,
  ],
  [
    'Cloudflare to Anthropic',
    'max_tokens',
    'end_turn',
    (stop_reason) => [{ content: [{ text }], stop_reason }],
    async () => (await cloudflareAdapter.submit([item], { model: 'claude-x' } as never)).completion,
  ],
  [
    'Bedrock Claude with a full context window',
    'model_context_window_exceeded',
    'end_turn',
    (end) => [claude(end)],
    bedrock('anthropic.claude'),
  ],
  ['Bedrock Claude', 'max_tokens', 'end_turn', (end) => [claude(end)], bedrock('anthropic.claude')],
  [
    'Bedrock Titan',
    'LENGTH',
    'FINISHED',
    (completionReason) => [{ results: [{ outputText: text, tokenCount: 2, completionReason }] }],
    bedrock('amazon.titan'),
  ],
  [
    'Bedrock Nova',
    'max_tokens',
    'end_turn',
    (stopReason) => [{ output: { message: { content: [{ text }] } }, stopReason }],
    bedrock('amazon.nova'),
  ],
  [
    'Bedrock Llama',
    'length',
    'stop',
    (stop_reason) => [{ generation: text, stop_reason }],
    bedrock('meta.llama'),
  ],
  [
    'Bedrock Mistral',
    'length',
    'stop',
    (stop_reason) => [{ outputs: [{ text, stop_reason }] }],
    bedrock('mistral.mistral-large'),
  ],
  [
    'Bedrock Mistral with choices',
    'length',
    'stop',
    (stop_reason) => [{ choices: [{ message: { content: text }, stop_reason }] }],
    bedrock('mistral.mistral-large'),
  ],
]

it.each(cases)('%s', async (_name, cut, whole, bodies, results) => {
  answers(...bodies(whole))
  expect(await results()).toMatchObject([{ status: 'completed', result: text }])
  answers(...bodies(cut))
  expect(await results()).toMatchObject([
    { status: 'failed', result: text, error: expect.stringContaining('cut off') },
  ])
})

/** The text in parts, as each API has them, with the thinking of the model between them */
const [start, end] = ['Once ', 'upon']
const typed = [
  { type: 'thinking', thinking: 'Hm' },
  { type: 'text', text: start },
  { type: 'redacted_thinking', data: 'x' },
  { type: 'text', text: end },
]
const nova = [
  { reasoningContent: { reasoningText: { text: 'Hm' } } },
  { text: start },
  { text: end },
]
const inParts: Record<string, unknown[]> = {
  'OpenAI batch': typed,
  'OpenAI flex': typed,
  'Anthropic batch': typed,
  Google: [{ text: 'Hm', thought: true }, { text: start }, { text: end }],
  'Cloudflare to OpenAI': typed,
  'Cloudflare to Anthropic': typed,
  'Bedrock Claude': typed,
  'Bedrock Nova': nova,
  'Bedrock Mistral with choices': typed,
}
it.each(cases.filter(([name]) => inParts[name]))(
  '%s joins the parts of the text, without the thinking',
  async (name, _cut, whole, bodies, results) => {
    const withParts = JSON.parse(JSON.stringify(bodies(whole)), (key, value) =>
      (key === 'content' && !value.parts) || key === 'parts' ? inParts[name] : value
    )
    answers(...withParts)
    expect(await results()).toMatchObject([{ status: 'completed', result: text }])
  }
)

it('joins the parts of an answer from Converse', async () => {
  answers({ output: { message: { content: nova } }, stopReason: 'end_turn' })
  expect(await bedrock('openai.gpt-oss-120b-1:0')()).toMatchObject([{ result: text }])
})

/** How each provider says that the text is no answer of the model, or not all of it */
const blocks: Record<string, string[]> = {
  'OpenAI batch': ['content_filter'],
  'OpenAI flex': ['content_filter'],
  'Anthropic batch': ['refusal'],
  Google: ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'],
  'Cloudflare to OpenAI': ['content_filter'],
  'Cloudflare to Anthropic': ['refusal'],
  'Bedrock Claude': ['refusal', 'guardrail_intervened'],
  'Bedrock Titan': ['CONTENT_FILTERED'],
  'Bedrock Nova': ['content_filtered', 'guardrail_intervened'],
  'Bedrock Llama': ['guardrail_intervened'],
  'Bedrock Mistral': ['guardrail_intervened'],
}
const blockedMessage = (end: string) =>
  `The answer was blocked${
    end === 'guardrail_intervened' ? ' or changed by a guardrail' : ''
  } (it stopped with '${end}')`
it.each(
  cases.flatMap((each) => (blocks[each[0]] ?? []).map((end) => [each[0], end, each] as const))
)('%s fails with a text that stopped with %s', async (_name, end, [, , , bodies, results]) => {
  answers(...bodies(end))
  expect(await results()).toMatchObject([
    { status: 'failed', result: text, error: blockedMessage(end) },
  ])
})

it.each([
  ['Bedrock Nova', 'malformed_model_output'],
  ['Google', 'MALFORMED_FUNCTION_CALL'],
])('%s fails with a text that stopped with %s', async (name, end) => {
  const [, , , bodies, results] = cases.find(([each]) => each === name)!
  answers(...bodies(end))
  const error = `The model gave a malformed answer (it stopped with '${end}')`
  expect(await results()).toMatchObject([{ status: 'failed', result: text, error }])
})

it('fails when a guardrail of Bedrock put its text in the place of the answer', async () => {
  const body = { ...claude('end_turn'), 'amazon-bedrock-guardrailAction': 'INTERVENED' }
  answers(body, { ...body, 'amazon-bedrock-guardrailAction': 'NONE' })
  expect(await bedrock('anthropic.claude')()).toMatchObject([
    { status: 'failed', error: blockedMessage('guardrail_intervened') },
  ])
  expect(await bedrock('anthropic.claude')()).toMatchObject([{ status: 'completed' }])
})

/** What a guardrail did to two values, as AWS tells it in its trace */
const traceOf = (first: string, second: string) => ({
  guardrail: {
    outputAssessments: {
      g: [
        {
          sensitiveInformationPolicy: {
            piiEntities: [
              { type: 'NAME', match: '"action":"BLOCKED"', action: first },
              { type: 'PIN', match: '1', action: second },
            ],
          },
        },
      ],
    },
  },
})
const converse = (more: object) => ({
  output: { message: { content: [{ text }] } },
  stopReason: 'guardrail_intervened',
  ...more,
})
const invoked = (trace: object) => ({
  ...claude('end_turn'),
  'amazon-bedrock-guardrailAction': 'INTERVENED',
  'amazon-bedrock-trace': trace,
})
it.each([
  ['amazon.nova', (trace: object) => converse({ trace })],
  ['anthropic.claude', invoked],
])('takes an answer of %s in which a guardrail only masked values', async (model, body) => {
  answers(
    body(traceOf('ANONYMIZED', 'ANONYMIZED')),
    body(traceOf('ANONYMIZED', 'NONE')),
    body(traceOf('ANONYMIZED', 'BLOCKED')),
    body(traceOf('NONE', 'NONE')),
    body({})
  )
  const completed = { status: 'completed', result: text }
  const failed = { status: 'failed', result: text, error: blockedMessage('guardrail_intervened') }
  for (const expected of [completed, completed, failed, failed, failed]) {
    expect(await bedrock(model)()).toMatchObject([expected])
  }
})

it('fails with a masked answer that is not complete', async () => {
  answers({ ...invoked(traceOf('ANONYMIZED', 'ANONYMIZED')), stop_reason: 'max_tokens' })
  expect(await bedrock('anthropic.claude')()).toMatchObject([
    { status: 'failed', cutOff: 'length' },
  ])
})

it('tells why Google blocked the prompt', async () => {
  answers({ promptFeedback: { blockReason: 'SAFETY' } })
  expect(await googleFlexAdapter.submitFlex([item], { model: 'gemini-2.5-flash' })).toMatchObject([
    { status: 'failed', error: "The answer was blocked (it stopped with 'SAFETY')" },
  ])
})

/** The same answer, with this in the place of the text */
const without = (body: unknown, value: unknown) =>
  JSON.parse(JSON.stringify(body), (_key, each) => (each === text ? value : each))

// Llama gives only a text and a reason, so without the text its form is unknown
it.each(cases.filter(([name]) => name !== 'Bedrock Llama'))(
  '%s with nothing to say',
  async (_name, _cut, whole, bodies, results) => {
    for (const nothing of ['', undefined]) {
      answers(...without(bodies(whole), nothing))
      expect(await results()).toMatchObject([{ status: 'completed', result: '' }])
    }
    // Not a normal end
    for (const nothing of ['', undefined]) {
      answers(...without(bodies('content_filter'), nothing))
      expect(await results()).toMatchObject([
        {
          status: 'failed',
          error: "The answer was blocked (it stopped with 'content_filter')",
        },
      ])
    }
  }
)

it.each(['anthropic.claude', 'meta.llama', 'mistral.mistral-large'])(
  'fails an answer of a form that is not known: %s',
  async (model) => {
    answers({ message: { content: text }, stop_reason: 'stop' })
    const [result] = await bedrock(model)()
    expect(result).toMatchObject({ status: 'failed', error: expect.stringMatching(/no answer/) })
  }
)

it('has the parts of an answer that are empty in Claude and Gemini', async () => {
  answers({ content: [], stop_reason: 'end_turn', usage: claudeUsage })
  expect(await bedrock('anthropic.claude')()).toMatchObject([{ status: 'completed', result: '' }])
  answers({ candidates: [{ content: { role: 'model' }, finishReason: 'STOP' }] })
  const gemini = await googleFlexAdapter.submitFlex([item], { model: 'gemini-2.5-flash' })
  expect(gemini).toMatchObject([{ status: 'completed', result: '' }])
})

it.each([
  ['FINISHED', 'completed'],
  ['STOP_CRITERIA_MET', 'completed'],
  [undefined, 'completed'],
  ['CONTENT_FILTERED', 'failed'],
  ['RAG_QUERY_WHEN_RAG_DISABLED', 'failed'],
])('an empty text of Titan that ends with %s is %s', async (completionReason, status) => {
  answers({ results: [{ outputText: '', tokenCount: 0, completionReason }] })
  expect(await bedrock('amazon.titan')()).toMatchObject([{ status, result: '' }])
})

it('reads the text of Nova after its reasoning, and its usage', async () => {
  answers({
    output: { message: { content: [{ reasoningContent: {} }, { text }] } },
    stopReason: 'end_turn',
    usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
  })
  expect(await bedrock('amazon.nova')()).toMatchObject([
    { result: text, usage: { promptTokens: 1, completionTokens: 2, totalTokens: 3 } },
  ])
})

it('fails an empty answer when there is a schema', async () => {
  const withSchema = { ...item, schema: { a: 'A' } }
  answers(...without([chat('stop')], ''))
  expect(await openaiFlexAdapter.submitFlex([withSchema], { model: 'gpt-4o' })).toMatchObject([
    { status: 'failed', error: expect.stringContaining('no answer') },
  ])
})

it.each(['OpenAI batch', 'OpenAI flex', 'Cloudflare to OpenAI'])(
  '%s gives the text of a refusal',
  async (name) => {
    const [, , , bodies, results] = cases.find(([each]) => each === name)!
    const message = { content: null, refusal: 'I cannot help with that' }
    const refused = JSON.parse(JSON.stringify(bodies('stop')), (key, value) =>
      key === 'message' ? message : value
    )
    answers(...refused)
    expect(await results()).toMatchObject([
      { status: 'failed', error: 'The model refused: I cannot help with that' },
    ])
  }
)

it('leaves the limit to Google when there is none, and sends the one that there is', async () => {
  const done = { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }
  answers(done, done)
  const limited = { ...item, options: { maxTokens: 9 } }
  await googleFlexAdapter.submitFlex([item], { model: 'gemini-2.5-flash' })
  await googleFlexAdapter.submitFlex([limited], { model: 'gemini-2.5-flash' })
  const sent = fetch.mock.calls.map(([, init]) => JSON.parse(init!.body as string).generationConfig)
  expect(sent).toEqual([{}, { maxOutputTokens: 9 }])
})

it('sends a batch for Cloudflare without a model to Workers AI', async () => {
  answers(chat('stop'))
  const { completion } = await cloudflareAdapter.submit([item], {} as never)
  expect((await completion)[0]).toMatchObject({ status: 'completed', result: text })
  const [url, request] = fetch.mock.calls.at(-1)!
  expect(url).toBe('https://gateway.ai.cloudflare.com/v1/a/g/workers-ai/v1/chat/completions')
  expect(request!.headers).toMatchObject({ Authorization: 'Bearer test' })
  expect(JSON.parse(request!.body as string)).toMatchObject({
    model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  })
})
