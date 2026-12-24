# language-models

![Stability: Experimental](https://img.shields.io/badge/stability-experimental-red)

**Stop memorizing model IDs. Start shipping.**

You're building AI-powered applications, but every provider has different naming conventions. Is it `claude-opus-4-5-20251101` or `anthropic/claude-opus-4.5`? Was it `gpt-4o` or `openai/gpt-4o`? You shouldn't have to care.

## The Problem

```typescript
// Without language-models: fragile, provider-specific, constantly breaking
const model = 'anthropic/claude-3-opus-20240229' // Wait, is this still current?
const model = 'claude-opus-4-5-20251101' // Or was it this format?
const model = 'anthropic/claude-opus-4.5' // Which one does OpenRouter want?
```

## The Solution

```typescript
// With language-models: simple, memorable, always resolves correctly
import { resolve } from 'language-models'

resolve('opus') // 'anthropic/claude-opus-4.5'
resolve('sonnet') // 'anthropic/claude-sonnet-4.5'
resolve('gpt') // 'openai/gpt-4o'
resolve('llama') // 'meta-llama/llama-4-maverick'
```

## Quick Start

**1. Install**

```bash
npm install language-models
```

**2. Import**

```typescript
import { resolve, list, search } from 'language-models'
```

**3. Use**

```typescript
// Resolve human-friendly aliases to full model IDs
const modelId = resolve('opus')

// Search across 200+ models
const claudeModels = search('claude')

// Get full model catalog with pricing and context info
const allModels = list()
```

## API Reference

### `resolve(input: string): string`

Resolve an alias or partial name to a full OpenRouter model ID.

```typescript
resolve('opus') // 'anthropic/claude-opus-4.5'
resolve('sonnet') // 'anthropic/claude-sonnet-4.5'
resolve('gpt') // 'openai/gpt-4o'
resolve('llama') // 'meta-llama/llama-4-maverick'
resolve('anthropic/claude-opus-4.5') // Pass-through for full IDs
```

A partial name such as `claude-opus` keeps the model it had when the list gets newer ones. Name a newer model in full: `claude-opus-5.6`. A new name that fits several models, such as `gpt-6`, is returned unchanged.

### `modelsFor(name: string): ModelInfo[]`

Get the models that a short name can mean: the one that `resolve()` finds, or all that fit if it finds none.

### `resolveWithProvider(input: string): ResolvedModel`

Get full routing information including provider details for direct SDK access.

```typescript
const info = resolveWithProvider('opus')
// {
//   id: 'anthropic/claude-opus-4.5',
//   provider: 'anthropic',
//   providerModelId: 'claude-opus-4-5-20251101',
//   supportsDirectRouting: true,
//   model: { name, pricing, context_length, ... }
// }
```

### `list(): ModelInfo[]`

Get the complete model catalog with pricing, context lengths, and capabilities. A model with `delisted: true` is no longer on OpenRouter; its price is the last known one.

`pricing` is the base price of a model. `pricing.overrides` has its other prices, for long prompts or for some hours of the day. The cost estimates of `ai-functions` count the prices for long prompts, but not those by the hour: a model such as `deepseek/deepseek-v4-pro-0813` can cost twice the estimate at peak hours. They also count tokens from a cache at the full input price, without the discount, so an estimate can be too high. For a short name that fits several models, they count the highest input plus output price of the models that fit, with a warning.

### `get(id: string): ModelInfo | undefined`

Fetch a specific model by exact ID.

### `search(query: string): ModelInfo[]`

Find models matching a search query across IDs and names.

## Supported Aliases

| You type                          | You get                             |
| --------------------------------- | ----------------------------------- |
| `opus`                            | `anthropic/claude-opus-4.5`         |
| `sonnet`                          | `anthropic/claude-sonnet-4.5`       |
| `haiku`                           | `anthropic/claude-haiku-4.5`        |
| `gpt`, `gpt-4o`, `4o`             | `openai/gpt-4o`                     |
| `o1`, `o3`                        | `openai/gpt-6.2-sol`                |
| `o3-mini`, `o4-mini`              | `openai/gpt-6.1-terra`              |
| `gemini`, `flash`, `gemini-flash` | `google/gemini-3.5-flash-lite`      |
| `gemini-pro`                      | `google/gemini-4-carbon`            |
| `llama`, `llama-4`                | `meta-llama/llama-4-maverick`       |
| `llama-70b`                       | `meta-llama/llama-3.3-70b-instruct` |
| `mistral`, `codestral`            | `mistralai/mistral-large-4-0`       |
| `deepseek`                        | `deepseek/deepseek-chat`            |
| `r1`                              | `deepseek/deepseek-v4-pro-0813`     |
| `qwen`                            | `qwen/qwen3-235b-a22b-2507`         |
| `grok`                            | `x-ai/grok-4.7`                     |
| `sonar`                           | `perplexity/sonar-pro`              |

OpenRouter no longer has the models that `o1`, `o3`, `r1`, `codestral` and others were named after, so these names now give a newer model of the same company. For one certain model, use its full ID. In `ai-providers` and `ai-functions`, a name with the provider, such as `openai:o1`, and the `model` of a batch are no aliases: they ask the provider for the model of that name.

## Direct Provider Routing

For providers that support direct SDK access (Anthropic, OpenAI, Google), use `resolveWithProvider` to get the native model ID:

```typescript
import { resolveWithProvider, DIRECT_PROVIDERS } from 'language-models'

const { provider, providerModelId, supportsDirectRouting } = resolveWithProvider('opus')

if (supportsDirectRouting) {
  // Use native SDK with providerModelId
} else {
  // Route through OpenRouter
}
```

## Updating the Model Catalog

In a clone of the repository:

```bash
pnpm fetch-models
```

Fetches the latest models from OpenRouter and updates `data/models.js`. Models that OpenRouter no longer has stay in the list with `delisted: true`. The aliases do not change.

It stops and changes nothing if OpenRouter's catalog of native model IDs cannot be read, if a model would lose its native ID, or if more than a fifth of the known models are missing. If such a loss is right, add `--allow-lost`.

## License

MIT
