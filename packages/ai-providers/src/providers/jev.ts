/**
 * Jev (TypeSafe), a "System One" decision model: typed questions (choice,
 * yes/no, score) answered with calibrated probabilities and no generated text.
 *
 * Facts (checked 2026-11-15):
 * - TypeSafe API: `POST https://api.typesafe.ai/v1/systemone`, bearer key;
 *   body `{ model, state, questions }`, questions an object keyed by our ids;
 *   choice criteria map option -> description (1-255); yes/no answers
 *   `{ noul: P(yes) }`; choice answers `{ choice, confidence, probabilities }`;
 *   usage `{ input_tokens, output_tokens }`. https://docs.typesafe.ai/api/system-one.md
 * - models: `jev-1.14.0` (from 2026-10-14), `jev-1.13.0`; `jev-latest` moves
 *   with releases. $0.042 per 1M input tokens; output free; 64k context.
 *   https://docs.typesafe.ai/models.md
 * - errors: 429 and 529 are retryable; 400 for rule violations.
 *   https://docs.typesafe.ai/api/errors.md
 * - Vercel AI Gateway route: `POST https://ai-gateway.vercel.sh/typesafe/v1/systemone`,
 *   `model: "typesafe-ai/jev"`, key `AI_GATEWAY_API_KEY`; the gateway adds
 *   `provider_metadata.gateway.{cost, marketCost}` (strings). Its 503 for an
 *   oversized request is not worth retrying. https://vercel.com/docs/ai-gateway/sdks-and-apis/typesafe
 *
 * The pattern is ported from jev-pocs/lib/jev.mjs (one POST, retry, a pool,
 * cost stats), with a timeout per attempt, per-item error isolation in the
 * pool (judge.ts mapPool) and no retry on 4xx.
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

/** Env var for the TypeSafe API. */
export const TYPESAFE_API_KEY_ENV = 'TYPESAFE_API_KEY'
/** Env var for the Vercel AI Gateway route (also used by jev-pocs). */
export const AI_GATEWAY_API_KEY_ENV = 'AI_GATEWAY_API_KEY'

export const JEV_TYPESAFE_URL = 'https://api.typesafe.ai/v1/systemone'
export const JEV_GATEWAY_URL = 'https://ai-gateway.vercel.sh/typesafe/v1/systemone'
/** Pinned model on the TypeSafe API. */
export const DEFAULT_JEV_MODEL = 'jev-1.14.0'
/** Model on the gateway route (an alias; the gateway did not accept a pinned id when jev-pocs ran). */
export const DEFAULT_JEV_GATEWAY_MODEL = 'typesafe-ai/jev'
/** List price per 1M input tokens. */
export const JEV_USD_PER_M_INPUT = 0.042
/** Kept small: requests over ~60 questions or ~2k tokens 503'd under load in jev-pocs. */
export const JEV_MAX_QUESTIONS = 60

export interface JevTransportOptions {
  /** `typesafe` (direct, TYPESAFE_API_KEY) or `gateway` (Vercel, AI_GATEWAY_API_KEY). Default: whichever key is set, typesafe first. */
  route?: 'typesafe' | 'gateway'
  apiKey?: string
  model?: string
  url?: string
  env?: Record<string, string | undefined>
  http?: PostJsonOptions
}

interface JevWireAnswer {
  type?: string
  choice?: string
  confidence?: number
  probabilities?: Record<string, number>
  noul?: number | boolean
}

interface JevWireResponse {
  model?: string
  answers?: Record<string, JevWireAnswer>
  usage?: { input_tokens?: number; output_tokens?: number }
  provider_metadata?: { gateway?: { cost?: string | number; marketCost?: string | number } }
}

/** Which Jev route and key the environment supports, or undefined. */
export function jevRouteFromEnv(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}
): { route: 'typesafe' | 'gateway'; apiKey: string } | undefined {
  const ts = env[TYPESAFE_API_KEY_ENV]?.trim()
  if (ts) return { route: 'typesafe', apiKey: ts }
  const gw = env[AI_GATEWAY_API_KEY_ENV]?.trim()
  if (gw) return { route: 'gateway', apiKey: gw }
  return undefined
}

