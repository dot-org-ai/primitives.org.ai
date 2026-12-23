# ai-functions Tests

Tests for ai-functions. The default run needs no credentials and calls no model.

## Live Tests

Suites that judge a real model run only with `AI_LIVE_TESTS=true`. Set credentials in the shell or in
`.env` at the project root:

```bash
AI_GATEWAY_URL=https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_name}
AI_GATEWAY_TOKEN=your-gateway-token
```

A suite without the keys of its models is skipped, and its title says what it needs. The gateway is
enough for Anthropic, OpenAI, Google and OpenRouter. These need their own:

- Embeddings, also in the live tests of `ai-database`: `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`
- The Claude models of the evals, which run on Bedrock: `AWS_BEARER_TOKEN_BEDROCK`, or
  `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`

The evals run on the models that have a key, and warn about the others.

The AI Gateway should have secrets configured for:
- `anthropic` - Anthropic API key
- `openai` - OpenAI API key
- `openrouter` - OpenRouter API key

## Running Tests

```bash
# Run offline
pnpm test

# Also run the live tests, which cost money
pnpm test:live

# Run the evals on real models
pnpm test:evals

# Run specific test file
pnpm test test/generation-offline.test.ts

# Watch mode
npx vitest

# With verbose output
npx vitest run --reporter=verbose
```

## Test Files

| File | Description |
|------|-------------|
| `schema.test.ts` | Pure unit tests for schema conversion (no AI calls) |
| `embeddings.test.ts` | Embedding utilities, and requests to Cloudflare answered by a fixture |
| `generation-offline.test.ts` | Generation functions on a fixture model |
| `generate.test.ts` | generateObject/generateText with real AI calls (live) |
| `ai-proxy.test.ts` | AI() proxy and schema functions |
| `define.test.ts` | Function registry and defineFunction |

## Test Configuration

Tests use:
- **vitest** for test runner
- **`support/model-environment.ts`** to remove credentials, or to load `.env` for a live run
- **Sequential execution** to avoid rate limiting (`singleFork: true`)
- **60s timeout** for AI calls

## How It Works

### Fixture Model

Offline tests replace the model lookup in `ai-providers` with a fixture model. Prompts, schemas and
answers still pass through the real AI SDK.

### Real Models

Live tests call real models through Cloudflare AI Gateway. They check API compatibility and the
quality of the answers.

### Gateway Caching

Cloudflare AI Gateway caches responses, so:
- First run may be slower
- Subsequent runs use cached responses
- Tests are idempotent with same inputs

### Model Routing

- `'sonnet'`, the default, goes to OpenRouter. `ANTHROPIC_API_KEY` alone is not enough for it.
- `'haiku'` and `'opus'` go to Anthropic
- `'gpt-4o'` goes to OpenAI

## Writing Tests

```typescript
import { describe, it, expect } from 'vitest'
import { generateObject } from '../src/generate.js'
import { liveSonnetSkipReason, liveTitle } from './support/model-environment.js'

// Only for tests that judge a real model. For others, see liveProviderSkipReason()
const skipReason = liveSonnetSkipReason()

describe.skipIf(skipReason)(liveTitle('my tests', skipReason), () => {
  it('generates output', async () => {
    const { object } = await generateObject({
      model: 'sonnet',
      schema: { message: 'A greeting' },
      prompt: 'Say hello',
    })

    expect(object.message).toBeDefined()
  })
})
```

## Debugging

```bash
# Run single test with logs
pnpm test:live test/generate.test.ts -t "generates simple"
```
