/**
 * Lets the live tests reach a hosted model, in a run with `AI_LIVE_TESTS=true` only.
 *
 * workerd does not see the shell environment, so `vitest.config.ts` passes the credentials in
 * one binding. Without the switch it holds nothing, and every live test is skipped.
 */
import { env } from 'cloudflare:test'

const { LIVE_MODEL_ENVIRONMENT: live = {} } = env as {
  LIVE_MODEL_ENVIRONMENT?: Record<string, string>
}
const isLive = live['AI_LIVE_TESTS'] === 'true'

if (isLive) {
  // Vite replaces `process.env` with an empty object wherever it stands in the source, also after
  // `globalThis.`, so reach the real one in two steps
  const { process: runtime } = globalThis as unknown as { process: { env: object } }
  Object.assign(runtime.env, live)

  // For the same reason, the models do not see it. This is the copy that ai-functions imports.
  const { configureRegistry } = await import('../../../ai-providers/dist/index.js')
  configureRegistry({
    gatewayUrl: live['AI_GATEWAY_URL'],
    gatewayToken: live['AI_GATEWAY_TOKEN'],
    openrouterApiKey: live['OPENROUTER_API_KEY'],
    openaiApiKey: live['OPENAI_API_KEY'],
    anthropicApiKey: live['ANTHROPIC_API_KEY'],
  })
}

const hasModelGateway = !!(live['AI_GATEWAY_URL'] && live['AI_GATEWAY_TOKEN'])

/** Whether this is a live run with the model `sonnet`, which is asked through OpenRouter */
export const hasGateway = isLive && (hasModelGateway || !!live['OPENROUTER_API_KEY'])

/** Whether this is a live run with the model `haiku`, which is asked at Anthropic itself */
export const hasAnthropic = isLive && (hasModelGateway || !!live['ANTHROPIC_API_KEY'])

/** Whether this is a live run with a gateway for images */
export const hasImageGateway = isLive && !!(live['AI_GATEWAY_URL'] || live['IMAGE_GATEWAY_URL'])

/** Whether a live run has a key for OpenAI, which most image tests need too */
export const hasOpenAI = isLive && !!live['OPENAI_API_KEY']
