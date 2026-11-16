/**
 * Gemini judges for find-or-create (re-exported from `ai-providers/gemini`).
 *
 * 1. {@link createGeminiJudge}: a generative judge with structured output.
 *    `generateContent` with `responseMimeType: application/json` and
 *    `responseJsonSchema` built from a zod schema per request, whose
 *    candidate field is an enum of the option keys shown (c1..ck, none), so
 *    the model cannot name an id it was not shown. Its probability is the
 *    model's own number (self-reported).
 * 2. {@link createGeminiDecisionsJudge}: Gemini's Decisions API
 *    (`gemini-decision-1`), a typed decision model: a choice (or yes/no per
 *    candidate) answered with probabilities, zero output tokens.
 *
 * Facts (Gemini API docs, checked 2026-11-15; ai.google.dev now redirects to
 * aistudio.google.com/docs):
 * - generateContent: `POST /v1beta/models/{model}:generateContent`, key in
 *   `x-goog-api-key`; `generationConfig.responseJsonSchema` (the docs call
 *   `responseSchema` "an internal detail"); `thinkingConfig.thinkingLevel`
 *   for Gemini 3+ (`minimal` is "near-off thinking", not supported on
 *   gemini-3.8-flash or Gemini 4); `temperature` "is silently ignored on
 *   Gemini 3.6 Flash and newer"; usage in `usageMetadata.promptTokenCount`,
 *   `candidatesTokenCount`, `thoughtsTokenCount`
 *   (https://aistudio.google.com/api-reference/generate-content)
 * - prices per 1M tokens in / out (https://aistudio.google.com/docs/pricing):
 *   see {@link GEMINI_JUDGE_PRICES}; output includes thinking
 * - logprobs are not offered on current Gemini 3.x models (not relied on)
 * - Decisions API: `POST /v1beta/decisions`, model `gemini-decision-1`,
 *   body `{ model, input, questions: { key: { type: noul | choice | score,
 *   instructions, criteria } } }`; choice probabilities sum to 1 over the
 *   options listed; answers `{ choice, probabilities, confidence }` /
 *   `{ noul, confidence }`; usage `total_input_tokens`; $0.10 per 1M input
 *   tokens (https://aistudio.google.com/docs/decisions-api,
 *   https://aistudio.google.com/docs/models/gemini-decision-1)
 *
 * Model choice: the estate's explore.startups.studio/app/_lib/models.ts
 * uses `gemini-3.1-flash-lite` as its fast-lite model and
 * `gemini-3.1-pro-preview` as its default; both are current on the pricing
 * page, so they are the defaults here (fast, and the stronger option).
 *
 * @packageDocumentation
 */

import { z } from 'zod'
import {
  approxTokens,
  clampProbability,
  createDecisionJudge,
  enforceCandidate,
  fieldsShown,
  JUDGE_QUESTION_VERSION,
  NONE_OPTION,
  optionIds,
  postJson,
  questionText,
  subjectObject,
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

const AI_STUDIO_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta'

/** Fast judge default (the estate's fast-lite model). */
export const DEFAULT_GEMINI_JUDGE_MODEL = 'gemini-3.1-flash-lite'
/** The stronger option (the estate's default model). */
export const STRONG_GEMINI_JUDGE_MODEL = 'gemini-3.1-pro-preview'
export const GEMINI_DECISION_MODEL = 'gemini-decision-1'
export const GEMINI_DECISION_USD_PER_M_INPUT = 0.1

/** USD per 1M tokens, input / output (output includes thinking), 2026-11-15. */
export const GEMINI_JUDGE_PRICES: Record<string, { input: number; output: number }> = {
  'gemini-2.5-flash-lite': { input: 0.1, output: 0.4 },
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.5 },
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
  'gemini-3.8-flash': { input: 0.75, output: 3.75 },
  'gemini-3.1-pro-preview': { input: 2, output: 12 },
}

export type GeminiThinkingLevel = 'minimal' | 'low' | 'medium' | 'high'

/** Version of the structured judge's prompt and schema. */
export const GEMINI_JUDGE_PROMPT_VERSION = 'gemini-judge-p1'

const SYSTEM_PROMPT = [
  'You decide whether a proposed entry is already in a shared vocabulary that describes API products.',
  'You are given the proposal, with the context it was found in, and candidates retrieved from the vocabulary, each under a key.',
  'Two entries are the same when they name the same real-world thing or concept, so that every use of the proposal could be recorded as the candidate without losing or changing meaning.',
  'A broader, narrower, related or co-occurring entry is not the same. Similar wording is not evidence on its own; definitions and context are.',
  'Answer none when no candidate is the same. Answer unsure when the information given does not settle it.',
].join(' ')

