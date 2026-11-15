/**
 * Cloudflare Workers AI judges.
 *
 * - **Clef** (`@cf/cloudflare/clef`, `clef-flash`): Cloudflare's decision
 *   models. "Turns a state and a schema of typed questions into decisions":
 *   body `{ model: "clef" | "clef-flash", state, questions }`, 1-64
 *   questions, choice criteria option -> description (2-255); answers
 *   `{ choice, probabilities, confidence }` / `{ noul }`; usage
 *   `{ input_tokens, output_tokens }`. clef-flash (9B, 24,576 context)
 *   $0.038 and clef (27B, 65,536) $0.24 per 1M input tokens; output not
 *   charged. https://developers.cloudflare.com/workers-ai/models/clef/ (and
 *   /clef-flash/, checked 2026-11-15; no launch post or changelog entry found)
 * - **bge-reranker-base** (`@cf/baai/bge-reranker-base`): a cross-encoder,
 *   the non-LLM baseline. Body `{ query, contexts: [{ text }], top_k }`;
 *   result `{ response: [{ id, score }] }`, `id` the context's index; the
 *   score "can be mapped to a float value in [0,1] by sigmoid function".
 *   $0.003 per 1M input tokens.
 *   https://developers.cloudflare.com/workers-ai/models/bge-reranker-base/
 *
 * REST: `POST https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{model}`,
 * `Authorization: Bearer {token}`, result in `{ result, success, errors }`.
 * Keys: CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (Wrangler's names;
 * Cloudflare's Clef samples write CLOUDFLARE_AUTH_TOKEN, also read).
 *
 * Also offered but not implemented: JSON mode (`response_format: json_schema`)
 * on text models such as llama-3.3-70b-instruct-fp8-fast, which Cloudflare
 * says it "can't guarantee" will follow the schema; Clef answers the same
 * question natively with probabilities.
 *
 * @packageDocumentation
 */

import {
  approxTokens,
  createDecisionJudge,
  enforceCandidate,
  fieldsShown,
  postJson,
  subjectFields,
  type DecisionAnswer,
  type DecisionMode,
  type DecisionQuestion,
  type DecisionResponse,
  type DecisionTransport,
  type Judge,
  type JudgeDecision,
  type JudgeRequest,
  type PostJsonOptions,
} from '../judge.js'

export const CLOUDFLARE_ACCOUNT_ID_ENV = 'CLOUDFLARE_ACCOUNT_ID'
export const CLOUDFLARE_API_TOKEN_ENV = 'CLOUDFLARE_API_TOKEN'
const TOKEN_ENVS = [CLOUDFLARE_API_TOKEN_ENV, 'CLOUDFLARE_AUTH_TOKEN'] as const

export const CLEF_MODELS = {
  'clef-flash': { id: '@cf/cloudflare/clef-flash', usdPerMInput: 0.038 },
  clef: { id: '@cf/cloudflare/clef', usdPerMInput: 0.24 },
} as const
export type ClefModel = keyof typeof CLEF_MODELS
export const DEFAULT_CLEF_MODEL: ClefModel = 'clef-flash'
export const CLEF_MAX_QUESTIONS = 64

export const BGE_RERANKER_MODEL = '@cf/baai/bge-reranker-base'
export const BGE_RERANKER_USD_PER_M_INPUT = 0.003

export interface CloudflareCredentials {
  accountId?: string
  apiToken?: string
  env?: Record<string, string | undefined>
  /** API base (default https://api.cloudflare.com/client/v4). */
  baseUrl?: string
  http?: PostJsonOptions
}

/** The account id and token from options or the environment, or undefined. */
export function cloudflareCredentials(
  options: CloudflareCredentials = {}
): { accountId: string; apiToken: string } | undefined {
  const env = options.env ?? (typeof process !== 'undefined' ? process.env : {})
  const accountId = options.accountId ?? env[CLOUDFLARE_ACCOUNT_ID_ENV]?.trim()
  const apiToken = options.apiToken ?? TOKEN_ENVS.map((n) => env[n]?.trim()).find(Boolean)
  return accountId && apiToken ? { accountId, apiToken } : undefined
}

function runUrl(options: CloudflareCredentials, accountId: string, model: string): string {
  const base = (options.baseUrl ?? 'https://api.cloudflare.com/client/v4').replace(/\/+$/, '')
  return `${base}/accounts/${accountId}/ai/run/${model}`
}

function requireCredentials(options: CloudflareCredentials) {
  const creds = cloudflareCredentials(options)
  if (!creds) {
    throw new Error(`No Cloudflare credentials: set ${CLOUDFLARE_ACCOUNT_ID_ENV} and ${CLOUDFLARE_API_TOKEN_ENV}`)
  }
  return creds
}

interface ClefWireAnswer {
  type?: string
  choice?: string
  probabilities?: Record<string, number>
  confidence?: number
  noul?: number | boolean
}