function wireQuestions(questions: DecisionQuestion[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const q of questions) {
    out[q.id] =
      q.type === 'choice'
        ? { type: 'choice', instructions: q.instructions, criteria: q.options }
        : { type: 'noul', instructions: q.instructions }
  }
  return out
}

function readAnswer(a: JevWireAnswer | undefined): DecisionAnswer | undefined {
  if (!a) return undefined
  if (a.type === 'choice' || (a.choice !== undefined && a.probabilities)) {
    return {
      type: 'choice',
      choice: String(a.choice),
      probabilities: a.probabilities ?? {},
      ...(a.confidence !== undefined ? { confidence: a.confidence } : {}),
    }
  }
  if (a.type === 'noul' || a.noul !== undefined) {
    const p = typeof a.noul === 'boolean' ? (a.noul ? (a.confidence ?? 1) : 1 - (a.confidence ?? 1)) : Number(a.noul)
    return { type: 'noul', probability: p }
  }
  return { type: 'refusal' }
}

/** The Jev wire format as a {@link DecisionTransport}. */
export function jevTransport(options: JevTransportOptions = {}): DecisionTransport {
  const fromEnv = jevRouteFromEnv(options.env)
  const route = options.route ?? fromEnv?.route ?? 'typesafe'
  const apiKey =
    options.apiKey ??
    (options.route === undefined || options.route === fromEnv?.route ? fromEnv?.apiKey : undefined) ??
    (options.env ?? (typeof process !== 'undefined' ? process.env : {}))[
      route === 'typesafe' ? TYPESAFE_API_KEY_ENV : AI_GATEWAY_API_KEY_ENV
    ]
  if (!apiKey) {
    throw new Error(`No Jev key: set ${TYPESAFE_API_KEY_ENV} (TypeSafe) or ${AI_GATEWAY_API_KEY_ENV} (Vercel AI Gateway)`)
  }
  const model = options.model ?? (route === 'typesafe' ? DEFAULT_JEV_MODEL : DEFAULT_JEV_GATEWAY_MODEL)
  const url = options.url ?? (route === 'typesafe' ? JEV_TYPESAFE_URL : JEV_GATEWAY_URL)
  const http: PostJsonOptions = {
    // TypeSafe marks 429 and 529 retryable; the gateway's 503 can mean "too large", so only 502/504 beside them.
    retryOn: (s) => s === 429 || s === 529 || s === 502 || s === 504,
    ...options.http,
  }
  return {
    backend: route === 'typesafe' ? 'jev' : 'jev-gateway',
    model,
    usdPerMInput: JEV_USD_PER_M_INPUT,
    maxQuestions: JEV_MAX_QUESTIONS,
    async decide(state, questions): Promise<DecisionResponse> {
      const { json, latencyMs } = await postJson<JevWireResponse>(
        url,
        { Authorization: `Bearer ${apiKey}` },
        { model, state, questions: wireQuestions(questions) },
        http
      )
      const answers: Record<string, DecisionAnswer> = {}
      for (const q of questions) {
        const a = readAnswer(json.answers?.[q.id])
        if (a) answers[q.id] = a
      }
      const gw = json.provider_metadata?.gateway
      const billed = gw ? Number(gw.marketCost ?? gw.cost) : NaN
      return {
        answers,
        usage: { inputTokens: json.usage?.input_tokens ?? 0, outputTokens: json.usage?.output_tokens ?? 0 },
        ...(Number.isFinite(billed) && billed > 0 ? { costUsd: billed } : {}),
        model: json.model ?? model,
        latencyMs,
      }
    },
  }
}

/** A find-or-create judge on Jev: a choice over c1..ck + none, or one yes/no per candidate. */
export function createJevJudge(options: JevTransportOptions & { mode?: DecisionMode } = {}): Judge {
  const { mode, ...transport } = options
  return createDecisionJudge({ transport: jevTransport(transport), mode: mode ?? 'choice' })
}
