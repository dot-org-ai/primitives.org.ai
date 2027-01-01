# ai-providers

## 2.7.0

### Minor Changes

- 32d94e3: **Breaking:** With Anthropic and Bedrock, `usage.inputTokens` of a model from `ai-providers` is now the whole prompt, as with the other providers. It left out the tokens that the provider read from its cache or wrote to it. So with a cache, the budgets of `withBudget()` and `budgetMiddleware()` and the `cost-incurred` events of `services-as-software` were far too low there. They are now higher, and a budget that was enough can now stop a run. If you add `cachedInputTokens` or `cacheCreationInputTokens` to `inputTokens` yourself, remove that. A model that you create yourself with version 2 of `@ai-sdk/anthropic` or version 3 of `@ai-sdk/amazon-bedrock` still leaves them out of its usage.

  Tokens from a cache and tokens written to it now have their own prices, if the price list has them and the usage tells them apart from the others. Else they have the price of the input. For OpenAI and Google, this makes the costs with a cache lower. The price for writing is that for the shortest time, except the hour of Anthropic. A price for writing that is below that of the input, as the list has for Gemini, does not count.

  The batches of Anthropic, Bedrock and Claude on Cloudflare count the cache in the same way: `usage.promptTokens` is the whole prompt, with the parts `cachedInputTokens` and `cacheWriteInputTokens` if there are any. The batches of OpenAI and Google have these parts too, so their costs with a cache are lower. An answer that ends in an error because the package of the provider cannot read it counts its cache too.

  `budgetMiddleware()` counted nothing if `wrapLanguageModel()` got a model of AI SDK 5 directly, such as one from `ai-providers`. Now it counts it.

  In `ai-functions`, `recordUsage()` takes these tokens as `cachedInputTokens` and `cacheWriteInputTokens`, which are parts of `inputTokens`. The new `cacheTokens()` reads them from the result or the step of a call. A price has the optional `cachedInputPricePerMillion` and `cacheWriteInputPricePerMillion`, and `findModelPricing()` gives them from the catalog. For your own prices without them, all input tokens have the same price.

  In `language-models`, the type of `pricing` has `input_cache_read` and `input_cache_write`.

- 8833024: Newer Claude models that you call directly, such as `claude-opus-5-6`, get their real output limit without `maxTokens`: 128,000 tokens in place of 4096. `ai-providers` now needs `@ai-sdk/anthropic` 2.0.118 or later in version 2. An older one does not know these models.

  That version also leaves out what these models refuse, such as `temperature`, with a warning, and asks them for an object with a schema instead of a forced tool call.

- a7419a7: An error on the console no longer has all its fields. An HTTP client puts the headers of the request there.

  - `human-in-the-loop` prints the name, message, stack, code, status and cause of what a channel, a handler or `onRequest` threw.
  - The tracking backends of `ai-experiments`, and `createRegistry()` of `ai-providers` with `DEBUG`, print only the name and message, and the code and message of the cause.
  - The sandbox of `ai-evaluate` passes an error that your code logs to the console of the host as its stack only, with the code and message of its cause. The `logs` of the result stay as they are.

  The usual logins of addresses, such as `https://user:password@host`, are left out of these texts.

  The console of the static templates of `ai-evaluate`, also of the files `ai-evaluate/static/*.mjs`, now works as that of `evaluate()`: an error in `logs` has its text and not `{}`, and a circular object does not throw.

- 570eaf2: Budgets and the costs of `services-as-software` now count what a provider charges above the list price for a faster tier or a region. They counted the list price, so a budget could stop too late.

  - **Fast mode of Claude** counts at twice the price, and that of OpenAI (`fast`, `priority`, `ultrafast`) at the price in its list. The answer tells it, or else the request, such as for a stream that breaks off.
  - **`inference_geo: 'us'`** of Claude counts at 1.1 times the price, also in a batch.
  - **The regional addresses of OpenAI**, such as `eu.api.openai.com` in the settings of `ai-providers`, count at 1.1 times the price for models from March 5, 2026 on.

  A price in `customPricing` counts as it is. `cacheTokens()` also returns `serviceTier` and `isRegional` if they raise the price, and `recordUsage()` takes them. The README lists the cases we know that a budget still cannot see. `surcharge()` gives the factor for a cost that you calculate yourself.

