/**
 * Decides whether a test run may reach a hosted model.
 *
 * Runs are offline by default: `prepareModelEnvironment` removes the variables below, so a suite
 * gives the same result on a machine that has credentials as on one that does not. Set
 * `AI_LIVE_TESTS=true` to load `.env` and run the live suites.
 *
 * Shared by the Vitest configs and tests of ai-functions and ai-database. Do not import `vitest`
 * here: the two packages use different versions, and a config cannot import it.
 */

import { existsSync, readFileSync } from 'node:fs'

/** Every variable that lets the packages reach, or choose, a hosted model or another service. */
const MODEL_VARIABLES = [
  'AI_BATCH_WEBHOOK_URL',
  'AI_GATEWAY_ID',
  'AI_GATEWAY_TOKEN',
  'AI_GATEWAY_URL',
  'AI_MODEL',
  'AI_PROVIDER',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'AWS_ACCESS_KEY_ID',
  'AWS_BEARER_TOKEN_BEDROCK',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'CF_ACCOUNT_ID',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_AI_GATEWAY',
  'CLOUDFLARE_AI_GATEWAY_ID',
  'CLOUDFLARE_API_TOKEN',
  'DATABASE_URL',
  'DO_TOKEN',
  'GEMINI_API_KEY',
  'GOOGLE_AI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'IMAGE_GATEWAY_URL',
  'LLM_URL',
  'LLM_WEBSOCKET',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'OPENROUTER_API_KEY',
  'USE_LLM_WEBSOCKET',
  'VIDEO_GATEWAY_URL',
  'VIDEO_WORKER_URL',
]

/** True when the run was started with `AI_LIVE_TESTS=true`. */
export function liveTestsRequested(): boolean {
  return process.env['AI_LIVE_TESTS'] === 'true'
}

/** Calls `remove` for each variable that lets the packages reach a model */
export const withoutModelVariables = (remove: (name: string) => unknown): void =>
  MODEL_VARIABLES.forEach((name) => remove(name))

/** Call from a Vitest config, before workers start and inherit the environment. */
export function prepareModelEnvironment(envPaths: string[]): void {
  if (!liveTestsRequested()) {
    withoutModelVariables((name) => delete process.env[name])
    return
  }
  for (const path of envPaths.filter(existsSync)) {
    for (const line of readFileSync(path, 'utf-8').split('\n')) {
      const match = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/)
      // The first file wins, and the shell wins over every file
      if (match) process.env[match[1]!] ??= match[2]!.replace(/^(['"])(.*)\1$/, '$2')
    }
  }
}

/**
 * What a live run passes to workerd, which does not see the shell environment. Empty in any other run.
 *
 * Bind it as `LIVE_MODEL_ENVIRONMENT`, which `digital-workers/test/support/live.ts` reads.
 */
export function liveEnvironment(...names: string[]): Record<string, string> {
  if (!liveTestsRequested()) return {}
  return Object.fromEntries(
    ['AI_LIVE_TESTS', ...names].flatMap((name) => {
      const value = process.env[name]
      return value ? [[name, value]] : []
    })
  )
}

const OFFLINE = 'set AI_LIVE_TESTS=true to call a real model'

/**
 * Why a live suite cannot run, or `false` when it can.
 *
 * @param anyOf - Alternatives, each a variable name or several joined with `+`
 */
export function liveSkipReason(...anyOf: string[]): string | false {
  if (!liveTestsRequested()) return OFFLINE
  const usable = anyOf.some((names) => names.split('+').every((name) => !!process.env[name]))
  return usable ? false : `needs ${anyOf.join(' or ')}`
}

const GATEWAY = 'AI_GATEWAY_URL+AI_GATEWAY_TOKEN'

/** What a call to each provider needs, as alternatives. The gateway has the keys of some of them. */
const ACCESS = {
  anthropic: [GATEWAY, 'ANTHROPIC_API_KEY'],
  bedrock: ['AWS_BEARER_TOKEN_BEDROCK', 'AWS_ACCESS_KEY_ID+AWS_SECRET_ACCESS_KEY'],
  /** The embeddings of ai-functions */
  cloudflare: ['CLOUDFLARE_ACCOUNT_ID+CLOUDFLARE_API_TOKEN'],
  google: [GATEWAY, 'GOOGLE_GENERATIVE_AI_API_KEY', 'GOOGLE_AI_API_KEY'],
  openai: [GATEWAY, 'OPENAI_API_KEY'],
  openrouter: [GATEWAY, 'OPENROUTER_API_KEY'],
}

export type LiveProvider = keyof typeof ACCESS

/** Why a live suite that calls all these providers cannot run, or `false` when it can. */
export function liveProviderSkipReason(...providers: LiveProvider[]): string | false {
  if (!liveTestsRequested()) return OFFLINE
  const reasons = providers.map((provider) => liveSkipReason(...ACCESS[provider])).filter(Boolean)
  return [...new Set(reasons)].join(', and ') || false
}

/**
 * Why a suite with the model `sonnet` cannot run, or `false`. That is the default of ai-functions, and it
 * goes to OpenRouter, so the key of Anthropic alone is not enough. With that key `haiku` and `opus` work.
 */
export const liveSonnetSkipReason = (): string | false => liveProviderSkipReason('openrouter')

/** Adds the skip reason to a suite name, so that a report shows why it did not run. */
export function liveTitle(name: string, skipReason: string | false): string {
  return skipReason ? `${name} [skipped: ${skipReason}]` : name
}
