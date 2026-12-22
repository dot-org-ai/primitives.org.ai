/**
 * Test setup for worker tests
 *
 * Sends every model call to the fixture gateway bound by vitest.workers.config.ts. Only
 * live-model.test.ts, with AI_LIVE_TESTS=true, configures a real gateway instead.
 */

import { env } from 'cloudflare:test'
import { beforeAll } from 'vitest'
import { configureRegistry } from 'ai-providers'

const { AI_GATEWAY_URL, AI_GATEWAY_TOKEN } = env as unknown as Record<string, string>

beforeAll(() => configureRegistry({ gatewayUrl: AI_GATEWAY_URL, gatewayToken: AI_GATEWAY_TOKEN }))
