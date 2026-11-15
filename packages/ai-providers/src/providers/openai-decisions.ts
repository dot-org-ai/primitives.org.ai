/**
 * OpenAI's Decisions API: a small model chooses among developer-defined
 * answers and returns probabilities, with no generated text.
 *
 * Facts from OpenAI's developer docs (checked 2026-11-15):
 * - limited preview at DevDay 2026-09-29; beta 2026-10-06; generally
 *   available 2026-10-22 with `gpt-6-luna`, "the only currently supported
 *   model" (https://developers.openai.com/api/docs/changelog.md,
 *   https://developers.openai.com/api/docs/guides/decisions.md)
 * - `POST https://api.openai.com/v1/decisions`, `Authorization: Bearer $OPENAI_API_KEY`;
 *   body `{ model, input, questions: [...] }`; question types `predicate`
 *   (yes/no), `choice` (2-255 `choices: [{ value, description }]`) and
 *   `score`; 1-400 questions; `input` a string or messages
 *   (https://developers.openai.com/api/reference/resources/decisions/methods/create/index.md)
 * - response `answers` is an array in question order, keyed by `name`:
 *   predicate `{ probability }`, choice `{ choice, confidence, probabilities:
 *   [{ value, probability }] }`, or `{ type: "refusal" }`; usage `input_tokens`
 * - price: $0.10 per 1M uncached input tokens; output free
 *
 * Not confirmed: rate limits specific to /v1/decisions, error body format,
 * any calibration claim (OpenAI makes none). The Vercel AI Gateway serves the
 * same shape at `https://ai-gateway.vercel.sh/v1/decisions` (model
 * `openai/gpt-6-luna-decisions`, or `typesafe-ai/jev`), key AI_GATEWAY_API_KEY.
 *
 * @packageDocumentation
 */

import {
  createDecisionJudge,
  postJson,
  type DecisionAnswer,
  type DecisionMode,
  type DecisionQuestion,
  type DecisionResponse,
  type DecisionTransport,
  type Judge,
  type PostJsonOptions,
} from '../judge.js'

export const OPENAI_API_KEY_ENV = 'OPENAI_API_KEY'
export const OPENAI_DECISIONS_URL = 'https://api.openai.com/v1/decisions'
export const GATEWAY_DECISIONS_URL = 'https://ai-gateway.vercel.sh/v1/decisions'
export const DEFAULT_OPENAI_DECISIONS_MODEL = 'gpt-6-luna'
export const GATEWAY_OPENAI_DECISIONS_MODEL = 'openai/gpt-6-luna-decisions'
export const OPENAI_DECISIONS_USD_PER_M_INPUT = 0.1
export const OPENAI_DECISIONS_MAX_QUESTIONS = 400

export interface OpenAIDecisionsOptions {
  /** `openai` (OPENAI_API_KEY) or `gateway` (AI_GATEWAY_API_KEY). Default `openai`. */
  route?: 'openai' | 'gateway'
  apiKey?: string
  model?: string
  url?: string
  /** Price per 1M input tokens (default $0.10; set for a gateway model priced otherwise). */
  usdPerMInput?: number
  env?: Record<string, string | undefined>
  http?: PostJsonOptions
}

interface WireAnswer {
  type?: string
  name?: string
  probability?: number
  choice?: string | boolean
  confidence?: number
  probabilities?: Array<{ value: string | boolean; probability: number }>
}

interface WireResponse {
  model?: string
  answers?: WireAnswer[]
  usage?: { input_tokens?: number; output_tokens?: number }
}

function wireQuestion(q: DecisionQuestion): Record<string, unknown> {
  return q.type === 'choice'
    ? {
        type: 'choice',
        name: q.id,
        instructions: q.instructions,
        choices: Object.entries(q.options).map(([value, description]) => ({ value, description })),
      }
    : { type: 'predicate', name: q.id, instructions: q.instructions }
}

function readAnswer(a: WireAnswer): DecisionAnswer {
  if (a.type === 'predicate') return { type: 'noul', probability: Number(a.probability) }
  if (a.type === 'choice') {
    const probabilities: Record<string, number> = {}
    for (const p of a.probabilities ?? []) probabilities[String(p.value)] = p.probability
    return {
      type: 'choice',
      choice: String(a.choice),
      probabilities,
      ...(a.confidence !== undefined ? { confidence: a.confidence } : {}),
    }
  }
  return { type: 'refusal' }
}

/** OpenAI's Decisions wire format as a {@link DecisionTransport}. */
export function openaiDecisionsTransport(options: OpenAIDecisionsOptions = {}): DecisionTransport {
  const env = options.env ?? (typeof process !== 'undefined' ? process.env : {})
  const route = options.route ?? 'openai'
  const keyEnv = route === 'openai' ? OPENAI_API_KEY_ENV : 'AI_GATEWAY_API_KEY'
  const apiKey = options.apiKey ?? env[keyEnv]?.trim()
  if (!apiKey) throw new Error(`No key for the Decisions API: set ${keyEnv}`)
  const model =
    options.model ?? (route === 'openai' ? DEFAULT_OPENAI_DECISIONS_MODEL : GATEWAY_OPENAI_DECISIONS_MODEL)
  const url = options.url ?? (route === 'openai' ? OPENAI_DECISIONS_URL : GATEWAY_DECISIONS_URL)
  return {
    backend: route === 'openai' ? 'openai-decisions' : 'gateway-decisions',
    model,
    usdPerMInput: options.usdPerMInput ?? OPENAI_DECISIONS_USD_PER_M_INPUT,
    maxQuestions: OPENAI_DECISIONS_MAX_QUESTIONS,
    async decide(state, questions): Promise<DecisionResponse> {
      const { json, latencyMs } = await postJson<WireResponse>(
        url,
        { Authorization: `Bearer ${apiKey}` },
        { model, input: JSON.stringify(state), questions: questions.map(wireQuestion) },
        options.http
      )
      const answers: Record<string, DecisionAnswer> = {}
      for (const a of json.answers ?? []) if (a.name) answers[a.name] = readAnswer(a)
      return {
        answers,
        usage: { inputTokens: json.usage?.input_tokens ?? 0, outputTokens: json.usage?.output_tokens ?? 0 },
        model: json.model ?? model,
        latencyMs,
      }
    },
  }
}

/** A find-or-create judge on OpenAI's Decisions API. */
export function createOpenAIDecisionsJudge(
  options: OpenAIDecisionsOptions & { mode?: DecisionMode } = {}
): Judge {
  const { mode, ...transport } = options
  return createDecisionJudge({ transport: openaiDecisionsTransport(transport), mode: mode ?? 'choice' })
}
