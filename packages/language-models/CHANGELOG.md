# language-models

## 2.7.0

### Minor Changes

- 31eb311: **Breaking:** 13 aliases give another model, because OpenRouter no longer has the one that they gave. So they answer differently, and most cost more or less than before. For one certain model, use its full ID.

  Only a bare alias changes. A name with the provider, such as `openai:o1`, a model object such as `openai('o1')`, and the `model` of a batch go to the provider as they are. They still ask for the old model, which OpenAI has shut down.

  | Alias                             | Model before                   | Model now                       | Input before → now | Output before → now |
  | --------------------------------- | ------------------------------ | ------------------------------- | ------------------ | ------------------- |
  | `o1`                              | `openai/o1`                    | `openai/gpt-6.2-sol`            | $15 → $2           | $60 → $10           |
  | `o3`                              | `openai/o3`                    | `openai/gpt-6.2-sol`            | $2 → $2            | $8 → $10            |
  | `o3-mini`                         | `openai/o3-mini`               | `openai/gpt-6.1-terra`          | $1.10 → $1         | $4.40 → $5          |
  | `o4-mini`                         | `openai/o4-mini`               | `openai/gpt-6.1-terra`          | $1.10 → $1         | $4.40 → $5          |
  | `gemini`, `flash`, `gemini-flash` | `google/gemini-2.5-flash`      | `google/gemini-3.5-flash-lite`  | $0.30 → $0.30      | $2.50 → $2.50       |
  | `gemini-pro`                      | `google/gemini-2.5-pro`        | `google/gemini-4-carbon`        | $1.25 → $4         | $10 → $20           |
  | `r1`                              | `deepseek/deepseek-r1`         | `deepseek/deepseek-v4-pro-0813` | $0.30 → $0.66      | $1.20 → $1.98       |
  | `mistral`                         | `mistralai/mistral-large-2411` | `mistralai/mistral-large-4-0`   | $2 → $0.70         | $6 → $2.10          |
  | `codestral`                       | `mistralai/codestral-2501`     | `mistralai/mistral-large-4-0`   | $0.30 → $0.70      | $0.90 → $2.10       |
  | `qwen`                            | `qwen/qwen3-235b-a22b`         | `qwen/qwen3-235b-a22b-2507`     | $0.18 → $0.14      | $0.54 → $0.80       |
  | `grok`                            | `x-ai/grok-3`                  | `x-ai/grok-4.7`                 | $3 → $2            | $15 → $6            |

  The prices are for a million tokens. That of `r1` is twice as high from 01:00 to 04:00 and from 06:00 to 10:00 UTC on weekdays, and budgets do not count that. `o1`, `o3`, `o3-mini` and `o4-mini` cost more for prompts above 272,000 tokens, and `grok` for those from 200,000 tokens on. `mistral`, `codestral` and `grok` now think before they answer, and those tokens count as output. `qwen` no longer does.

  **Breaking:** the last model of the fallback chains of `policyFor()`, such as that of `sonnet`, is `google/gemini-4-carbon` ($4 and $20) in place of `google/gemini-2.5-pro` ($1.25 and $10).

  `findModelPricing('o1')` and budgets give a bare alias the price of its new model, and `openai/o1` or `openai:o1` that of the old one. A budget counts a model that was asked for under its own name at its own price: `openai:o1`, a model object and a batch with `model: 'o1'` cost $15 and $60. `customPricing` still comes first. If you record such a call yourself, give `recordUsage()` the new field `provider` too: `{ model: model.modelId, provider: model.provider }`. For `findModelPricing()`, the new `catalogName(model.modelId, model.provider)` gives the name to ask for. Budgets now also give `sonar` from `@ai-sdk/perplexity` the price of Sonar, not of Sonar Pro.

  `surcharge()` counts an alias as the model that it gives, so `gpt` and `openai:gpt` no longer have the 10% for a region, which GPT-4o does not cost.

  The fallback chains of `policyFor()` leave out models that OpenRouter no longer has, and for a text model those that give images or sound. So `gpt` tries `openai/gpt-5.1-codex` in place of `openai/gpt-5.1-chat`, at the same price.

