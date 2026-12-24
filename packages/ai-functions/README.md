# ai-functions

![Stability: Stable](https://img.shields.io/badge/stability-stable-green)

**Calling AI models shouldn't require 50 lines of boilerplate.**

You just want to get a response from Claude, GPT, or Gemini. Instead, you're drowning in SDK initialization, error handling, retry logic, JSON parsing, and type coercion. Every AI call becomes a small engineering project.

```typescript
// What you're doing now
import Anthropic from '@anthropic-ai/sdk'
const client = new Anthropic()
try {
  const response = await client.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1024,
    messages: [{ role: 'user', content: 'List 5 startup ideas' }],
  })
  const text = response.content[0].type === 'text'
    ? response.content[0].text
    : ''
  const ideas = JSON.parse(text) // Pray it's valid JSON
} catch (e) {
  if (e.status === 429) { /* rate limit logic */ }
  if (e.status === 500) { /* retry logic */ }
  // ... 30 more lines
}
```

```typescript
// What you could be doing
import { list } from 'ai-functions'

const ideas = await list`5 startup ideas`
```

## Installation

```bash
npm install ai-functions
```

Set your API key. The default model `sonnet` goes through [OpenRouter](https://openrouter.ai):

```bash
export OPENROUTER_API_KEY=sk-or-...
```

With `ANTHROPIC_API_KEY` alone, give `opus` or `haiku` with each call, and with `OPENAI_API_KEY` alone `gpt-4o`: `write('a poem', { model: 'opus' })`.

## Quick Start

### Template Literals for Natural AI Calls

```typescript
import { ai, list, is, write } from 'ai-functions'

// Generate text
const poem = await write`a haiku about TypeScript`

// Generate lists
const ideas = await list`10 startup ideas in healthcare`

// Yes/no decisions
const isValid = await is`"john@example" is a valid email`

// Structured objects with auto-inferred schema
const { title, summary, tags } = ai`analyze this article: ${articleText}`
console.log(await title, await tags)
```

### The `list` Primitive with `.map()`

Process lists with automatic batching - one prompt generates items, then each item is processed in parallel:

```typescript
const ideas = await list`5 startup ideas`.map(idea => ({
  idea,
  viable: is`${idea} is technically feasible`,
  market: write`estimate market size for ${idea}`,
}))

// Result: Array of { idea, viable, market } objects
```

Return the promises, and do not `await` them in the callback. `.map()` collects what all the callbacks ask for, and sends it together. An `await`, `.then()`, `Promise.all()` or `.stream()` in the callback asks before that, so its request goes out at once, on its own and at the full price. The result is the same, and what you only `await` is asked for once, but it is not in the batch. A second `.stream()` of the same promise, or a `.stream()` after an `await` of it, is one more request. `.map()` warns once if that happens in a flex or batch run. If the map fails, `resolve()` on it asks again only for what failed, but not for what the callback awaited. To use one answer in another prompt, put the promise in the template. The first request still goes out before the batch, and the second is in it:

```typescript
const ideas = list`5 startup ideas` // no await
const reviews = await ideas.map(idea => {
  const { summary } = ai`summarize ${idea}`
  return { summary, good: is`${summary} is a good idea` } // no await
})
```

An answer needs every field that the callback reads, also in every item of a list. If one is missing, the item fails, and `.map()` throws with the `results` of the others. For a field that can be missing, make a function with a Zod schema:

```typescript
import { createAITemplateFunction } from 'ai-functions'
import { z } from 'zod'

const review = createAITemplateFunction<{ summary: string; score?: number }>('object', {
  baseSchema: { summary: z.string(), score: z.number().optional() },
})
```

### Boolean Checks with `is`

```typescript
// Simple validation
const isColor = await is`"turquoise" is a color`  // true

// Content moderation
const isSafe = await is`${userContent} is safe for work`

// Quality checks
const { conclusion } = ai`write about ${topic}`
const isWellArgumented = await is`${conclusion} is well-argued`
```

### Task Execution with `do`

`do` is a reserved word, so import it with another name. It describes how a model would do the task, and does nothing itself:

```typescript
import { do as act } from 'ai-functions'

const { summary, actions } = await act`send welcome email to ${user.email}`
// Returns: { summary: "...", actions: ["Create the email", "Send it", ...] }. No email was sent
```

To let a model do something, give it [tools](#tool-orchestration).

## Features

### Batch Processing (50% Cost Savings)

Process large workloads at half the cost using the batch APIs of OpenAI and Anthropic:

```typescript
import { createBatch } from 'ai-functions'
import 'ai-functions/batch/openai' // Or /anthropic

// Create a batch queue
const batch = createBatch({ provider: 'openai' })

// Add items (deferred, not executed)
const posts = titles.map(title =>
  batch.add(`Write a blog post about ${title}`)
)

// Submit for batch processing
const { job } = await batch.submit()
console.log(job.id) // batch_abc123

// Wait for results (up to 24hr turnaround)
const results = await batch.wait()
```

A batch can fail after it was sent. Catch the error of `batch.wait()`, or listen to it with `batch.on('error', handler)`.

Call `wait()` right after `submit()`, or add an `error` handler first: a batch that fails before anybody listens is an unhandled rejection.

`ai-functions/batch/google`, `/bedrock` and `/cloudflare` have the same interface, but they send one ordinary request for each item, at the full price. So does the mode `flex` for every provider. For a real batch on Bedrock, `createBedrockBatchJob()` starts a job with files on S3. It returns before the job has results, so no budget counts it.

Or use the `withBatchQueue` helper, which returns the results of the items you return:

```typescript
import { withBatchQueue } from 'ai-functions'
import 'ai-functions/batch/openai' // The default provider

const results = await withBatchQueue(async (batch) => {
  return ['TypeScript', 'React', 'Next.js'].map(topic =>
    batch.add(`Write tutorial about ${topic}`)
  )
})
```

### Retry & Circuit Breaker

Built-in resilience for production workloads:

```typescript
import { withRetry, RetryPolicy, CircuitBreaker, FallbackChain } from 'ai-functions'

// Simple retry wrapper
const reliableAI = withRetry(myAIFunction, {
  maxRetries: 3,
  baseDelay: 1000,
  jitter: 0.2,  // Prevent thundering herd
})

// Advanced retry policy
const policy = new RetryPolicy({
  maxRetries: 5,
  baseDelay: 1000,
  maxDelay: 30000,
  jitterStrategy: 'decorrelated',
  respectRetryAfter: true,  // Honor rate limit headers
})

await policy.execute(async () => {
  return await ai`generate content`
})

// Circuit breaker for fail-fast
const breaker = new CircuitBreaker({
  failureThreshold: 5,
  resetTimeout: 30000,
})

await breaker.execute(async () => {
  return await ai`generate content`
})

// Model fallback chain
const fallback = new FallbackChain([
  { name: 'claude-sonnet', execute: () => generateWithClaude(prompt) },
  { name: 'gpt-4o', execute: () => generateWithGPT(prompt) },
  { name: 'gemini-pro', execute: () => generateWithGemini(prompt) },
])

const result = await fallback.execute()
```

### Caching

Avoid redundant API calls with intelligent caching:

```typescript
import { GenerationCache, EmbeddingCache, withCache, MemoryCache } from 'ai-functions'

// Generation cache
const cache = new GenerationCache({
  defaultTTL: 3600000, // 1 hour
  maxSize: 1000,       // LRU eviction
})

// Check cache first
const cached = await cache.get({ prompt, model: 'sonnet' })
if (!cached) {
  const result = await write(prompt, { model: 'sonnet' })
  await cache.set({ prompt, model: 'sonnet' }, result)
}

// Embedding cache with batch support
const embedCache = new EmbeddingCache()
const { hits, misses } = await embedCache.getMany(texts, { model: 'text-embedding-3-small' })

// Wrap any function with caching
const cachedGenerate = withCache(
  new MemoryCache(),
  generateContent,
  { keyFn: (prompt: string) => prompt, ttl: 3600000 }
)
```

`cacheMiddleware()` and `embeddingCacheMiddleware()` do the same for a model of the AI SDK. Their key has the name of the provider, but not its base URL or its account. So two of them share answers if they use the same middleware or store. To keep them apart, give each provider its own `name`, or set `keyHash`.

### Budget Tracking

Monitor and limit spending:

```typescript
import { BudgetTracker, withBudget, BudgetExceededError } from 'ai-functions'

// Create a budget tracker
const tracker = new BudgetTracker({
  maxTokens: 100000,
  maxCost: 10.00,  // USD
  alertThresholds: [0.5, 0.8, 0.95],
  onAlert: (alert) => {
    console.log(`Budget ${alert.type} at ${alert.threshold * 100}%`)
  },
})

// Record usage
tracker.recordUsage({
  inputTokens: 1500,
  outputTokens: 500,
  model: 'claude-sonnet-4-20250514',
})

// Check remaining budget
console.log(tracker.getRemainingBudget())
// { tokens: 98000, cost: 9.988 }

// Use with automatic tracking
const result = await withBudget({ maxCost: 5.00 }, async (tracker) => {
  // All AI calls within this scope are tracked
  return await ai`generate content`
})
```

**`withBudget()` counts the calls of this package by itself**: `generateText()`, `generateObject()`, streams, templates, `.map()`, batches and `AgenticLoop`.

- **When it stops:** the limit is checked before each request to a model, also between the steps of a call with tools. Once nothing is left, the call throws a `BudgetExceededError` and sends nothing. The request that passes the limit still gives its answer, and so do requests that are already on their way, so the total can end above the limit.
- **In `.map()`**, the `BudgetExceededError` has the `results` that there are. With a new budget, `resolve()` on the same map asks only for the rest. What the callback itself awaited or streamed stays failed, although nothing was sent for it: call `.map()` again for those items.
- **What counts:** every answer, also one that was cut off or does not fit the schema. A request that failed without an answer counts nothing. When all readers of a `.stream()` stop and nobody waits for its `result`, its request is cancelled. For a stream that is not read to its end, and for an answer of a batch or an `AgenticLoop` step without token counts, an estimate counts. A stream that the callback of `.map()` starts and leaves open is read to its end, so its real usage counts. An answer from `cacheMiddleware()` counts nothing.
- **Nested budgets** each count what is inside them, and the limit of each one stops it.
- **Not counted:** embeddings, and calls that you make with other libraries. Give those to `tracker.recordUsage()`, as below.
- **`recordUsage()` always counts**, so do not use it for the calls that `withBudget()` counts. They would count twice, and the first time there is a warning. With `budgetMiddleware()` for the same budget, a call still counts once. Both throw as soon as a limit is passed.
- **Calls inside a model or a middleware** count as calls of their own, such as a guardrail that asks another model first. So a model of your own whose `doGenerate` only passes on to `generateText()` counts twice.
- **`AgenticLoop`:** the `usage` that `generate` returns is for the whole step. What calls inside `generate` have counted already does not count again, so include their usage. Set `modelId` next to `generate`, or the price of an unknown model counts.
- **A batch provider of your own** that calls this package should give the `usage` of those calls in its results. Without it, an estimate counts where it is higher than what the calls have counted.
- **Prices of batches:** a batch at OpenAI or Anthropic counts at half of the list price, as they document it, with the tokens of the cache. Cached tokens cost as much as other input in batches of OpenAI models for which it lists no other price, such as `gpt-4o`. The full price counts at another base URL, for a model whose price is unknown, and with all other providers. A price in `customPricing` counts as it is, without the discount. An adapter of your own can have a `pricing(model)`. A copy such as `{ ...openaiAdapter, submit }` has the discount too, so add `pricing: undefined` if your `submit` sends ordinary requests.
- **Names that are aliases too:** `o1` has the price of the model that `language-models` gives for it now. `openai:o1`, a model object such as `openai('o1')` and a batch with `model: 'o1'` ask OpenAI for o1 itself, so that price counts. For a model object that you record yourself, give `recordUsage()` its `provider` too: `{ model: model.modelId, provider: model.provider }`. For `findModelPricing()`, `catalogName(model.modelId, model.provider)` gives the name to ask for. For `AgenticLoop`, set a `modelId` such as `openai/o1`.
- **A key in `customPricing`** must be exactly the name of the model in the call, or the one that the provider gets. For the call `openai:o1`, the keys `o1` and `openai:o1` count, and `openai/o1` does not.
- **Tokens from a cache** and tokens written to it have their own prices, if the price list has them and the answer tells them apart. What Claude keeps for an hour costs twice the price of the input, or `cacheWrite1hInputPricePerMillion` of your own.
- **Faster tiers and regions** cost more than the list price, and a budget counts that where the answer or the request tells it: fast mode of Claude and OpenAI (`priority` there too), `inference_geo: 'us'` of Claude, and the addresses of OpenAI for a region, such as `https://eu.api.openai.com/v1`, in the settings of `ai-providers`. A price in `customPricing` counts as it is. For `recordUsage()`, `cacheTokens()` has them as `serviceTier` and `isRegional`.
- **Where a cost budget can stop too late.** These are the cases we know:
  - From GPT-5.6 on, tokens that OpenAI writes to its cache cost 1.25 times the input, or 2.5 times for 12 hours. `@ai-sdk/openai` 2, which `ai-providers` uses, does not report them, so outside of batches they count as other input. This holds for these models on Bedrock too.
  - `@ai-sdk/amazon-bedrock` 3 does not say which tokens Claude keeps for an hour (`ttl: '1h'`), so they count at the price for 5 minutes, which is 37.5% lower.
  - A model that you create yourself with `@ai-sdk/openai` and the address of a region counts at the list price. For models from March 5, 2026 on, OpenAI charges 10% more there.
  - With the Chat Completions API of OpenAI, `@ai-sdk/openai` 2 does not report the tier. A budget counts fast mode only if the request asks for it, not if only the settings of the project do.
  - OpenAI charges 10% more with FedRAMP and 40% more with Private Inference. The Priority tier costs up to 2 times the price at Google, and more than the price on Bedrock too. On Microsoft Foundry, Claude costs 10% more in a US data zone. A budget does not see any of these, so they count at the list price.
  - A `-fast` model of Claude on Microsoft Foundry has no known price, so that of an unknown model counts, with a warning.
  - A stream that breaks off at the address of a region counts without the 10%, because the usage comes at its end.
  - A stream that breaks off counts a faster tier or a region only if its request asks for it, and not with a provider name of your own for Claude.
  - Fees that are not for tokens do not count, such as those for each web search and for the time that Gemini keeps a cache.
  - Audio tokens count at the price of text. For many models, they cost more.
  - For all of them, set a lower `maxCost`, or a higher price in `customPricing`.
- **Flex prices** of OpenAI, Google and Bedrock are half of the list price. A budget counts the full price for them, so it can stop too early.
- **On Workers AI**, cached tokens have their own price only in a batch. In other calls they count as other input, so a budget can stop too early.
- **In a Cloudflare Worker**, this package needs the compatibility flag `nodejs_compat`. In another runtime without `AsyncLocalStorage`, `withBudget()` warns once and counts only what you record.

```typescript
import OpenAI from 'openai'

const openai = new OpenAI()

await withBudget({ maxCost: 5.00 }, async (tracker) => {
  const story = await write`a story about a lighthouse` // Counts by itself

  // A call of another library: record it
  const { usage } = await openai.responses.create({ model: 'gpt-4o', input: `Review: ${story}` })
  tracker.recordUsage({
    inputTokens: usage?.input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    model: 'gpt-4o',
  })
})
```

**OpenRouter says what a call cost.** `reportedCost(providerMetadata)` reads the amount from a result or a step. It counts instead of the price list and of `customPricing`. The price list can be too low, because OpenRouter has several hosts for a model. With a tracker of your own, outside `withBudget()`:

```typescript
import { BudgetTracker, cacheTokens, generateText, reportedCost } from 'ai-functions'

const tracker = new BudgetTracker({ maxCost: 10.00 })
const { steps } = await generateText({ model: 'deepseek/deepseek-chat', prompt, tools, maxSteps: 5 })
for (const step of steps) {
  tracker.recordUsage({
    inputTokens: step.usage.inputTokens ?? 0,
    outputTokens: step.usage.outputTokens ?? 0,
    ...cacheTokens(step), // The tokens from a cache have their own price
    model: 'deepseek/deepseek-chat',
    reportedCost: reportedCost(step.providerMetadata), // Without one, the price list counts
  })
}
```

`withBudget()` and `budgetMiddleware()` do this by themselves. With your own provider key at OpenRouter, the amount is its fee plus the price of the provider.

### Tool Orchestration

Let a model call tools until it has the result:

```typescript
import { defineFunction } from 'ai-functions'

const research = defineFunction({
  type: 'agentic',
  name: 'research',
  args: { question: 'What to find out' },
  returnType: { answer: 'The answer', sources: ['URLs that support it'] },
  instructions: 'Answer the question with the tools.',
  tools: [
    {
      name: 'search',
      description: 'Search the web. Arguments: { "query": string }',
      parameters: { type: 'object', properties: { query: { type: 'string' } } },
      handler: async (input) => searchWeb((input as { query: string }).query),
    },
  ],
  maxIterations: 10, // Model calls before it throws. 10 is the default
})

const { answer } = await research.call({ question: 'How many people live in Tokyo?' })
```

A result counts only when the model asks for no other tool in the same answer. If it still asks for one in the last call, the function throws, and that tool does not run. An error that a tool throws ends the function too. To let the model go on, return the error from the `handler`.

### Limits: `maxTokens` and `maxSteps`

```typescript
import { generateText, OutputLimitError, write } from 'ai-functions'

try {
  const story = await write('A story about a lighthouse', { maxTokens: 4000 })
} catch (error) {
  // The model reached the limit before the end. `text` is the JSON or the text until then
  if (error instanceof OutputLimitError) console.log(error.text)
}

const { text, totalUsage } = await generateText({
  model: 'sonnet',
  prompt: 'What is the weather in Rome?',
  tools,
  maxSteps: 5, // At most 5 calls of the model. Without it, the model does not see what a tool returns
})
```

- **The thinking of a model counts too**, so leave room for it in `maxTokens`.
- **An answer that was cut off** throws an `OutputLimitError`. `generateText()` and `streamText()` give the text instead, with `finishReason: 'length'`, and write a warning to the console.
- **An answer that a filter blocked, or that the model refused,** throws a `BlockedAnswerError`. A stream gives its parts first and throws at the end. The error has the `reason` of the provider, such as `SAFETY` or `refusal`, and the `text` until then. The body of `toTextStreamResponse()` fails too, so an HTTP client sees it. Two things of the AI SDK end normally: `fullStream`, and the other response methods, such as `toUIMessageStreamResponse()`. There, look at `finishReason`, or `await` the `text` of the result, which rejects. A guardrail of Amazon Bedrock that only masks values looks the same: turn on its trace, and you get the masked answer.
- **A stream that breaks off** ends with a `BrokenStreamError`, for example when the connection is lost, or closes before the model said that it is done. It has the `text` until then. If the model gives no reason for the end, you get the text with a warning, because it may not be complete. A stream that you abort ends without an error, except in the callback of `.map()`: there its item fails, because the answer is not complete.
- **Without `maxTokens`**, the default of the provider counts. For Claude, `@ai-sdk/anthropic` sends the limit of the model from version 2.0.118 on. An older version sends only 4096 tokens for a model that it does not know.
- **For costs, use `totalUsage`.** `usage` has only the last call of the model.

## Configuration

### Global Configuration

```typescript
import { configure } from 'ai-functions'

configure({
  model: 'claude-sonnet-4-20250514',
  provider: 'anthropic',
  batchMode: 'auto',  // 'auto' | 'immediate' | 'flex' | 'deferred'
  flexThreshold: 5,   // Use flex for 5+ items
  batchThreshold: 500, // Use batch API for 500+ items
})
```

`model`, `provider` and the batch settings count only for the prompts in the callback of `.map()`. Every other call uses `sonnet`, unless you give it a model: `write('a poem', { model: 'opus' })`. The same holds for `withContext()` and the environment variables below. The batch and flex APIs also need the entry of the provider, such as `import 'ai-functions/batch/anthropic'`. Without it, `.map()` warns and sends the requests at once, at the full price.

### Scoped Configuration

```typescript
import { list, withContext, write } from 'ai-functions'
import 'ai-functions/batch/openai'

const posts = await withContext(
  { provider: 'openai', model: 'gpt-4o', batchMode: 'deferred' },
  async () => list`10 blog titles`.map(title => write`blog post: ${title}`)
)
```

With `budget`, the calls inside have a limit, as in `withBudget()`: `withContext({ model: 'sonnet', budget: { maxCost: 0.50 } }, fn)`. It takes `maxTokens`, `maxCost`, `alertThresholds`, `onAlert` and `customPricing`. A budget in `configure()` has no effect and is deprecated. With `budget`, a template that `fn` returns without `await` comes back as a plain promise, so it has no `.map()` or `.stream()`: use those inside `fn`.

### Environment Variables

```bash
AI_MODEL=claude-sonnet-4-20250514
AI_PROVIDER=anthropic
AI_BATCH_MODE=auto
AI_FLEX_THRESHOLD=5
AI_BATCH_THRESHOLD=500
AI_BATCH_WEBHOOK_URL=https://api.example.com/webhook
```

## Schema-Based Functions

Create typed AI functions with simple schemas:

```typescript
import { AI } from 'ai-functions'

const ai = AI({
  recipe: {
    name: 'Recipe name',
    servings: 'Number of servings (number)',
    ingredients: ['List of ingredients'],
    steps: ['Cooking steps'],
    prepTime: 'Prep time in minutes (number)',
  },
  storyBrand: {
    hero: 'Who is the customer?',
    problem: {
      internal: 'Internal struggle',
      external: 'External challenge',
      philosophical: 'Why is this wrong?',
    },
    guide: 'Who helps them?',
    plan: ['Steps to success'],
    callToAction: 'What should they do?',
    success: 'What success looks like',
    failure: 'What failure looks like',
  },
})

// Fully typed results
const recipe = await ai.recipe('Italian pasta for 4 people')
// { name: string, servings: number, ingredients: string[], ... }

const brand = await ai.storyBrand('A developer tools startup')
// { hero: string, problem: { internal, external, philosophical }, ... }
```

## Define Custom Functions

```typescript
import { define, defineFunction } from 'ai-functions'

// Auto-define from name and example args
const planTrip = await define('planTrip', {
  destination: 'Tokyo',
  travelers: 2
})

// Or define explicitly with full control
// The types of the arguments and the result come from the schemas, so maxLength is a number
const summarize = defineFunction({
  type: 'generative',
  name: 'summarize',
  args: { text: 'Text to summarize', maxLength: 'Max words (number)' },
  output: 'string',
  returnType: 'The summary',
  promptTemplate: 'Summarize in {{maxLength}} words: {{text}}',
})

// Use the defined functions
const trip = await planTrip.call({ destination: 'Paris', travelers: 4 })
const summary = await summarize.call({ text: longArticle, maxLength: 100 })
```

### The four Function kinds

`defineFunction` accepts a discriminated union (`FunctionDefinition`). Each `type` has a distinct execution contract:

| `type` | Meaning | At call time |
|--------|---------|--------------|
| `code` | **Deterministic handler** — a fetch/transform/rule | Runs your `handler` (or inline `code` body). **No model.** |
| `generative` | One-shot generation | `generateObject` / `generateText` |
| `agentic` | Plan-execute-observe tool loop | Iterative model + tool calls |
| `human` | Human/approval step | Generates channel UI, returns a pending result |

```typescript
// Code = deterministic. Supply a handler (or an inline `code` string).
const calculateTax = defineFunction({
  type: 'code',
  name: 'calculateTax',
  args: { amount: 'Amount (number)', rate: 'Rate (number)' },
  handler: ({ amount, rate }) => amount * rate, // runs every call, no LLM
})
await calculateTax.call({ amount: 100, rate: 0.2 }) // => 20
```

> **Migration (breaking, as of this release):** previously `type: 'code'` LLM-**generated** code at call time. `Code` is now **deterministic** — it requires a `handler` or inline `code` body and never calls a model. A `code` function with neither now throws.
>
> If you relied on the old behavior (have a model *author* code), use the new explicit `generateCode()` export, or a `generative` function whose output is source text:
>
> ```typescript
> import { generateCode } from 'ai-functions'
> const src = await generateCode(
>   { name: 'fib', args: { n: '(number)' }, language: 'typescript' },
>   { n: 10 }
> ) // => string of generated source
> ```
>
> The `generate('code', prompt)` primitive is unchanged — it is a string-prompt code-authoring helper, distinct from the `FunctionDefinition` union.

#### Network access of the code

An inline `code` body, and the code that a model writes for `generateAndRunCode()`, run in the sandbox of [`ai-evaluate`](../ai-evaluate). **By default they can reach the network.** On Node, that includes `localhost` and the private network of your machine. Set `fetch: false` for code that you do not trust, or give a list of hosts:

```typescript
import { generateAndRunCode } from 'ai-functions'

const { value } = await generateAndRunCode(
  { name: 'fib', args: { n: '(number)' }, fetch: false }, // or ['api.example.com']
  { n: 10 }
)
```

`define(name, args)` lets a model choose the kind. It can choose wrongly: if it takes `approveRefund` for `generative`, a model writes the approval. Define a function that needs a person with `define.human()`.

It can also decide on a code function, for which a model writes the code. Give `fetch` as the third argument:

```typescript
const addTax = await define('addTax', { amount: 100, rate: 0.2 }, { fetch: false })
```

If `addTax` is already defined as a code function with another `fetch`, this throws. The smart proxy (`aiProxy.addTax({ … })`) defines functions in the same way, but has no such option: there, the code gets the default network, unless you call `define()` with `fetch` first.

A `handler` is your own function: it does not run in the sandbox, and `fetch` has no effect on it.

`createDigitalObjectsRegistry()` stores `fetch` with the function. When you store a function again, the new definition counts, also after a restart: without `fetch`, the code can reach the network, even if the older definition had `fetch: false`.

A name has one function there. When you store it as another kind, such as `human` instead of `code`, the new one replaces the old one, also after a restart.

## API Reference

### Smaller Entries

`ai-functions` contains everything, also a code sandbox with a large WebAssembly file. In a Worker, import from a smaller entry if that has what you need:

| Entry | Exports |
|-------|---------|
| `ai-functions/generate` | `generateObject()`, `generateText()`, `streamObject()`, `streamText()`, `OutputLimitError`, `BlockedAnswerError`, `BrokenStreamError`, `BudgetExceededError`, `cutOffReason()` |
| `ai-functions/schema` | `schema()`, `SimpleSchema` |

### Core Primitives

| Function | Description | Returns |
|----------|-------------|---------|
| `ai` | General-purpose generation with the fields that you read | A promise for each field. Without one: `Promise<{ result }>` |
| `write` | Generate text content | `Promise<string>` |
| `list` | Generate a list of items | `Promise<string[]>` |
| `lists` | Generate multiple named lists | A promise for each list that you read |
| `is` | Boolean yes/no checks | `Promise<boolean>` |
| `do` | Describe how to do a task. Does nothing | `Promise<{ summary, actions }>` |
| `extract` | Extract structured data | `Promise<T[]>` |
| `summarize` | Summarize content | `Promise<string>` |
| `code` | Generate code | `Promise<string>` |
| `decide` | Choose between options | `(...options) => Promise<T>` |
| `ask` | Write a question for a person. Asks nobody | `Promise<HumanResult>`, always `pending` |
| `approve` | Write an approval request. Asks nobody | `Promise<HumanResult>`, always `pending` |
| `review` | Write a review request. Asks nobody | `Promise<HumanResult>`, always `pending` |

#### `ask`, `approve` and `review` ask nobody

They only write the request, which you then send yourself:

```typescript
const { pending, requestId, text, artifacts } = await approve('Refund $500 to Ann?', {
  channel: 'email',
})
// pending: always true
// requestId: an ID that this package makes, to match the answer with the request
// text: the request
// artifacts: { emailHtml }, the request for the channel
```

There is never a `response`, `respondedBy` or `respondedAt`, because a model cannot answer for a person. The result is an object, so do not write `if (await approve(…))`: that is always true.

To ask a person and get the answer, use `ask` and `approve` of [`digital-workers`](../digital-workers), or [`human-in-the-loop`](../human-in-the-loop). A function that you define with the type `human` also asks nobody: check its result with `isPendingHumanResult()`.

### Batch Processing

| Export | Description |
|--------|-------------|
| `createBatch()` | Create a batch queue for deferred execution |
| `withBatchQueue()` | Execute operations in batch mode |
| `BatchQueue` | Class for managing batch jobs |

### Resilience

| Export | Description |
|--------|-------------|
| `withRetry()` | Wrap function with retry logic |
| `RetryPolicy` | Configurable retry policy |
| `CircuitBreaker` | Fail-fast circuit breaker |
| `FallbackChain` | Model failover chain |

### Caching

| Export | Description |
|--------|-------------|
| `MemoryCache` | In-memory LRU cache |
| `GenerationCache` | Cache for generation results |
| `EmbeddingCache` | Cache for embeddings |
| `withCache()` | Wrap function with caching |

### Budget & Tracking

| Export | Description |
|--------|-------------|
| `BudgetTracker` | Track token usage and costs |
| `withBudget()` | Execute with budget limits |
| `RequestContext` | Request tracing and isolation |

### Configuration

| Export | Description |
|--------|-------------|
| `configure()` | Set defaults for the prompts in a callback of `.map()` |
| `withContext()` | Scoped configuration |
| `getContext()` | Get current context |

## Related Packages

- [`ai-providers`](../ai-providers) - Provider integrations
- [`language-models`](../language-models) - Model aliases and configuration

## License

MIT