- f09b6ed: **Security, Breaking:** the gateway token goes only to gateways of its own account. All accounts of Cloudflare share the host `gateway.ai.cloudflare.com`, and only the host was compared.

  - A `baseUrls` entry for the gateway of another account gets the key of the provider, not the token of `AI_GATEWAY_URL`. If you have such an entry, replace the token, and set the key of that provider. Another gateway of the same account still gets the token.
  - An embedding of Workers AI goes straight to `api.cloudflare.com` if `AI_GATEWAY_URL` is the gateway of another account than `CLOUDFLARE_ACCOUNT_ID`. That gateway got your `CLOUDFLARE_API_TOKEN`. If you do not trust its owner, replace the token.

- bdc75a4: **Security, Breaking:** the OpenAI key no longer goes to OpenRouter. Without `OPENROUTER_API_KEY`, a call to an OpenRouter model sent `OPENAI_API_KEY` to `openrouter.ai`. This includes `sonnet`, which `ai-functions` uses by default.

  What you must do:

  - **Replace the OpenAI key** if `OPENAI_API_KEY` was set and `OPENROUTER_API_KEY` was not, unless you had both `AI_GATEWAY_URL` and a gateway token (`AI_GATEWAY_TOKEN` or `DO_TOKEN`). OpenRouter, llm.do, or the gateway or base URL that you set may have received it. This also holds if you passed `openrouterApiKey: undefined`.
  - **Set `OPENROUTER_API_KEY`**, or `AI_GATEWAY_URL` with a gateway token. Otherwise each call to an OpenRouter model fails before any request, with an `AI_LoadAPIKeyError` that names the variable. This also holds if you had put an OpenRouter key in `OPENAI_API_KEY`.
  - **Set the provider's own key** if you use a gateway token together with a `baseUrls` entry on another host. That host received the gateway token; now it gets the provider's key, as without a gateway. If you do not control that host, replace the gateway token.

  Also, registries with different llm.do addresses or tokens no longer share the connection of the first one. Which provider a model goes to has not changed.

- 0793b08: A model on Cloudflare Workers AI is known by each form of its name: `@cf/…`, `@hf/…`, and both after `workers-ai/`, `workers-ai:`, `cloudflare/` or `cloudflare:`.

  - `model()` and `embeddingModel()` of `ai-providers` ask Cloudflare for it. Before, `model()` sent most of these names to OpenRouter, in the Worker of `ai-providers` also those with `cloudflare:`. The models need `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.
  - Batches with the provider `cloudflare` send `@hf/…` to Workers AI and not to OpenAI.
  - `resolveWithProvider()` gives the provider `cloudflare` and the name without the prefix.
  - `workersAIName()` is new, also in `language-models/workers-ai` without the list of models.

  Breaking: `workers-ai/meta/x` throws, because Workers AI has no model with such a name. Write `workers-ai/@cf/meta/x`.

- f559996: **Security, Breaking:** a redirect no longer takes your keys to another host. `fetch()` removes only `authorization` on the way, so the other host got keys in `x-api-key`, `x-goog-api-key` and `cf-aig-authorization`, and the session token of AWS.

  What you may have to change:

  - **Set the final address** if your gateway or base URL redirects to another host or port. Such a call now fails, with an error that names both. Redirects on the same host, and from http to https there, still work, but not in a browser: it does not tell where a redirect goes, so there every one fails.
  - **Set a key that is not blank.** With a key that is empty or only blanks the call now fails before any request, with an error that names the setting and the variable. If your own server needs no key, set any text, such as `none`. Only at the provider's own address does a blank key in the config give way to the environment variable. With a base URL, a gateway or llm.do it does not, so that server never gets a key that you left blank.
  - **Set a gateway token that is not only blanks.** With such a token the calls through the gateway now fail before any request. In the environment and in the worker, `DO_TOKEN` is used if `AI_GATEWAY_TOKEN` has only blanks. An empty token still means a gateway without a token, which gets the key of the provider.
  - **Set `CLOUDFLARE_API_TOKEN`** for Workers AI, also with a gateway token. Models with the ID `cloudflare:…` sent the word `gateway` as the token, so they failed. Now language models send the token of Cloudflare. They go to Cloudflare directly, or through the gateway that `CLOUDFLARE_AI_GATEWAY` names. That gateway also gets your gateway token, as `cf-aig-authorization`, if `AI_GATEWAY_URL` starts with `https://gateway.ai.cloudflare.com/v1/` and your `CLOUDFLARE_ACCOUNT_ID`; otherwise a gateway with authentication refuses the call. If you call `cloudflareLanguageModel()` yourself, pass `gatewayToken`. Embedding models ask the gateway of `AI_GATEWAY_URL` at `/workers-ai/{model}` with both tokens; the model was missing in that address.