- fa4a4ea: Batches of Claude without `maxTokens` let the model give as much as it can, such as 128,000 tokens for `claude-opus-5-6`, in place of 4096. An answer longer than that failed. This is for the Anthropic Batch API, for Claude behind the Cloudflare AI Gateway, and for `createBedrockBatchJob()`. You pay only for the tokens that the model gives, but a long answer can now cost more. Set `maxTokens` for a lower limit.

  - OpenAI models behind the Cloudflare AI Gateway get no limit without `maxTokens`, as with OpenAI itself.
  - Models of Workers AI, and calls of Bedrock outside a batch job, keep 4096. Bedrock takes the whole limit from your quota of tokens per minute when a call starts, so a high limit would let fewer calls run at once.

  The type `ModelInfo` of `language-models` has `top_provider`, with `max_completion_tokens`. The data had it already.

- 32d94e3: **Breaking:** With Anthropic and Bedrock, `usage.inputTokens` of a model from `ai-providers` is now the whole prompt, as with the other providers. It left out the tokens that the provider read from its cache or wrote to it. So with a cache, the budgets of `withBudget()` and `budgetMiddleware()` and the `cost-incurred` events of `services-as-software` were far too low there. They are now higher, and a budget that was enough can now stop a run. If you add `cachedInputTokens` or `cacheCreationInputTokens` to `inputTokens` yourself, remove that. A model that you create yourself with version 2 of `@ai-sdk/anthropic` or version 3 of `@ai-sdk/amazon-bedrock` still leaves them out of its usage.

  Tokens from a cache and tokens written to it now have their own prices, if the price list has them and the usage tells them apart from the others. Else they have the price of the input. For OpenAI and Google, this makes the costs with a cache lower. The price for writing is that for the shortest time, except the hour of Anthropic. A price for writing that is below that of the input, as the list has for Gemini, does not count.

  The batches of Anthropic, Bedrock and Claude on Cloudflare count the cache in the same way: `usage.promptTokens` is the whole prompt, with the parts `cachedInputTokens` and `cacheWriteInputTokens` if there are any. The batches of OpenAI and Google have these parts too, so their costs with a cache are lower. An answer that ends in an error because the package of the provider cannot read it counts its cache too.

  `budgetMiddleware()` counted nothing if `wrapLanguageModel()` got a model of AI SDK 5 directly, such as one from `ai-providers`. Now it counts it.

  In `ai-functions`, `recordUsage()` takes these tokens as `cachedInputTokens` and `cacheWriteInputTokens`, which are parts of `inputTokens`. The new `cacheTokens()` reads them from the result or the step of a call. A price has the optional `cachedInputPricePerMillion` and `cacheWriteInputPricePerMillion`, and `findModelPricing()` gives them from the catalog. For your own prices without them, all input tokens have the same price.

  In `language-models`, the type of `pricing` has `input_cache_read` and `input_cache_write`.

- f839a62: **Security, Breaking:** the batches of OpenAI and Anthropic refuse an ID that could change the address of a request, before any request: one with `/`, `\`, `?`, `#`, `%` or a control character, or `.` and `..`. No batch has such an ID.

  `language-models/addresses` has `changesAddress()` for this.

- fc36887: **Security:** a second check of the address of a request with a key. Since 2.6.0, the name of a model cannot change this address. The notes of 2.6.0 say which names are refused, and which keys to replace if others could choose the model.

  - `ai-providers` and the batches of Google and Bedrock now also send no key to an address outside of the base URL or gateway URL, whatever the reason. `video()` of `digital-workers` sends nothing outside of its gateway.
  - **Breaking:** batches with the provider `cloudflare` refuse the same names as those of Google and Bedrock.
  - **Breaking:** `resolveWithProvider()` of `language-models` throws for such a name on Workers AI, such as one that starts with `@cf/`. For other names it does not check this.
  - The new `language-models/addresses` has the checks: `checkModelName()` and `checkAddress()`. Use them if you put a name in an address yourself.