/** The response schema for one request: the candidate is an enum of the keys shown. */
export function geminiJudgeSchema(request: JudgeRequest) {
  const keys = optionIds(request)
  const fields = fieldsShown(request)
  return z.object({
    reason: z
      .string()
      .describe(
        'One sentence naming what makes the proposal the same as, or different from, the candidates.'
      ),
    verdict: z
      .enum(['same', 'none', 'unsure'])
      .describe(
        'same: the proposal is one of the candidates. none: no candidate is the proposal. unsure: the information given does not settle it.'
      ),
    candidate: z
      .enum([...keys, NONE_OPTION] as unknown as [string, ...string[]])
      .describe(
        'The key of the candidate that is the same thing; none unless the verdict is same.'
      ),
    confidence: z
      .number()
      .min(0)
      .max(1)
      .describe('Probability from 0 to 1 that the verdict is right.'),
    fields: z
      .array(fields.length ? z.enum(fields as [string, ...string[]]) : z.string())
      .describe('The fields the decision rests on.'),
  })
}

/** The user turn: the question, the proposal and the keyed candidates as JSON. */
export function geminiJudgePrompt(request: JudgeRequest): string {
  const keys = optionIds(request)
  const payload = {
    kind: request.noun,
    proposal: subjectObject(request.proposal),
    candidates: Object.fromEntries(request.candidates.map((c, i) => [keys[i]!, subjectObject(c)])),
  }
  return `${questionText(request)}\n\n${JSON.stringify(payload, null, 1)}`
}

export interface GeminiJudgeOptions {
  apiKey?: string
  model?: string
  /** Default `minimal` for flash-lite models, `low` otherwise. */
  thinkingLevel?: GeminiThinkingLevel
  /** Default 0 (ignored by Gemini 3.6 Flash and newer). */
  temperature?: number
  /** Override the price table entry. */
  price?: { input: number; output: number }
  baseUrl?: string
  env?: Record<string, string | undefined>
  http?: PostJsonOptions
}

interface GenerateContentResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>
  usageMetadata?: {
    promptTokenCount?: number
    candidatesTokenCount?: number
    thoughtsTokenCount?: number
  }
  modelVersion?: string
}

function keyFrom(options: { apiKey?: string; env?: Record<string, string | undefined> }): string {
  const env = options.env ?? (typeof process !== 'undefined' ? process.env : {})
  const key =
    options.apiKey ??
    ['GOOGLE_GENERATIVE_AI_API_KEY', 'GOOGLE_AI_STUDIO_API_KEY', 'GEMINI_API_KEY']
      .map((n) => env[n]?.trim())
      .find(Boolean)
  if (!key) {
    throw new Error(
      'No Gemini API key: pass apiKey or set GOOGLE_GENERATIVE_AI_API_KEY, GOOGLE_AI_STUDIO_API_KEY or GEMINI_API_KEY'
    )
  }
  return key
}

