# language-models

## 2.6.0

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