- 0793b08: A model on Cloudflare Workers AI is known by each form of its name: `@cf/…`, `@hf/…`, and both after `workers-ai/`, `workers-ai:`, `cloudflare/` or `cloudflare:`.

  - `model()` and `embeddingModel()` of `ai-providers` ask Cloudflare for it. Before, `model()` sent most of these names to OpenRouter, in the Worker of `ai-providers` also those with `cloudflare:`. The models need `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.
  - Batches with the provider `cloudflare` send `@hf/…` to Workers AI and not to OpenAI.
  - `resolveWithProvider()` gives the provider `cloudflare` and the name without the prefix.
  - `workersAIName()` is new, also in `language-models/workers-ai` without the list of models.

  Breaking: `workers-ai/meta/x` throws, because Workers AI has no model with such a name. Write `workers-ai/@cf/meta/x`.

- 7b80f86: The native ID of `amazon/nova-premier-v1` no longer has a tab at its end.

### Patch Changes

- ffe2dd0: Results that nobody produced are no longer reported.

  **Breaking:** in `services-as-software`, an agentic step with `mode: 'supervised'` emits no `evaluator-signoff` event with the verdict `advisory`, because no reviewer gave one. It asks a person for an approval instead. The verdict of an `EvaluatorPanel` has `estimated: true` if a model call reported neither its cost nor its tokens.

  **Breaking:** `DO()` of `digital-objects` throws where it returned a stand-in or did only log:

  - `call()` rejects for a generative function. It returned an object with `_generate: true`. Read the definition from `functions[name]` and give it to a model yourself.
  - `$.cascade()` and `$.search()` reject, and `$.emit()` throws. An event handler runs after the record is stored. If it stops at one of these, `create()`, `put()` and `delete()` still succeed, and the console gets a warning. The rest of the handler does not run. The same holds for any other error of an async event handler, which was an unhandled rejection. A promise that a handler returns is now followed, so a lazy one starts. Any other error of a handler that is not async still reaches the caller, although the record is stored.
  - A function that `DO.parse()` read from text throws when it is called. It returned an object with `_execute: true`. `bind()` throws for a parsed migration and does not record its version. If an earlier version bound a parsed definition, its migrations are recorded but never ran. Run them once yourself. A parsed event handler is skipped with a warning in the console.

  `toJSON()` of a parsed definition gives the text of its functions again, and not the source of a wrapper.

  **Breaking:** in the memory provider of `ai-database`, vectors from a word table no longer replace the embeddings of an `embeddingProvider`, or of ai-functions with `useAiFunctions`, when these fail. A semantic or hybrid search throws, and so does `create()` when it must search for a `~>` or `<~` field. A record is stored without an embedding, and the logger gets a warning. A semantic search does not find that record until you update it while the provider works. A hybrid search finds it only by its words.

  **Breaking:** `db.generate()` of `ai-database` asks a model for the described fields and required relations that `data` leaves out, as `db.Post.create()` does, and throws if the model fails. Before, it stored only `data`. A field with only a type, such as `'string'`, stays empty. With a `count` above 1 it creates the records one after another and returns an array. If one fails, the earlier ones stay, and it throws a `PartialGenerationError` with them in `created`. It throws for a type that is not in the schema.

  `language-models` has the list price of Gemini 3 Flash on Vertex: $0.50 and $3 for a million tokens, and half of that in a batch. It had the price of Gemini 3.1 Flash-Lite, which is half as much.

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

### Minor Changes

- 4ad7d69: Workers that bundle `language-models` now start. The package read its model list from a file
  through `import.meta.url`, which is undefined in a bundled Worker, so the Workers of
  `autonomous-agents`, `ai-providers` and `ai-props` failed at startup. The list is now an
  ordinary module that Node.js, bundlers and Workers can import. No host needs to change anything.

  `data/models.json` and `dist/data/` are gone from the package. Use `list()` instead; neither was
  an export.

- af0e825: `pnpm fetch-models` reads native model IDs from OpenRouter's current catalog address, because the old one returns 404. It stops and changes nothing if it cannot read them, or if a model would lose its native ID. It no longer takes the ID of a variant such as `:extended` for the standard model, or a native ID that belongs to a model with another price.
- ad9b848: `openai/gpt-4o` now goes to OpenAI as `gpt-4o`. The model list had the ID of the `:extended` variant, `gpt-4o-64k-output-alpha`, so a direct call asked for a model that most accounts cannot use.
- 6865a56: Budgets count the higher price that some models have for long prompts: Claude Haiku 5.5 above 100,000 tokens, GPT-5.4 and later above 272,000, Gemini 3.1 Pro above 200,000, Grok from 200,000, and some Qwen models. A `maxCost` counted up to five times too little for such a request, so it now stops earlier.

  `ModelPricing` has the new optional field `longPrompts`, which `findModelPricing` fills and `customPricing` accepts. The price depends on the prompt of one request, so call `recordUsage()` once per request and not with a sum.

  The cost of an `Agentic` step in `services-as-software` gets the price of each model call by the prompt of that call, not by the sum of its calls.

- 761e422: The model list is that of 22 December 2026: 393 new models, among them Claude Opus 5.6, Sonnet 5.6,
  Haiku 5.5 and Fable 5.2, GPT-6.3 and Gemini 4, and the current prices of the others. Llama 4 Maverick
  (`llama`) now counts $0.35 and $1 per million tokens instead of $0.136 and $0.68, Llama 3.3 70B
  (`llama-70b`) $0.59 and $0.79 instead of $0.108 and $0.32.

  No name moves to another model: the aliases, partial names such as `claude-opus` and the fallback
  chains of known models stay as they were, except that `gpt-oss-20b` now falls back to
  `gpt-oss-120b` before `gpt-oss-120b:exacto`. Name a newer model in full, such as `claude-opus-5.6`.

  A short name that found nothing before finds a new model only if a single normal one fits:
  `gemini-3.8` is `gemini-3.8-flash`. `gpt-6` or `claude-fable` could be several models, so `resolve()`
  returns them unchanged, as before. New aliases are names that the makers document: `gpt-5.6` is
  `gpt-5.6-sol`, `deepseek-flash` is `deepseek-v4.1-flash-1214`, `mistral-medium-latest` is
  `mistral-medium-3-5`, `codestral-latest` is `codestral-2508`, and `grok-4.7-latest` is `grok-4.7`, as
  for Grok 4.3, 4.5 and 4.6.

  The 240 models that OpenRouter no longer has stay in the list with their last price and the new field
  `delisted: true`. Models that are new to the list have the day in `added`.

- 98bfc10: Budgets and `findModelPricing` assume a price for a part of a model name, and a warning says of which model. `claude-opus` gets the price of the model that `resolve()` finds, and `gpt-6`, for which it finds none, the highest input plus output price of the models that fit. They counted $1 and $3 per million tokens before. The model is in the new optional field `assumedModel` of `ModelPricing`, and `modelsFor()` of `language-models` lists all that a short name can mean.

  `deepseek-flash`, the name that DeepSeek uses, counts DeepSeek's price at peak hours: $0.30 and $1.20 per million tokens.

  A model is free only by its full ID or with `:free`. `llama-3.3-70b`, which runs a free variant here, counts the price of the paid model, because the name can come from another host. Without a paid model it has no known price.

  A model that costs a fixed amount per request and nothing per token, such as `google/lyria-4`, has no known price now. It counted as free; now it gets the default price and the warning.

- d6de626: Some models had the native ID of another model, so a direct call used and charged the wrong one. `openai/gpt-5-image`, `openai/gpt-5-image-mini`, `openai/o3-mini-high` and `openai/o4-mini-high` were sent to OpenAI as `gpt-5`, `gpt-5-mini`, `o3-mini` and `o4-mini`. They now go through the gateway under their own names. `openai/gpt-3.5-turbo-0613`, `openai/gpt-4o-2024-08-06` and `perplexity/sonar-pro-search` also lose a wrong native ID. For all seven, `resolveWithProvider()` returns no `providerModelId`.

## 2.5.0

## 2.4.0

## 2.3.0

### Minor Changes

- 2787830: Fold llm-pricing primitive into language-models (consolidate accidentally-scoped @primitives/llm-pricing).

  The canonical LLM model pricing table (rates, tiers, context-tier breakpoints, `priceFor()` cost computation) now lives inside `language-models` under `src/pricing/`. Two ways to import:

  - Subpath: `import { priceFor, PRICING_TABLE } from 'language-models/pricing'`
  - Root: `import { priceFor, PRICING_TABLE } from 'language-models'` (re-exported for convenience)

  The standalone `@primitives/llm-pricing` package is removed — it was accidentally scoped under `@primitives/`, an npm scope we do not own, and was always intended to live alongside the model catalog.

## 2.2.0

### Minor Changes

- Add `ModelPolicy` MDXLD type and per-model policy derivation layer
  (aip-70mk). `policyFor(alias)` returns derived retry, circuit-breaker,
  fallback-chain, and batch-tier data for any catalog model. Heuristics
  encode "frontier providers retry more aggressively", "same-family
  siblings fall back first, sorted by recency then price", and
  "OpenAI/Bedrock are flex-eligible". `ai-functions` reads policy via
  `RetryPolicy.forModel`, `CircuitBreaker.forModel`,
  `FallbackChain.forModel`.

## 2.1.3

### Patch Changes

- Documentation and testing improvements
  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

## 2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0

## 2.0.2

## 2.0.1
