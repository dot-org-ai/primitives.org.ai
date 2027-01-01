# ai-providers

![Stability: Stable](https://img.shields.io/badge/stability-stable-green)

**Stop juggling API keys. Start building.**

You're building AI features, not managing provider configurations. But every model needs its own SDK, its own API key, its own quirks. OpenAI, Anthropic, Google, Llama, Mistral... each one is another dependency to install, another secret to manage, another authentication pattern to remember.

What if you could just say `model('sonnet')` and it worked?

## The Problem

```typescript
// Before: Provider chaos
import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { GoogleGenerativeAI } from '@google/generative-ai'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
const google = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY)

// Different APIs, different patterns, different headaches
```

## The Solution

```typescript
// After: One import, any model
import { model } from 'ai-providers'
import { generateText } from 'ai'

const { text } = await generateText({
  model: await model('sonnet'),  // Just works
  prompt: 'Hello!'
})

// Switch models in seconds
await model('opus')        // Anthropic Claude Opus 4.5
await model('gpt-4o')      // OpenAI GPT-4o
await model('gemini')      // Google Gemini 3.5 Flash-Lite
await model('llama-70b')   // Meta Llama 3.3 70B
await model('deepseek')    // DeepSeek Chat
await model('mistral')     // Mistral Large 4
```

## Quick Start

### 1. Install

```bash
pnpm add ai-providers ai
```

### 2. Configure (choose one)

**Option A: Cloudflare AI Gateway (Recommended)**

One gateway, all providers, zero API key management:

```bash
export AI_GATEWAY_URL=https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_name}
export AI_GATEWAY_TOKEN=your-gateway-auth-token
```

**Option B: Direct API Keys**

```bash
export OPENROUTER_API_KEY=sk-or-...  # Access 200+ models
```

### 3. Build

```typescript
import { model } from 'ai-providers'
import { generateText } from 'ai'

const { text } = await generateText({
  model: await model('sonnet'),
  prompt: 'What is the meaning of life?'
})
```

That's it. No provider-specific SDKs. No authentication dance. Just AI.

## How It Works

`ai-providers` is your guide through the AI provider landscape:

```
Your Code
    │
    ▼
┌─────────────────┐
│   ai-providers  │  Resolves aliases, routes intelligently
└────────┬────────┘
         │
    ┌────┴────┐
    ▼         ▼
┌───────┐ ┌──────────┐
│Direct │ │OpenRouter│
│SDK    │ │          │
└───────┘ └──────────┘
    │         │
    ▼         ▼
Anthropic   200+ models
OpenAI      from any
Google      provider
```

**Smart routing** gives you the best of both worlds:
- **Direct SDK access** for models that the `language-models` catalog lists with OpenAI, Anthropic, or Google as the provider, such as `opus`, `haiku`, and `gpt`, and for every ID with a provider prefix, such as `anthropic:claude-sonnet-4-5` - enabling provider-specific features like MCP, extended thinking, and structured outputs
- **OpenRouter fallback** for everything else, which includes `sonnet` and `gemini` - 200+ models with automatic failover

## Model Aliases

Simple names that just work:

| Alias | Model |
|-------|-------|
| `opus` | Claude Opus 4.5 |
| `sonnet` | Claude Sonnet 4.5 |
| `haiku` | Claude Haiku 4.5 |
| `gpt-4o` | GPT-4o |
| `o1`, `o3` | GPT-6.2 Sol |
| `o3-mini`, `o4-mini` | GPT-6.1 Terra |
| `gemini`, `flash` | Gemini 3.5 Flash-Lite |
| `gemini-pro` | Gemini 4 Carbon |
| `llama` | Llama 4 Maverick |
| `deepseek`, `r1` | DeepSeek Chat, DeepSeek V4 Pro |
| `mistral`, `codestral` | Mistral Large 4 |
| `qwen` | Qwen3 235B Instruct 2507 |
| `grok` | Grok 4.7 |

Aliases are bare names. `openai:o1` asks OpenAI for o1 itself.

Or use full model IDs:

```typescript
await model('anthropic/claude-opus-4.5')
await model('mistralai/mistral-large-4-0')
await model('meta-llama/llama-3.3-70b-instruct')
```

## Embeddings

```typescript
import { embeddingModel } from 'ai-providers'
import { embed } from 'ai'

const model = await embeddingModel('openai:text-embedding-3-small')
const { embedding } = await embed({ model, value: 'Hello world' })

// Or use Cloudflare Workers AI
const cfModel = await embeddingModel('cloudflare:@cf/baai/bge-m3')
```

## Advanced Usage

### Custom Registry

```typescript
import { createRegistry } from 'ai-providers'

const registry = await createRegistry({
  gatewayUrl: 'https://gateway.ai.cloudflare.com/v1/...',
  gatewayToken: 'your-token'
})

const model = registry.languageModel('anthropic:claude-sonnet-4-5-20251101')
```

### Direct Provider Access

When you need provider-specific features:

```typescript
// Bedrock with bearer token auth
await model('bedrock:us.anthropic.claude-3-5-sonnet-20241022-v2:0')

// Direct provider routing
await model('openai:gpt-4o')
await model('anthropic:claude-sonnet-4-5-20251101')
await model('google:gemini-3.5-flash-lite')
```

## Why Cloudflare AI Gateway?

When configured with AI Gateway:

1. **One token** authenticates everything - gateway injects provider keys from its secrets
2. **Unified logging** - see all AI calls in one dashboard
3. **Rate limiting** - protect your budget across providers
4. **Caching** - reduce costs with intelligent response caching
5. **Fallback routing** - automatic failover if a provider is down

No gateway? No problem. Set individual API keys and `ai-providers` works the same way.

## Where Your Keys Go

A key goes only to its own provider, or to the gateway or base URL that you set for it. With the WebSocket of llm.do and no `AI_GATEWAY_URL`, llm.do gets the key of each provider with the calls to it.

- **OpenRouter** needs `OPENROUTER_API_KEY`, or a gateway with a token. Without them a call that goes to OpenRouter, such as `sonnet`, fails before any request.
- **The gateway token** goes to the host of `AI_GATEWAY_URL`, or to llm.do when you turn on its WebSocket. A provider with a `baseUrls` entry on another host gets its own key instead. So does one with an entry for the gateway of another account at `gateway.ai.cloudflare.com`. Another gateway of the same account gets the token, so the token must be valid for that gateway too.
- **Cloudflare** needs `CLOUDFLARE_API_TOKEN` also with a gateway token. Its embeddings go through `AI_GATEWAY_URL`, unless that is the gateway of another account than `CLOUDFLARE_ACCOUNT_ID`. Its language models do not use `AI_GATEWAY_URL`. They go through the gateway that `CLOUDFLARE_AI_GATEWAY` names, and take the gateway token along only if `AI_GATEWAY_URL` starts with `https://gateway.ai.cloudflare.com/v1/` and your `CLOUDFLARE_ACCOUNT_ID`. A blank `cloudflareApiToken` in the config with `AI_GATEWAY_URL` stops them too, although they do not use that address.
- **A redirect** to another host is refused, because it would get the key. In a browser every redirect is refused, also on the same host, because a browser does not tell where to.
- **The worker of `ai-providers/worker`** sends the language models of Workers AI through the gateway of `AI_GATEWAY_URL` too, if it is one of `CLOUDFLARE_ACCOUNT_ID` at `gateway.ai.cloudflare.com`. The calls go to `api.cloudflare.com` with the name of the gateway, so they need only `CLOUDFLARE_API_TOKEN`.
- **A blank key**, empty or only blanks, sends no request. In the config it gives way to the environment variable only at the provider's own address, never with a base URL, a gateway or llm.do. If your own server needs no key, set any text, such as `none`.
- **A gateway token of only blanks** stops the calls through the gateway, which would otherwise get the keys of the providers. For a gateway without a token leave the token out or empty: the gateway then gets the key of the provider.

## What You Get

With `ai-providers`, you can:

- **Ship faster** - one import, any model, zero config
- **Stay flexible** - switch providers without code changes
- **Build with confidence** - production-ready with Cloudflare AI Gateway
- **Access everything** - 200+ models through OpenRouter, native SDK features through direct routing

Stop wrestling with provider APIs. Start building AI features.