/** The structured-output judge (generative; self-reported probability). */
export function createGeminiJudge(options: GeminiJudgeOptions = {}): Judge {
  const apiKey = keyFrom(options)
  const model = options.model ?? DEFAULT_GEMINI_JUDGE_MODEL
  const price = options.price ?? GEMINI_JUDGE_PRICES[model] ?? { input: 2, output: 12 }
  const thinkingLevel = options.thinkingLevel ?? (model.includes('flash-lite') ? 'minimal' : 'low')
  const thinkingAllowance = { minimal: 0, low: 400, medium: 2000, high: 6000 }[thinkingLevel]
  const base = (options.baseUrl ?? AI_STUDIO_BASE_URL).replace(/\/+$/, '')
  const estimate = (r: JudgeRequest) =>
    (approxTokens(SYSTEM_PROMPT + geminiJudgePrompt(r)) * 1.3 * price.input +
      (200 + thinkingAllowance) * price.output) /
    1e6
  return {
    id: `gemini:${model}:${thinkingLevel}`,
    model,
    version: `${GEMINI_JUDGE_PROMPT_VERSION}+${JUDGE_QUESTION_VERSION}`,
    estimateUsd: estimate,
    async judge(request): Promise<JudgeDecision> {
      const schema = geminiJudgeSchema(request)
      const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>
      delete jsonSchema['$schema']
      const { json, latencyMs } = await postJson<GenerateContentResponse>(
        `${base}/models/${model}:generateContent`,
        { 'x-goog-api-key': apiKey },
        {
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: geminiJudgePrompt(request) }] }],
          generationConfig: {
            temperature: options.temperature ?? 0,
            responseMimeType: 'application/json',
            responseJsonSchema: jsonSchema,
            thinkingConfig: { thinkingLevel },
          },
        },
        options.http
      )
      const u = json.usageMetadata ?? {}
      const inputTokens = u.promptTokenCount ?? 0
      const outputTokens = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0)
      const usage = {
        inputTokens,
        outputTokens,
        costUsd: (inputTokens * price.input + outputTokens * price.output) / 1e6,
      }
      const common = {
        probabilitySource: 'self-reported' as const,
        model: json.modelVersion ?? model,
        usage,
        latencyMs,
      }
      const text = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('')
      let parsed: z.infer<ReturnType<typeof geminiJudgeSchema>> | undefined
      try {
        const r = schema.safeParse(JSON.parse(text))
        if (r.success) parsed = r.data
      } catch {
        // fall through to unsure
      }
      if (!parsed) {
        return {
          ...common,
          verdict: 'unsure',
          probability: 0,
          reason: `unparseable answer (finish ${json.candidates?.[0]?.finishReason ?? '?'})`,
          fields: [],
        }
      }
      const keys = optionIds(request)
      const index = keys.indexOf(parsed.candidate)
      const decision: JudgeDecision = {
        ...common,
        verdict: parsed.verdict,
        probability: clampProbability(parsed.confidence),
        reason: parsed.reason,
        fields: parsed.fields,
        ...(parsed.verdict === 'same'
          ? { candidateId: index >= 0 ? request.candidates[index]!.id : `(${parsed.candidate})` }
          : {}),
      }
      return enforceCandidate(request, decision)
    },
  }
}

interface DecisionsWireAnswer {
  choice?: string
  probabilities?: Record<string, number>
  confidence?: number
  noul?: number | boolean
}

/** Gemini's Decisions API as a {@link DecisionTransport}. */
export function geminiDecisionsTransport(
  options: {
    apiKey?: string
    model?: string
    baseUrl?: string
    env?: Record<string, string | undefined>
    http?: PostJsonOptions
  } = {}
): DecisionTransport {
  const apiKey = keyFrom(options)
  const model = options.model ?? GEMINI_DECISION_MODEL
  const base = (options.baseUrl ?? AI_STUDIO_BASE_URL).replace(/\/+$/, '')
  return {
    backend: 'gemini-decisions',
    model,
    usdPerMInput: GEMINI_DECISION_USD_PER_M_INPUT,
    maxQuestions: 1000,
    async decide(state, questions: DecisionQuestion[]): Promise<DecisionResponse> {
      const wire: Record<string, unknown> = {}
      for (const q of questions) {
        wire[q.id] =
          q.type === 'choice'
            ? { type: 'choice', instructions: q.instructions, criteria: q.options }
            : { type: 'noul', instructions: q.instructions }
      }
      const { json, latencyMs } = await postJson<{
        answers?: Record<string, DecisionsWireAnswer>
        usage?: { total_input_tokens?: number; total_output_tokens?: number }
        model?: string
      }>(
        `${base}/decisions`,
        { 'x-goog-api-key': apiKey },
        { model, input: JSON.stringify(state), questions: wire },
        options.http
      )
      const answers: Record<string, DecisionAnswer> = {}
      for (const q of questions) {
        const a = json.answers?.[q.id]
        if (!a) continue
        if (q.type === 'choice') {
          answers[q.id] = {
            type: 'choice',
            choice: String(a.choice),
            probabilities: a.probabilities ?? {},
            ...(a.confidence !== undefined ? { confidence: a.confidence } : {}),
          }
        } else {
          // `noul` may be P(yes) or a boolean with its confidence.
          const p =
            typeof a.noul === 'boolean'
              ? a.noul
                ? a.confidence ?? 1
                : 1 - (a.confidence ?? 1)
              : Number(a.noul)
          answers[q.id] = { type: 'noul', probability: p }
        }
      }
      return {
        answers,
        usage: {
          inputTokens: json.usage?.total_input_tokens ?? 0,
          outputTokens: json.usage?.total_output_tokens ?? 0,
        },
        model: json.model ?? model,
        latencyMs,
      }
    },
  }
}

/** A find-or-create judge on Gemini's Decisions API (calibrated probabilities). */
export function createGeminiDecisionsJudge(
  options: Parameters<typeof geminiDecisionsTransport>[0] & { mode?: DecisionMode } = {}
): Judge {
  const { mode, ...rest } = options
  return createDecisionJudge({ transport: geminiDecisionsTransport(rest), mode: mode ?? 'choice' })
}