- c0667d9: An address in quotes or `<>` keeps its host in logs and in `thrownMessage()`. With an `@` later in the text, `{"url":"https://example.com","mail":"a@b.co"}` became `{"url":"https://b.co"}`, because all up to the `@` was taken for a login. The same holds for `git+ssh://git@host:org/repo.git`. If a password has the closing quote and then a comma, a bracket or the like in it, what follows can now be shown: encode it in the address. An address without a host in a list, as in `["https://","me@x.com"]`, does not become `https://x.com` either.
- 5da7e13: Budgets and cost events count what OpenRouter charged for a call, not its list price. The list price is often that of the cheapest host, so a call could cost several times as much, and `maxCost` stopped too late.

  - **`ai-providers`** keeps the amount of each OpenRouter answer in `providerMetadata.openrouter.usage`, for texts, objects, streams and each step of a call with tools.
  - **`ai-functions`:** `budgetMiddleware()` counts it. New are `reportedCost(providerMetadata)` and the field `reportedCost` of `recordUsage()` and `recordRequest()`. It counts before `customPricing`. `generateObject()` now returns `providerMetadata` too.
  - **`services-as-software`:** the `cost-incurred` events of generative and agentic steps and the `costUsd` of a review panel use it.

  With your own provider key at OpenRouter, the amount is its fee plus the price of the provider, with its fee per request if it has one. Without a usable amount, or with 0, the price list counts as before.

- ac62e79: The worker sends a language model of Workers AI through the gateway of `AI_GATEWAY_URL`, as it does an embedding. Such calls were missing from the log of the gateway, and its limits did not count them.

  - It does this for a gateway at `gateway.ai.cloudflare.com` of the account in `CLOUDFLARE_ACCOUNT_ID`. With any other `AI_GATEWAY_URL` the calls still go straight to Workers AI.
  - The calls go to `api.cloudflare.com` with the header `cf-aig-gateway-id`, so only `CLOUDFLARE_API_TOKEN` is sent, not the gateway token. The gateway must exist.
  - `cloudflareLanguageModel()` has the option `gatewayId` for this.

### Patch Changes

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- Updated dependencies [fa4a4ea]
- Updated dependencies [32d94e3]
- Updated dependencies [0793b08]
- Updated dependencies [ffe2dd0]
- Updated dependencies [1f33c19]
  - language-models@2.7.0

## 2.6.0

### Minor Changes

- c770190: Declarations now type-check for users who turn `skipLibCheck` off.

  - `getDefaultEmbeddingModel()` in `ai-functions` returns the model object of `ai` 6, whose `EmbeddingModel` type takes no type argument. `.modelId` still works on it.
  - `ai-functions` and `ai-providers` install `@types/json-schema`, which the declarations of the AI SDK need. `ai-tests` installs `@types/chai`.
  - `ai-evaluate` describes the bundler with its own types, so its main entry point no longer needs the global types of Cloudflare Workers. `CreateWorker` now names only the options that `ai-evaluate` passes and the results that it reads. A function written for the full types of `@cloudflare/worker-bundler` still fits.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

### Patch Changes

- 64af629: `decide()` returns the chosen option again. It failed on every call with
  "AIPromise properties are read-only".

  `embedText()` and `embedTexts()` work with AI SDK 6, which requires a list of
  warnings from the embedding model.

  Reading several properties of one `AIPromise` at the same time makes one model
  call. Each property used to make its own call and could see a different answer.

- b6bd84a: Release everything the llm.do WebSocket client holds. `LLM.close()` now cancels a reconnect that is waiting and closes a socket that is still connecting. `connect()` rejects when the socket closes before it opens, and an open streaming response fails when the connection ends instead of waiting forever. `LLMConfig.url` is optional and defaults to `wss://llm.do/ws`, as documented.
- Updated dependencies [4ad7d69]
- Updated dependencies [af0e825]
- Updated dependencies [ad9b848]
- Updated dependencies [6865a56]
- Updated dependencies [761e422]
- Updated dependencies [98bfc10]
- Updated dependencies [d6de626]
  - language-models@2.6.0

## 2.5.0

### Patch Changes

- language-models@2.5.0

## 2.4.0

### Patch Changes

- language-models@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [2787830]
  - language-models@2.3.0

## 2.1.3

### Patch Changes

- Documentation and testing improvements

  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

- Updated dependencies
  - language-models@2.1.3

## 2.1.1

### Patch Changes

- language-models@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - language-models@2.0.3

## 2.0.2

### Patch Changes

- language-models@2.0.2

## 2.0.1

### Patch Changes

- language-models@2.0.1