interface Envelope<T> {
  result?: T
  success?: boolean
  errors?: Array<{ message?: string }>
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

function readClefAnswer(a: ClefWireAnswer | undefined): DecisionAnswer | undefined {
  if (!a) return undefined
  if (a.type === 'choice' || a.choice !== undefined) {
    return {
      type: 'choice',
      choice: String(a.choice),
      probabilities: a.probabilities ?? {},
      ...(a.confidence !== undefined ? { confidence: a.confidence } : {}),
    }
  }
  if (a.type === 'noul' || a.noul !== undefined) {
    // The docs show `{ type, noul }` without saying whether noul is P(yes) or
    // a boolean; read either (a boolean with `confidence` when present).
    const p =
      typeof a.noul === 'boolean'
        ? a.noul
          ? (a.confidence ?? 1)
          : 1 - (a.confidence ?? 1)
        : Number(a.noul)
    return { type: 'noul', probability: p }
  }
  return { type: 'refusal' }
}

/** Clef as a {@link DecisionTransport}. */
export function clefTransport(options: CloudflareCredentials & { model?: ClefModel } = {}): DecisionTransport {
  const creds = requireCredentials(options)
  const model = options.model ?? DEFAULT_CLEF_MODEL
  const spec = CLEF_MODELS[model]
  return {
    backend: 'clef',
    model: spec.id,
    usdPerMInput: spec.usdPerMInput,
    maxQuestions: CLEF_MAX_QUESTIONS,
    async decide(state, questions): Promise<DecisionResponse> {
      const { json, latencyMs } = await postJson<
        Envelope<{ model?: string; answers?: Record<string, ClefWireAnswer>; usage?: { input_tokens?: number; output_tokens?: number } }>
      >(
        runUrl(options, creds.accountId, spec.id),
        { Authorization: `Bearer ${creds.apiToken}` },
        { model, state, questions: wireQuestions(questions) },
        options.http
      )
      if (json.success === false || !json.result) {
        throw new Error(`Clef: ${json.errors?.map((e) => e.message).join('; ') || 'no result'}`)
      }
      const answers: Record<string, DecisionAnswer> = {}
      for (const q of questions) {
        const a = readClefAnswer(json.result.answers?.[q.id])
        if (a) answers[q.id] = a
      }
      return {
        answers,
        usage: {
          inputTokens: json.result.usage?.input_tokens ?? 0,
          outputTokens: json.result.usage?.output_tokens ?? 0,
        },
        model: spec.id,
        latencyMs,
      }
    },
  }
}

/** A find-or-create judge on Clef. */
export function createClefJudge(
  options: CloudflareCredentials & { model?: ClefModel; mode?: DecisionMode } = {}
): Judge {
  const { mode, ...rest } = options
  return createDecisionJudge({ transport: clefTransport(rest), mode: mode ?? 'choice' })
}

function subjectText(s: { name: string; definition?: string; context?: Record<string, string | undefined> }): string {
  return subjectFields(s)
    .map(([k, v]) => (k === 'name' ? v : `${k}: ${v}`))
    .join('. ')
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))

/**
 * The cross-encoder baseline: rerank the k candidates against the proposal;
 * the top candidate is `same` when sigmoid(score) >= `threshold` (default
 * 0.5), else `none`. Its probability is derived, not calibrated.
 */
export function createCloudflareRerankJudge(
  options: CloudflareCredentials & { threshold?: number; model?: string } = {}
): Judge {
  const creds = requireCredentials(options)
  const model = options.model ?? BGE_RERANKER_MODEL
  const threshold = options.threshold ?? 0.5
  const estimate = (r: JudgeRequest) =>
    ((approxTokens(subjectText(r.proposal)) * r.candidates.length +
      r.candidates.reduce((s, c) => s + approxTokens(subjectText(c)), 0)) *
      BGE_RERANKER_USD_PER_M_INPUT) /
    1e6
  return {
    id: `cf-rerank:${model}:${threshold}`,
    model,
    version: 'rerank-1',
    estimateUsd: estimate,
    async judge(request): Promise<JudgeDecision> {
      const contexts = request.candidates.map((c) => ({ text: subjectText(c) }))
      const { json, latencyMs } = await postJson<Envelope<{ response?: Array<{ id: number; score: number }> }>>(
        runUrl(options, creds.accountId, model),
        { Authorization: `Bearer ${creds.apiToken}` },
        { query: subjectText(request.proposal), contexts, top_k: contexts.length },
        options.http
      )
      if (json.success === false || !json.result) {
        throw new Error(`reranker: ${json.errors?.map((e) => e.message).join('; ') || 'no result'}`)
      }
      const probabilities: Record<string, number> = {}
      let best: { id: string; p: number } | undefined
      for (const r of json.result.response ?? []) {
        const c = request.candidates[r.id]
        if (!c) continue
        const p = sigmoid(r.score)
        probabilities[c.id] = p
        if (!best || p > best.p) best = { id: c.id, p }
      }
      const usage = { inputTokens: 0, outputTokens: 0, costUsd: estimate(request) }
      const base = {
        probabilitySource: 'derived' as const,
        probabilities,
        fields: fieldsShown(request),
        model,
        usage,
        latencyMs,
      }
      if (best && best.p >= threshold) {
        return enforceCandidate(request, {
          ...base,
          verdict: 'same',
          candidateId: best.id,
          probability: best.p,
          reason: `cross-encoder top ${best.id} sigmoid ${best.p.toFixed(2)} >= ${threshold}`,
        })
      }
      return {
        ...base,
        verdict: 'none',
        probability: 1 - (best?.p ?? 0),
        reason: `cross-encoder top ${best?.id ?? '-'} sigmoid ${(best?.p ?? 0).toFixed(2)} < ${threshold}`,
      }
    },
  }
}
