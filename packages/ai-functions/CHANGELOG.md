# ai-functions

## 2.7.0

### Minor Changes

- 69e731d: **Breaking:** an `agentic` function runs the tool that the model asks for before it takes a result. The model has to fill in a result in every answer, also while it asks for a tool. That result was returned at once, so it could be made up and the tool never ran.

  - **More calls of the model and of your tools:** functions that returned early now do their work. Check `maxIterations` and what your tools change.
  - **The last call:** the model is told that it is the last. If it still asks for a tool, the function throws `Agent exceeded maximum iterations`, and that tool does not run. Before, it ran, but nobody read what it returned.
  - **A tool that does not exist** no longer lets a result through. The model is told so, and how to finish. If the function has no tools, its result counts whatever name the model gives.
  - **Spaces around the name of a tool** that the model gives do not matter, unless a tool has that very name.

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

- bd67d2e: Batch and flex runs read all text parts of an answer, for Bedrock, Claude, Google, OpenAI and the Cloudflare AI Gateway. They gave only the first part, so an answer in two parts lost its end. With Gemini, that part could also be the model's thinking, which is left out now.
- 03aae53: New entries `ai-functions/batch/openai`, `/anthropic`, `/google`, `/bedrock` and `/cloudflare`, and `/memory` for tests. Import the one of your provider to use its batch API, as the error of `createBatch()` says. The package did not export them, so `submit()` always failed, unless you registered an adapter of your own, and `.map()` never sent a batch.
- 5b7f504: A batch that fails after it was sent no longer ends the Node process with an unhandled rejection when the caller catches the error. Its queue also sends the `error` event then, without a `complete` event after it, and its items are `failed`. They stayed `pending`. If you use none of `completion`, `wait()` and the `error` event, there is still an unhandled rejection. After an auto-submit, where nobody has the `completion`, the error is logged.

  - An error of a handler that `batch.on()` got is logged, and the other handlers still get the event. It ended the process. If it was a handler of `error`, the error of the batch is logged too.
  - A failed `BatchResult` can have the original error as `cause`. The adapter in memory gives it, so a budget that runs out in such a batch is a `BudgetExceededError` in `.map()` too.

- 1a55b0f: A failed request of a batch shows its real reason. OpenAI and Anthropic have it deeper in the answer than the adapters looked, so it was "Unknown error" or "Request errored".

  **Breaking: an OpenAI batch that expired or was cancelled resolves if it has results.** It rejected before and threw them away. You get the results that were done, and the reason for each of the others that OpenAI lists. An item that it does not list gets "The batch returned no result". Check the `status` of each result, because a batch that resolves can be incomplete.

  **Breaking: an OpenAI batch that was refused rejects**, with the reason of OpenAI, such as the line of the input that it refused. It gave an empty list before. Handle the rejection of `completion` or `wait()`, or of `getResults()` if you call the adapter yourself. An expired or cancelled batch without any result still rejects, now with its reason.

  If the request of an item throws something that is not an `Error`, its result says what that was instead of "Unknown error". An error with a short `code` or `status` has it in the text too. An item without any result now has its `customId` in the result that says so.

  A `customId` that Anthropic refuses, because it is longer than 64 characters or has other characters than letters, digits, `-` and `_`, no longer fails the batch. Anthropic gets an ID of ours for it and you still see your own. A batch adapter can name the IDs that its provider accepts in `acceptedId`.

- afc05cc: **Security, Breaking:** batches keep the keys of Google and Anthropic at the host you configured.

  What you must change, or the batches fail:

  - **If a proxy as `baseUrl` reads `?key=`** for Google, let it read the header `x-goog-api-key`.
  - **If your `baseUrl` or gateway redirects**, set the final address.
  - **If the S3 bucket of a Bedrock batch is in another region**, set `region` or `AWS_REGION` to it.
  - **If your gateway token has only blanks**, set a real one. The Google and Bedrock batches that go through the gateway now fail before any request.

  What is different:

  - **Google:** the key is in the header `x-goog-api-key` and no longer in the address, which ends up in logs. If you log the addresses of requests, replace the key.
  - **Anthropic:** the key went to whatever host the answer named for the results. Now only the host of the `baseUrl` gets it, and results on another host are fetched without it. With a proxy as `baseUrl`, results at `api.anthropic.com` are fetched through the proxy, at `/messages/batches/{id}/results`.
  - **Redirects:** requests to Google, Anthropic, Cloudflare and Bedrock follow none, because the other host would get the key or token. Only the results of Anthropic follow one, without the key. When S3 redirects the upload of `createBedrockBatchJob()`, the error names the region that S3 gives.

- fa4a4ea: Batches of Claude without `maxTokens` let the model give as much as it can, such as 128,000 tokens for `claude-opus-5-6`, in place of 4096. An answer longer than that failed. This is for the Anthropic Batch API, for Claude behind the Cloudflare AI Gateway, and for `createBedrockBatchJob()`. You pay only for the tokens that the model gives, but a long answer can now cost more. Set `maxTokens` for a lower limit.

  - OpenAI models behind the Cloudflare AI Gateway get no limit without `maxTokens`, as with OpenAI itself.
  - Models of Workers AI, and calls of Bedrock outside a batch job, keep 4096. Bedrock takes the whole limit from your quota of tokens per minute when a call starts, so a high limit would let fewer calls run at once.

  The type `ModelInfo` of `language-models` has `top_provider`, with `max_completion_tokens`. The data had it already.

- 8d4a8de: Batches report the token counts of more answers. For Claude through Cloudflare, `usage` had no numbers. For Gemini, `completionTokens` now includes the thinking, which is paid as output, so it can be higher than before. When a provider gives no counts, the result has no `usage`. For OpenAI and Claude, such a result no longer makes the whole batch fail. The batch adapter in memory now reports the usage of its calls.
- fba01b7: Budgets now count a batch at OpenAI or Anthropic at half of the list price, which is what they charge. They counted the full price, so a budget stopped too early. The discount covers input, output and the tokens of the cache. For models without a listed price for cached tokens in a batch, such as `gpt-4o` and `gpt-4.1`, these tokens count as other input of the batch. The full price still counts at another base URL, for unknown models, for `flex`, and for the adapters of Google, Bedrock and Cloudflare, which send ordinary requests. A price in `customPricing` counts as it is.

  A `BatchAdapter` of your own can have a `pricing(model)` with the price of its batches. A copy of an adapter, such as `{ ...openaiAdapter, submit }`, has the discount of that adapter too.

  The tokens that OpenAI writes to its cache (`cache_write_tokens`) now count at their price in a batch, with `flex`, and in an answer that the package of the AI SDK cannot read. From GPT-5.6 on, they cost 1.25 times the input.

- 3ad8bcd: Flex, batch and S3 runs on Bedrock work with models outside the families of Claude, Nova, Titan, Llama and the first Mistral models, such as gpt-oss, DeepSeek, Qwen, Gemma, Mistral Large 3, Ministral and Pixtral. They got the request of Claude, or that of an old Mistral model. According to AWS, imported Qwen2.5, Qwen2-VL, Qwen2.5-VL and GPT-OSS models do not support Converse.

  These models are now asked with the [Converse API](https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html), which has the same form for all. `createBedrockBatchJob()` creates a job of the type `Converse` for them, so its **output has the form of Converse** too: the text is in `modelOutput.output.message.content`.

  **Breaking:** this also holds for an ARN that does not tell the model, such as that of an application inference profile. Claude behind such an ARN works in Converse too, but if you read the output of an S3 job yourself, its form changes. An ARN with `anthropic` in it keeps the form of Claude.

- c7b9367: Answers of Mistral models on Bedrock arrive in batch and flex runs. They were `undefined`.

  **Breaking:** a batch or flex result without any answer has the status `failed`, for every provider. It was `completed` with the result `undefined`, for example when the provider refused. The error has the reason of a refusal if the provider gave one. An empty text with a normal end, or without any reason for its end, is still an answer, unless there is a schema. An empty text that a filter or a refusal ended has the status `failed`.

- 536d4fd: Budgets and `findModelPricing()` know the price of a model of another vendor on Amazon Bedrock in the US, if the `language-models` catalog has the price of Bedrock for it, such as Mistral Large 3, Pixtral Large and Llama 3.1 70B. They used the default price before. Other models there, such as gpt-oss-120b, DeepSeek, Qwen and Gemma, have only the prices of other hosts in the catalog, so set theirs in `customPricing`.
- 00ba322: Budgets and `findModelPricing()` take the price of AWS in the US for `openai.gpt-oss-safeguard-20b` on Bedrock: $0.07 and $0.20 for a million tokens. The catalog has $0.17 and $0.36. A Bedrock ARN of another vendor in GovCloud, with a region such as `us-gov-west-1`, has no known price any more. It got that of the US.
- 71f91d0: - **System prompts on Bedrock:** flex and batch runs send the system prompt to Titan, Llama and Mistral, and to a model whose id does not tell its family, such as the ARN of an inference profile. They left it out. Llama gets it in its own format, and Titan and Mistral in front of the prompt.
  - **Amazon Nova on Bedrock:** flex and batch runs send the request in the form of Nova, with the system prompt, and read its answer, usage and stop reason. They sent the form of Titan.
  - **Limits on Bedrock:** the limit of output tokens is at most 2048 for Llama and 3072 for Titan Text Premier, which refuse more. A `temperature` of 0 is sent to Titan, Llama and Mistral, which got 0.7. Nova gets its lowest one, 0.00001.
  - **Bedrock through the Cloudflare AI Gateway:** Titan, Nova, Llama and Mistral get a request in their own form. They got the one for Claude.
- 4a10c75: **Breaking:** an item of a batch or flex run fails when its answer was blocked, also if there is a text. The text passed as the answer, although it was the message of a guardrail or only the part before the filter. The error says `The answer was blocked (it stopped with '…')`, or `blocked or changed by a guardrail`, and `result` still has the text. This holds for:

  - Bedrock: `guardrail_intervened`, `content_filtered` and `refusal`, and a guardrail that `amazon-bedrock-guardrailAction` tells of
  - OpenAI: `content_filter`
  - Claude: `refusal`
  - Google: `SAFETY`, `RECITATION`, `BLOCKLIST`, `PROHIBITED_CONTENT` and `SPII`, also as the reason why it blocked the prompt

  **A guardrail of Bedrock that only masks values**, such as names, stops with `guardrail_intervened` as well. If the response has a trace, and its actions only mask, the item has its answer. Without a trace the two look the same, so an item with a masked answer fails too: its text is in `result`. With a trace, Converse says `guardrail_intervened` also when the masked answer was cut off at its limit of tokens, so such an answer passes although it is not complete.

  An answer that the provider calls malformed, such as `malformed_model_output` of Bedrock, fails too.

- 40f577f: **Breaking:** an answer that a filter or a guardrail blocked, or that the model refused, throws the new `BlockedAnswerError`. It passed as an answer, with the text before the filter or no text at all. This holds for `generateText()`, `generateObject()`, `streamText()`, `streamObject()`, the templates and `.map()`, as for batches.

  - **The error** has the `text` until then, the `reason` of the provider, such as `content_filter`, `SAFETY`, `refusal` or `guardrail_intervened`, and the `usage`. In `.map()` it has the `results` of the other items. It is not worth a new try, so `withRetry()` makes none.
  - **A stream** gives its parts first and ends with the error. `text` of `streamText()` rejects with it.
  - **A refusal of OpenAI** counts too. It came as an empty text with a normal end.
  - **A guardrail of Bedrock that only masks values** gives its answer if the response has a trace that says so. Without a trace, such an answer fails, because it looks like a blocked one. A masked answer that was cut off as well passes, because Bedrock does not say that it was cut off.
  - **A malformed answer**, such as `malformed_model_output` of Bedrock, throws an error that is worth a new try, if the provider package tells of it.
  - `cacheMiddleware()` does not keep these answers. `withBudget()` counts them, because they are paid for.

- 04594b4: **Breaking:** the body of `toTextStreamResponse()` of `streamText()` fails after the text that there is, when a filter or a guardrail blocked the answer, the model refused, or the stream broke off. It ended normally, so an HTTP client took a part for the answer. The status is as before, because it goes out before the text.

  Two things of the AI SDK still end normally then: `fullStream`, and the other response methods, such as `toUIMessageStreamResponse()` and `pipeTextStreamToResponse()`. There, look at `finishReason`, which is `error` for a stream that broke off. For a blocked answer, `text` of the result rejects.

- d5f0e5b: **Breaking:** a stream that breaks off ends with an error. When the provider refused the request, or sent an error in the middle, the stream just ended, and `.stream()` gave the part until then as its complete `result`.

  - `textStream` of `streamText()`, `partialObjectStream` of `streamObject()`, and all streams and the `result` of `.stream()` throw the new `BrokenStreamError`. It has the `text` until then (for an object, the start of its JSON), the `cause`, and the HTTP `status` if there is one. A lost connection threw the plain error before.
  - The time limit of `timeout` counts as such an error.
  - A stream that you abort with `abortSignal` still ends without an error, and `.stream()` gives what there is.
  - `fullStream`, the other fields and the methods of the result of `streamText()` are as before, except `toTextStreamResponse()`. Its body fails with this error after the text that there is.

- 542c096: `cacheMiddleware()` keeps only complete answers. A stream that broke off was kept too, so every new try got the same error from the cache for 24 hours. The same goes for an answer that was cut off at the limit of output tokens: it came back also with a higher `maxTokens`, which was no part of the key.

  Not kept are answers that were cut off or ended with an error, and streams that closed before their end, had an error, or ended without a reason. If your cache has such an entry already, the model is asked again. A provider whose streams never give a reason is asked each time.

  What the provider sent, which the AI SDK gives with `includeRawChunks`, is no longer kept.

  A stream and a generated answer to the same request have a key each. They overwrote each other, so calls that alternate never came from the cache. The key of a stream, also one from your `keyHash`, now ends with `:stream`, and streams that are in the cache already are asked for once more.

- 8c80209: **Breaking:** the default key of `cacheMiddleware()` has the whole call, so entries that a store kept before are not found again. It had only the prompt, the model ID and the response format. Two calls that differed in their tools, tool choice, provider options, provider or a setting such as `temperature` or `maxOutputTokens` got the same answer.

  - `abortSignal` and `includeRawChunks` do not count. Of the headers, only those that turn on a feature do, such as `anthropic-beta`.
  - To share answers between calls that differ in a setting, pass your own `keyHash`. It now gets the provider as its third argument.
  - `embeddingCacheMiddleware()` counts the provider and these headers too. `GenerationCache` counts every parameter that it gets.

- 05a7f45: **Breaking:** the keys of the caches are new, so what a store kept under the old ones is not found again. `hashKey()` made a number of 32 bits, which is the same for many short texts: after the prompt `Ab`, the prompt `BA` got its answer. That held for `cacheMiddleware()`, `embeddingCacheMiddleware()`, `GenerationCache`, `EmbeddingCache` and `createCacheKey()`. `hashKey()` now gives the SHA-256.

  - It tells apart what it took for the same: two dates, `Map`s, `Set`s, functions or Zod schemas, and `NaN` and `null`. A function, a Zod schema and an object that shows no fields are only equal to themselves, so a call with a new one is not in the cache.
  - `cachedTool()` tells such arguments apart too, unless it has its own `keyFn`. The order of the fields no longer counts.
  - `ai-functions/stable-text` exports `stableText()`, the text of a value that the hash is made of.

- 563c489: A model that you create yourself with version 2 of `@ai-sdk/anthropic` or version 3 of `@ai-sdk/amazon-bedrock` leaves the tokens of the cache out of its `inputTokens`. `withBudget()`, `budgetMiddleware()` and the costs of `services-as-software` now count them. A budget with such a model and a cache stopped too late, and can now stop earlier.

  This also holds for a cache that is larger than the whole `inputTokens`, which shows that they are without it.

  For such a model, `cacheTokens()` also returns `inputTokens`, the whole prompt. Put it after your own `inputTokens` in `recordUsage()`, as in its example: `{ inputTokens, outputTokens, model, ...cacheTokens(step) }`.

- 2b4e98c: **Breaking:** the stores in memory of `cacheMiddleware()` and `embeddingCacheMiddleware()` keep at most 1000 entries each. A new entry removes those that expired, and the oldest one over the limit, for which the model is then asked again. They grew without a limit. Set another one with `maxEntries`. The store on disk and your own stores have no such limit.
- a5687ba: Tokens that Anthropic keeps in its cache for an hour now count at their own price, which is twice that of the input. They counted at the price for 5 minutes, which is 37.5% lower, so a budget could stop too late. This holds for `withBudget()`, `budgetMiddleware()`, batches and the costs of `services-as-software`. On Bedrock, the package of the AI SDK does not report which tokens these are, so they still count at the lower price.

  `cacheTokens()` and the `usage` of a batch have the new `cacheWrite1hInputTokens`, a part of `cacheWriteInputTokens`, and `recordUsage()` takes it. A price of your own can have `cacheWrite1hInputPricePerMillion`.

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

- 8833024: Newer Claude models that you call directly, such as `claude-opus-5-6`, get their real output limit without `maxTokens`: 128,000 tokens in place of 4096. `ai-providers` now needs `@ai-sdk/anthropic` 2.0.118 or later in version 2. An older one does not know these models.

  That version also leaves out what these models refuse, such as `temperature`, with a warning, and asks them for an object with a schema instead of a forced tool call.

- 5c25cb8: **Breaking:** `withContext({ budget }, fn)` limits the calls inside it, as `withBudget()` does. Until now, `budget` had no effect, so code that never reached its limit can now throw a `BudgetExceededError`. Each `withContext()` with a `budget` has a budget of its own, which counts in the one around it too. `budget` also takes `onAlert`. With `budget`, a template that `fn` returns without `await` comes back as a plain promise, so it has no `.map()` or `.stream()`: use those inside `fn`.

  `budget` in `configure()` still has no effect. It is deprecated and warns once: a budget for the life of the process would stop all calls until a restart. Use `withBudget()`, or `withContext()` with a budget.

- dcc6135: `withBudget()` and `budgetMiddleware()` count a refusal of the OpenAI Responses API, and a prompt that Google blocked, also outside a stream. The packages of the AI SDK throw an error for them, so their tokens were not counted, although they are paid for. The `BlockedAnswerError` has the `usage` too.
- abcf6e9: A generative step of a service sends its `cost-incurred` event also when its answer was cut off or does not fit the schema, before it fails. Such an answer is paid for, but no event said so. Sums over these events can therefore be higher.

  An error of `generateObject()` about an answer now has its `providerMetadata`, which is of the last step only. If the answer does not fit the schema, it also has the `usage` of all steps of the call.

- b8b8a00: `defineFunction()` and `define.code()`, `define.generative()`, `define.agentic()` and `define.human()` derive the types from the schemas. `'Amount (number)'` is a `number` for the handler, for `call()` and in the result, `(integer)` too, and `(boolean)` is a `boolean`. They were all `string`. Schemas of Zod 3 and Zod 4 give their own types.

  You can still give the types, now also with a schema of texts: `defineFunction<number, { amount: number }>({ args: { amount: 'Amount (number)' }, … })`.

  Where `returnType` has options, such as `'high | low'`, the type of the result is one of them. A handler may return any text there, because TypeScript often knows only that it is a `string`. Nothing checks that it is one of the options.

  **Breaking, types only.** This no longer compiles:

  - code that gives a text for a `(number)`
  - a handler whose result does not fit `returnType`
  - a definition from a variable with a type of its own, such as `FunctionDefinition<number, { amount: number }>`, or from the parameter of a generic function. Give both types: `defineFunction<number, { amount: number }>(definition)`.

  `InferSimpleSchema` of `ai-functions/schema` is deprecated and now gives the same types as `ValueOfSchema`: a `number` for `(number)`, and the options for `'high | low'`. Use `ValueOfSchema`.

- 16bb338: The default console logger of `ai-functions` and `createConsoleLogger()` of `@org.ai/types` print only the name, message, stack, code, status (or `statusCode`), cause and inner errors of an error. They printed every field, and an HTTP client puts the headers of the request there. If an address in one of the texts has a login, that is left out too. A logger that you pass still gets the whole error.

  For a thrown value that is not an `Error`, `createConsoleLogger()` prints the text of `thrownMessage()`.

  Of one error, at most 10 inner errors are printed, 5 levels deep and 50 errors in all. A text after them says how many are left out. `@org.ai/types` exports this as `printableError()`.

  `ai-functions` and the HubSpot and Mixpanel providers of `digital-tools` log a thrown value that is not an `Error` as an `Error` with that value as its `cause`. These providers log to the logger of `ai-functions`, so `configureLogger()` applies to them too.

- e78c1c4: The default console loggers also print an error inside the data of a log, such as `{ error }`, without its other fields. An HTTP client puts the headers of the request there, and such an error was printed whole. Data that has such an error, or is more than 10 levels deep or 10,000 values large, is cut: at most 99 items of a list with more than 100, 1,000 fields of each object, 10 levels and 10,000 values are printed. The upper levels come first, so an error beside a long list is always there. A logger that you pass still gets everything.

  These loggers no longer throw for a value that cannot be read, such as a proxy that throws.

- 570eaf2: Budgets and the costs of `services-as-software` now count what a provider charges above the list price for a faster tier or a region. They counted the list price, so a budget could stop too late.

  - **Fast mode of Claude** counts at twice the price, and that of OpenAI (`fast`, `priority`, `ultrafast`) at the price in its list. The answer tells it, or else the request, such as for a stream that breaks off.
  - **`inference_geo: 'us'`** of Claude counts at 1.1 times the price, also in a batch.
  - **The regional addresses of OpenAI**, such as `eu.api.openai.com` in the settings of `ai-providers`, count at 1.1 times the price for models from March 5, 2026 on.

  A price in `customPricing` counts as it is. `cacheTokens()` also returns `serviceTier` and `isRegional` if they raise the price, and `recordUsage()` takes them. The README lists the cases we know that a budget still cannot see. `surcharge()` gives the factor for a cost that you calculate yourself.

- 073d428: What the docs show now also passes the TypeScript compiler. It had errors before, although it ran:

  - `` const { title, tags } = ai`…` ``: the promises of `ai` and `lists` have a field for each name. A field of `ai` has the type `any`, because only the model knows it, and one of `lists` is a `string[]`. The new types are `AIPromiseWithFields` and `FieldsFunction`.
  - `aiProxy.planTrip({ … })`: the functions of the proxy can be called.

- 51fdf3f: **Security, Breaking:** `AI_GATEWAY_TOKEN` goes only to the gateway of `AI_GATEWAY_URL`, or to another gateway of the same account at Cloudflare.

  - A batch of Google or Bedrock fails, and sends nothing, if `configureGoogleGenAI()` or `configureAWSBedrock()` has another `gatewayUrl` and no `gatewayToken`. That gateway got the token. Set its own `gatewayToken`. If `AI_GATEWAY_URL` is not the complete address of a gateway, the error says so.
  - `image()` with the `gatewayUrl` of another account at `gateway.ai.cloudflare.com` no longer sends the token. Only the host was compared.
  - If you used such a gateway and do not trust its owner, replace the token.

- 3ff3c7d: `findModelPricing()` knows the path of a Claude model on Google Cloud, such as `projects/p/locations/us/publishers/anthropic/models/claude-opus-4-5@20251101`. From Claude 4.5 on it counts the 10% that the regional and multi-region endpoints cost more than the global one. A bare model ID does not show its region and has the list price.
- f2f0ba4: **Breaking:** these options had no effect, and the types no longer have them:

  - `bypass` of `CacheOptions`, the options of `set()`. To ask again, use `bypass()` of the function that `withCache()` gives, or `get(params, { bypass: true })` of `GenerationCache`.
  - `assignee`, `timeout`, `webhook` and the options of `generate()` in `HumanOptions`, which is now another name for `HumanRequestOptions`. `ask`, `approve` and `review` ask nobody. To ask a person, use `digital-workers` or `human-in-the-loop`.

- 68097d1: **Breaking:** `image()` and `video()` throw `not supported yet`. They asked a model for text and returned that, although their type is a `Buffer`. `image()` and `video()` of `digital-workers` generate images and videos.
- bdc75a4: **Security, Breaking:** the OpenAI key no longer goes to OpenRouter. Without `OPENROUTER_API_KEY`, a call to an OpenRouter model sent `OPENAI_API_KEY` to `openrouter.ai`. This includes `sonnet`, which `ai-functions` uses by default.

  What you must do:

  - **Replace the OpenAI key** if `OPENAI_API_KEY` was set and `OPENROUTER_API_KEY` was not, unless you had both `AI_GATEWAY_URL` and a gateway token (`AI_GATEWAY_TOKEN` or `DO_TOKEN`). OpenRouter, llm.do, or the gateway or base URL that you set may have received it. This also holds if you passed `openrouterApiKey: undefined`.
  - **Set `OPENROUTER_API_KEY`**, or `AI_GATEWAY_URL` with a gateway token. Otherwise each call to an OpenRouter model fails before any request, with an `AI_LoadAPIKeyError` that names the variable. This also holds if you had put an OpenRouter key in `OPENAI_API_KEY`.
  - **Set the provider's own key** if you use a gateway token together with a `baseUrls` entry on another host. That host received the gateway token; now it gets the provider's key, as without a gateway. If you do not control that host, replace the gateway token.

  Also, registries with different llm.do addresses or tokens no longer share the connection of the first one. Which provider a model goes to has not changed.

- 073d428: Every field that you read from `` lists`…` `` is a list. It depended on the name: `` const { mustHave, missing } = lists`…` `` asked the model for a text and a boolean.
- 0e02932: **Breaking:** `generate('lists', …)` throws when the model gives no lists in JSON. It returned an empty list for each category, or whatever else the JSON had. An empty object counts as no lists too, unless the model also said that there are no categories: then the result is `{}`.

  A job of the batch adapter in memory names the `provider` that you chose. It always said `openai`.

- 7c7d718: **Breaking:** `` await lists`…`  `` gives the lists, such as `{ pros: […], cons: […] }`, also when you read no field of it. It gave `{ categories, data }`, with the lists as a JSON text in `data`. This holds for `.stream()` and `.map()` too. If the model gives no lists, it throws as `generate('lists', …)` does. If you parse `data` yourself, use the result instead.

  **Breaking:** `` await research`…`  `` gives `{ summary, findings, sources }`, as its type says. It gave `{ result }` when you read no field of it.

- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

- 18c496e: **Breaking:** `AgenticLoop` gives the new `stopReason` `'content_filter'` when a filter or a guardrail blocked the last answer, or the model refused. Your `generate` says so with `finishReason: 'content_filter'`, or with the reason of the provider in `rawFinishReason`, such as `refusal` or `SAFETY`. It was `'stop'`, as for a normal answer. A `switch` over all values of `stopReason` needs a case for it.

  An answer with `finishReason: 'error'`, or one that the provider calls malformed, gives `'error'`. It was `'stop'` too. The text is as before.

- 1e3aecf: **Breaking:** `AgenticLoop` gives the `stopReason` `'length'` when the last answer of the model was cut off at its limit of output tokens. The same holds for a full context window, if your `generate` passes on the new `rawFinishReason`. It was `'stop'`, as for a complete answer. The text is as before. A `switch` over all values of `stopReason` needs a case for it.
- 85aa6ea: - **`await` in `.map()`:** `await`, `.then()`, `Promise.all()`, `.resolve()` and `.stream()` in the callback of `.map()` no longer ask the model twice. The answer that the callback asked for goes into the result. In a flex or batch run, such a request is not in the batch and costs the full price, so `.map()` warns once: return the promises instead. An error that the callback catches no longer fails the map.
  - **A second run:** `resolve()` on a map that failed asks again only for what failed, and gives the new answers. The fields that had failed stayed `undefined`, without an error, and everything was asked and paid for again. What the callback itself awaited stays failed. A second `resolve()` after a success gives the same results without a request.
  - **Fields of list items.** **Breaking:** an answer whose items do not have the fields that the callback reads, such as `` list`…`[0].name ``, is a failed item. The field was `undefined`. `extract` also takes a plain JSON array.
  - **Code blocks.** **Breaking:** a single word in a code block counts only if the block is the whole answer, so `is` does not take an example for the answer. An object or an array in the only block still counts, with any text around it.
  - **Streams.** **Breaking:** the `result` of a stream that the caller stops early rejects. It never settled. A stream in the callback of `.map()` is read to its end once it has started, unless the callback stops it. If it is aborted with `abortSignal`, the item fails.
- 54adeb5: - **Options of `decide`** follow the same rule as the values in a template: an `Error` is its name and message instead of `{}`, a `Map` or a `Set` has its content instead of `{}`, and an instance of a class without `toString()` or `toJSON()` is `[object Object]`, because its fields can hold a secret. **Breaking:** two such instances are the same text, so the model cannot tell them apart. Use `{ ...user }` or single fields to compare those.
  - **Breaking:** an option of `decide` that is a function, or that has one in it, now throws. It was `undefined`, or was left out.
  - **`is` and `list` in a batch:** in `.map()` with flex or batch processing, they give a boolean and an array, as without it. They gave the text of the model, such as `"true"`. `is` also takes `Yes`, `No` and `True`, and both take JSON in a code block. An answer that is empty or neither is a failed item, also when `.map()` asks immediately: `.map()` throws, with the `results` of the others.
  - **Fields in `.map()`:** a function in the callback asks the model for the fields that the callback reads. It asked for one field `result`. **Breaking:** an answer without one of these fields is a failed item, with the start of the answer in the error. It gave `undefined`.
  - **Schemas in batches:** Google, Bedrock and Cloudflare now get the schema, in the prompt. They did not get it, so the model did not know the fields. OpenAI and Anthropic now also get the descriptions and the allowed values; `is` asked them for an object. Cloudflare with a Claude model no longer sends `response_format`, and sends the system prompt and the version as the API of Anthropic wants them.
  - **Breaking:** `.map()` gives what the callback returns, with the answers in it, as documented: `` list`ideas`.map((idea) => ({ idea, viable: is`${idea} is feasible` })) `` gives objects with `idea` and `viable`. It gave `{ op_0, op_1 }`, or for one function only its answer. Arrays, fields of an answer, other promises and a map in a map work too. A callback that returns nothing still gives the old form. The `results` of an error have the same objects, without the answers that failed.
  - **A map in a map:** when the inner one fails, the item keeps its other answers and has the `results` of the inner one in its place. The error of the outer map has the inner error as `cause`. After a failure, no other inner map starts. `createBatchMap()` in a callback no longer takes the functions before it out of the outer batch.
  - **Breaking, types only:** the type of a `.map()` result has the values, as at runtime: `boolean` for `` is`…` ``, not `AIPromise<boolean>`. The new type `Answers` is exported. An instance of a class with private fields loses its class type there, and has only its public fields.
  - A result that cannot be used no longer sends a flex batch a second time.
  - **`undefined` in a template** is no text in every function, as in `parseTemplate`. In `ai`, `write`, `is`, `list` and others it was the word "undefined". `null` stays "null" (in the criteria of `decide` it is no text, as before), and a field that another answer does not have still throws.
- 0793b08: A model on Cloudflare Workers AI is known by each form of its name: `@cf/…`, `@hf/…`, and both after `workers-ai/`, `workers-ai:`, `cloudflare/` or `cloudflare:`.

  - `model()` and `embeddingModel()` of `ai-providers` ask Cloudflare for it. Before, `model()` sent most of these names to OpenRouter, in the Worker of `ai-providers` also those with `cloudflare:`. The models need `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.
  - Batches with the provider `cloudflare` send `@hf/…` to Workers AI and not to OpenAI.
  - `resolveWithProvider()` gives the provider `cloudflare` and the name without the prefix.
  - `workersAIName()` is new, also in `language-models/workers-ai` without the list of models.

  Breaking: `workers-ai/meta/x` throws, because Workers AI has no model with such a name. Write `workers-ai/@cf/meta/x`.

- 7b8be8e: New: `fetch` in the definition of a code function and of `generateAndRunCode()`, and in the new third argument of `define(name, args, { fetch })`, says what the code may reach over the network: `false` for nothing, or a list of hosts. It is stored with the function. The default is the same as before: the code can reach the network, on Node also `localhost`.

  When you store a function again, its new definition counts, also after a restart: without `fetch`, the code can reach the network. ai-functions 2.6.0 does not know the stored field and ignores it, so there the code of a function stored with `fetch: false` can reach the network.

  A `fetch` that is not `true`, `false`, `null` or a list of hosts is an error when you store the function and when you run it.

- 540708d: Claude and Nova models in AWS GovCloud no longer get the price of the US regions. They have no known price, as the models of other vendors there, so a budget with `maxCost` needs `customPricing` for them.
- 16fd3fb: `mermaid()` gives its span to a provider of `setTelemetryProvider()` from `@org.ai/types` that is set after its first call. It kept the first provider.

  `withTelemetry()` and the other functions of `ai-functions/telemetry` are removed from the source. The package never exported them, and `withTelemetry()` gave no span for the calls inside it. For the calls of a model, use `traceMiddleware()`.

- 17a53ae: **Breaking, types only:** options that never had an effect are gone from the types:

  - `mode` of `generateObject()`, `streamObject()` and `AI()`: the provider chooses how it makes an object.
  - `mode` of the options of the functions, of `configure()` and of `withContext()`: `mode: 'background'` ran the call as always.
  - `stop` and `functions` of `AIGenerateOptions`.
  - `config` of `AIPropsProvider`, which is deprecated: it only gives its children. Use `configureAIProps()`.
  - `accountId` of `createAIGatewayConfig()`, which was required but never read.

  `maxTokens` of `AIGenerateOptions` now reaches the model in `ask`, `do`, `decide` and `generate` of autonomous-agents. It was ignored.

- a1d9639: The 23 text models that Workers AI runs and Cloudflare has a price for, such as `@cf/zai-org/glm-5.3`, now have that price, with that of cached tokens. 16 of them were unknown and counted $1 and $3 per million tokens with a warning. Five had the lower price of another host, such as `@cf/openai/gpt-oss-20b`, so a budget could stop too late. In a batch with `ai-functions/batch/cloudflare`, cached tokens now count at their price. In other calls to Workers AI, they still count as other input.
- 5da7e13: Budgets and cost events count what OpenRouter charged for a call, not its list price. The list price is often that of the cheapest host, so a call could cost several times as much, and `maxCost` stopped too late.

  - **`ai-providers`** keeps the amount of each OpenRouter answer in `providerMetadata.openrouter.usage`, for texts, objects, streams and each step of a call with tools.
  - **`ai-functions`:** `budgetMiddleware()` counts it. New are `reportedCost(providerMetadata)` and the field `reportedCost` of `recordUsage()` and `recordRequest()`. It counts before `customPricing`. `generateObject()` now returns `providerMetadata` too.
  - **`services-as-software`:** the `cost-incurred` events of generative and agentic steps and the `costUsd` of a review panel use it.

  With your own provider key at OpenRouter, the amount is its fee plus the price of the provider, with its fee per request if it has one. Without a usable amount, or with 0, the price list counts as before.

- 7056f42: The `result` of `.stream()` comes only from the stream that somebody read first, `textStream` or `partialObjectStream`. If you read the other one too, it is a request of its own, and it no longer changes the result:

  - Stopping it, or an error in it, rejected `result`, although the first stream finished.
  - If the text stream of an object ended first, `result` was its JSON text instead of the object.

  **Breaking:** in the callback of `.map()`, `await promise` after `promise.stream()` gives the same kind of value as without a stream. For an object, a list or a boolean, it comes only from `partialObjectStream`, whether that was read first or not. The `textStream` of such a promise gave `{ text: '…' }` instead, also when it was the last one that ended. This means:

  - If you read only the `textStream` and then wait for the promise, it makes a second request, for the object. If you do not wait for it, there is no second request.
  - If you stopped the `partialObjectStream`, or it failed, the promise rejects, even if the `textStream` got to its end.
  - If you stopped the `textStream`, the promise no longer rejects for that. If the `textStream` was read first and failed, the promise rejects, unless the `partialObjectStream` was already on its way.
  - For a text, the first of the two streams that gets to its end gives the value.

- 2f41a24: **Breaking:** A list of several texts in the short form of a schema, such as `{ tags: ['a', 'b'] }`, is a list of texts, as with one text. Before, it became an object with the keys `0` and `1`. This counts for `schema()` and for the `args` of a function. The texts only describe the list, so `['Price (number)', 'Tax (number)']` gives texts too, as `['Price (number)']` did.

  A field with the name `__proto__` is in the `properties` of `asTool().parameters`. Before, it was only in `required`.

- 87f9c73: Every reader of the same `textStream`, or of the same `partialObjectStream`, gets the whole stream from the start, from one request, or an error. A reader that came while the stream was read for its `result` or for another reader could end at once, with a part of the text or none, and without an error.

  - **Breaking:** if one reader stops, for example with `break`, the stream goes on for the others and for a `result` that somebody waits for. It ended for all of them. To stop it at once, use the `abortSignal`: outside `.map()`, all readers then end with what there was, without an error. In `.map()`, the result of the map does not count as a reader, so an item whose callback stops a stream that the result needs still fails.
  - **Breaking:** if all readers stopped before the end, a later reader gets what there was and then the error "The stream was stopped before the end of the answer". It got the part without an error. The `result` already had this error.
  - The `result` no longer waits forever if a reader took some parts and then stayed where it was.

- 42ec601: - A large value that has the same object with a promise in many places gives the error about its size. It filled the memory before.
  - `budgetMiddleware({ pricing })` counts with these prices. They were ignored. They come before `customPricing` of the tracker and of the budgets around it, but not before the cost that the provider reports.
  - A batch for `claude-opus-4-0` or `claude-sonnet-4-0` without `maxTokens` gets the limit of the model, as `claude-opus-4` does. It was 4096. Budgets know the prices of both. They counted $1 and $3 per million tokens before.
- ac33182: `ai-props/worker` is much smaller, because it no longer reaches the code sandbox of `ai-functions`, which has a large WebAssembly file. The compressed upload of `wrangler deploy --minify` with `nodejs_compat` is 407 KB instead of 5,418 KB for the whole Worker, also as the `main` of a Worker, and 8 KB for one that uses only the cascades and the events.

  It now also builds without `nodejs_compat`, but generating props with a model still needs that flag.

  New: `ai-functions/generate` with `generateObject()`, `generateText()`, `streamObject()` and `streamText()`, with `OutputLimitError` and `cutOffReason()` to recognise an answer that was cut off, and with the other errors of ours that these functions throw: `BlockedAnswerError`, `BrokenStreamError` and `BudgetExceededError`. For code that needs only those.

  **Breaking:** a test that mocks `ai-functions` to replace the model of `ai-props` must mock `ai-functions/generate` now. Change this before you run such a test: the old mock has no effect any more, so if the key of a provider is set, the test calls a real model, which costs money.

- da1ac88: The Workers of `digital-workers` and `autonomous-agents` are much smaller, because they no longer reach the code sandbox of `ai-functions`, which has a large WebAssembly file. The compressed upload of `wrangler deploy --minify` with `nodejs_compat`:

  - `digital-workers/worker`: 24 KB instead of 5,417 KB
  - `autonomous-agents/worker`, only the service and the Durable Object: 9 KB instead of 5,416 KB
  - `autonomous-agents/worker` with everything, also as the `main` of a Worker: 408 KB instead of 5,419 KB. `agentAsWorker()` needs the model providers.
  - `agentAsWorker()` with `Agent` from `autonomous-agents`: 439 KB instead of 5,462 KB

  All of them now also build without `nodejs_compat`. Calls to a model through the model providers, such as those of `agentAsWorker()`, still need that flag.

  New: `ai-functions/schema` with `schema()` and `SimpleSchema`, for code that needs only those.

  **Breaking:** a test that mocks `ai-functions` to replace the model of `digital-workers` or `autonomous-agents` must mock `ai-functions/generate` now. Change this before you run such a test: the old mock has no effect any more, so if the key of a provider is set, the test calls a real model, which costs money.

- d4eb768: When all readers of a `.stream()` stopped, for example with `break`, and nobody waits for its `result`, its request to the model is cancelled. The model went on before, and its tokens were paid for although nobody read them. A budget counts an estimate for the part until then, or the real usage if it was already there.

  This holds for `.stream()` of a template or a function. The stream of `streamText()` or `streamObject()` that you call yourself still needs an `abortSignal`.

- 021755c: The `OutputLimitError` of a text from `.stream()` has the `usage` of all steps. It was missing there.
- 141a6bb: **Breaking:** a stream that closes before the model said that it is done ends with a `BrokenStreamError`, which has the `text` until then. Before, the part passed as the whole answer, at most with a warning in the console. This holds for `streamText()`, `streamObject()`, `.stream()` with its `result`, and `.map()`.

  The packages for OpenAI, Google and Bedrock say that the answer is done even when the connection closed too early. For them, what the provider sent counts: its last part has a reason, or for OpenAI at least the usage. A server in the form of OpenAI that sends neither gets this error for each stream.

  Another provider that says that the answer is done, but not why, works as before, with a warning. If you wrote your own model for the AI SDK, its stream must send a `finish` part.

  Your own middleware on a model now sees `includeRawChunks: true` and `raw` parts with content, so one that logs every part logs more.

- 516ac01: `thinking` in the options of a function is deprecated, because no model ever got it. Give `providerOptions` to `generateText()` or `generateObject()` instead.
- f2a9d3d: If a tool or a provider of the host throws an object that is not an `Error`, `createToolExecutor()`, `wrapTool()` and `communication.notify` say what went wrong instead of `[object Object]`: its message or `error` text, with a short `code` and `status`. No other field is shown, because it can hold a secret. An `Error` without a message no longer gives an empty text.

  `@org.ai/types` and `ai-functions` export this as `thrownMessage()`. It leaves out the login of an address in the text, where it can be recognised, and a code or status that the text has already. `@org.ai/types` also exports `thrownError()`, which gives an `Error` for anything that was thrown.

- e6ca9d8: - `generateText()` and `streamText()` take tools with names such as `communication.email.send`, which providers refuse. The model gets a name that fits, such as `communication_email_send`. Tool calls, results and steps have your own names.
  - `toolInputForModel()` keeps arguments that the schema does not name if it allows them with `additionalProperties`. It always left them out.
- a0e3cbd: The JSON Schema of a tool no longer loses parts of what it was made from.

  **Breaking:** `asTool().parameters` and `convertArgsToJSONSchema()` of `ai-functions` give another result for these `args`:

  - A Zod schema, also as one of the fields, is converted. Before, the result described the Zod object itself.
  - A JSON Schema without a `type`, such as `{ anyOf: [...] }`, `{ $ref: '...' }` or `{ properties, required }`, stays the same, also as one of the fields. So does a field such as `{ enum: ['a', 'b'] }` or `{ const: 1 }`. Before, each keyword became a field. So short forms are now read as a JSON Schema if they have a field `$ref` with one word, a field `anyOf`, `oneOf` or `allOf` with a list of objects, or the fields `properties` with only objects in it and `required` with a list.
  - `{ type: 'The type of the order', id: 'The ID' }` has the fields `type` and `id`. Before, it was taken for a JSON Schema with an unknown type.

  `asTool().parameters` always has `type: 'object'` if the schema has no type. A function that was loaded from storage has its arguments there. Before, it had none.

  `ai-functions` needs `zod` 3.25.76 or later of version 3, as the AI SDK does, because older ones have no `zod/v4`. The schemas can be of Zod 3 or Zod 4, also of another copy of Zod than its own.

  `toMCP()`, `listMCPTools()` and `toolInputSchema()` of `digital-tools` keep the `default` and the `examples` of a parameter. Of a Zod object they keep the description, the default and `.strict()`. `toMCP()` and `listMCPTools()` also keep `.catchall()`.

  `defineTool()` of `digital-tools` no longer calls the functions in a Zod 3 schema, such as those of `refine()` or `transform()`. It called them with `undefined`, and an async one that threw then ended the process. **Breaking:** two kinds of fields change with this. `z.coerce.string()` is required now, and `z.string().optional().refine((value) => value !== undefined)` is optional. `ai-functions/zod3-json-schema` is new and exports `zod3ToJSONSchema()`, which both packages use.

- ab74d38: A tool of `createTool()` fits where a `Tool` is expected, so `createToolset(searchTool)` and `new AgenticLoop({ tools: [searchTool], maxSteps: 5 })` compile. TypeScript refused every tool whose parameters had a type.
- 56d805d: More results have the types of their schemas:

  - `generateObject()`, `streamObject()` and the functions of `AI()` give a `number` for `(number)` and `(integer)`, a `boolean` for `(boolean)`, and `'low' | 'high'` for `'low | high'`. The type of `object` was the schema itself, so for Zod it did not fit the value at all. `AI()` gave `string`, and `unknown` for lists of objects.
  - `` await ai`…` `` is an object, so `` const { result } = await ai`…` `` compiles. It was `unknown`.
  - `` ai`…`.user.email `` compiles. Only the first level did.

  **Breaking, types only:** code that relied on the wrong types no longer compiles, such as `` (await ai`…`) as string ``. That value is an object: use `write` for a text.

- a5dc17a: Values in prompts are safer:

  - A `URL` in an object, array, Map or Set goes into the prompt without its user name and password. A `URL` that is itself the value of the template stays as it is.
  - **Breaking:** a value with more than 1,000,000 values in it throws a `TypeError`. The same object in many places counts each time, so a small object could fill the memory.

- 983d8e3: **Breaking:** `withBudget()` counts the calls inside it, as the README says. Until now, `maxTokens` and `maxCost` did nothing without `budgetMiddleware()` or `recordUsage()`, so code that never reached its limit can now throw a `BudgetExceededError`.

  **Remove `recordUsage()` for these calls inside `withBudget()`.** It always counts, so they count twice and the budget stops too early. The first time, there is a warning. Keep it for embeddings and for calls of other libraries.

  - **What counts:** `generateText()`, `generateObject()`, streams, templates, `.map()`, batches and `AgenticLoop`, with the amount that the provider reported if there is one. Embeddings do not count.
  - **In `.map()`**, the `BudgetExceededError` has the `results` that there are, also when a map in it or the callback itself asked.
  - **Missing token counts:** a number that is missing, negative or not finite counts as 0. An answer of a batch or an `AgenticLoop` step without any count gets an estimate.
  - **When it stops:** before each request to a model, also between the steps of a call with tools, once nothing is left. The request that passes the limit still gives its answer.
  - **With `budgetMiddleware()`** for the same budget, a call still counts once. The same goes for calls and `recordUsage()` inside the `generate` of an `AgenticLoop`, whose `usage` is for the whole step.
  - **Budgets that run at the same time** no longer count in each other.
  - **An outer budget** also gets the usage that passed the limit of an inner one.
  - **`AgenticLoop`** takes the name of the model as `modelId` next to `generate`, for its price.

  In a runtime without `AsyncLocalStorage`, `withBudget()` warns once and counts only what you record.

- 19128e2: Budgets count what Cloudflare asks for `@cf/openai/gpt-oss-120b`, $0.35 per million input tokens and $0.75 per million output tokens, not the price of a cheaper host of the same model. A `maxCost` can stop these calls earlier than before.

### Patch Changes

- 3aec7e4: The model that classifies a function for `define(name, args)` and `aiProxy` is now told that a function whose result is the answer of a person is always `human`. It chooses from the channels that exist: `chat`, `email`, `phone`, `sms`, `workspace` and `web`. It could choose `slack` and `custom`, which `HumanChannel` does not have.

  An unknown type is refused, as before, and nothing is defined. The model can still classify a function wrongly, so define one that needs a person with `define.human()`.

- 1289fbe: `createBedrockBatchJob()` writes its input in the form of the model: Titan, Nova, Llama and Mistral no longer get that of Claude. The limit of output tokens is lowered to what the model allows, as for single calls.
- fd965fb: The `fetch` of a code function is no longer lost when it is inherited or comes from a getter of a class (`define.code()`), and a list of hosts counts as it was when you called or stored the function.

  `generateAndRunCode()` refuses a wrong `fetch` before it asks the model. For `define(name, args, { fetch })`, the same hosts in another order are the same, and `null` as the third argument means no options.

- d827924: A function that is stored again as another kind in `DigitalObjectsFunctionRegistry` replaces the old one. Before, both stayed in the storage, and after a restart the wrong one could come back: code that you had replaced by a `human` approval counted again.

  - **Records of older versions:** if a name has several, the one that was written last counts. The others go when you store or delete the function. ai-functions 2.6.0 can still read an old one until then.
  - **`deleteAsync()`** deletes all records of the function. It left those of the other kinds.
  - **Several writes of one name** through one registry happen in the order of the calls. The older one could win, and a function could come back after `delete()` or `clear()`.
  - **The calls of a function** stay with it when its kind changes, if the provider has `put()`. If an older version left several records, `getCallHistory()` no longer shows the calls of the extra ones after the next store. They stay in the storage. With a server that does not know `put()` yet, such as an older NS Worker, the function gets a new record, and `getCallHistory()` no longer has the older calls.

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- de4cb0e: A function that is stored again in `DigitalObjectsFunctionRegistry` no longer keeps optional fields that its new definition leaves out, such as an old `code`, `system` or `model`. Before, they came back after a restart. In the storage, such a field is `null`. If you also run ai-functions 2.6.0 on the same storage, it gives such a field as `null` instead of leaving it out.

  A function that was stored again with an older version can still have such fields. Store it once more to remove them.

- 613fe96: `DigitalObjectsFunctionRegistry` finds a function again after a restart when `set(name, fn)` got another name than the definition has. It stored only the name of the definition, so the function was missing under its own name, and each `setAsync()` added one more record. The record now has the name that `set()` got, and `definitionName` if that of the definition is another one.

  A function that an older version stored this way is still found, under the name of its definition. Store it again under its name, and delete the old one if you do not need it.

- fcd2b11: `AgenticLoop` with `retryFailedTools: true` and `maxToolRetries: 0` calls a tool once. It never called it, and gave the model a result without a value or an error. `maxToolRetries` still counts all calls of a tool, also the first, and its documentation now says so.
- Updated dependencies [7b7138e]
- Updated dependencies [31eb311]
- Updated dependencies [fa4a4ea]
- Updated dependencies [4f6bba4]
- Updated dependencies [32d94e3]
- Updated dependencies [f839a62]
- Updated dependencies [fc36887]
- Updated dependencies [b4d8f2b]
- Updated dependencies [8833024]
- Updated dependencies [6f42f42]
- Updated dependencies [16bb338]
- Updated dependencies [227c7ae]
- Updated dependencies [e78c1c4]
- Updated dependencies [a7419a7]
- Updated dependencies [76829b8]
- Updated dependencies [570eaf2]
- Updated dependencies [f09b6ed]
- Updated dependencies [b32e79f]
- Updated dependencies [bdc75a4]
- Updated dependencies [f4ce9bc]
- Updated dependencies [2bf251b]
- Updated dependencies [db365a1]
- Updated dependencies [0793b08]
- Updated dependencies [7b80f86]
- Updated dependencies [5e169b0]
- Updated dependencies [ffe2dd0]
- Updated dependencies [f559996]
- Updated dependencies [c803ffd]
- Updated dependencies [3f53039]
- Updated dependencies [9e74328]
- Updated dependencies [1ee2a05]
- Updated dependencies [fd965fb]
- Updated dependencies [9626891]
- Updated dependencies [1f33c19]
- Updated dependencies [c0667d9]
- Updated dependencies [c08769b]
- Updated dependencies [fdbba62]
- Updated dependencies [883c48d]
- Updated dependencies [5da7e13]
- Updated dependencies [f3d54c1]
- Updated dependencies [c5865a7]
- Updated dependencies [0239b6b]
- Updated dependencies [641791a]
- Updated dependencies [6e15272]
- Updated dependencies [efe8c41]
- Updated dependencies [df65609]
- Updated dependencies [6bc734c]
- Updated dependencies [f2a9d3d]
- Updated dependencies [eaa5212]
- Updated dependencies [20d5378]
- Updated dependencies [eb479ad]
- Updated dependencies [ac62e79]
- Updated dependencies [e8d2db4]
  - ai-evaluate@3.2.0
  - language-models@2.7.0
  - ai-providers@2.7.0
  - digital-objects@1.3.0
  - @org.ai/types@2.7.0
  - ai-workflows@2.7.0

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

### Minor Changes

- **Security, Breaking:** the name of a model can no longer change the address of a request. The batches of Google and
  Bedrock, which have the name in the address, refuse one with `.` or `..` as a part, a control character, or one of
  `\`, `?`, `#` and `%`, before any request.

  Before, the token of the gateway or the key of Google could go to another address. Update if others can choose the
  model in your app. If they could before, also replace these keys.

- 0877fd9: **Breaking:** `decide` throws when the model does not give the number of one of the options. It returned `undefined`. Its stream now also ends with the option, not with the raw answer of the model.

  A field of a field of a promise, such as `` ai`a book`.author.name ``, and a field of the option that `decide` chose no longer resolve to `undefined`.

- cfed433: `AgenticLoop` returns the final answer with `stopReason: 'stop'` when it comes on the last allowed step. It reported `max_steps`, and with `strictMaxSteps` it threw the answer away.
- 7fcde2f: Items of a batch that have the same `customId` each get their own result. The provider now gets an ID for each of them that is unique within the batch, so it may answer in any order. You still see your own `customId`. Before, `withBatchQueue()` returned the last of these results for all of them, and only the first item in the queue was updated.

  An item for which the provider returns nothing fails with "The batch returned no result", in the queue and in the results. It stayed `pending` before. The results of a `BatchQueue` come in the order of its items.

- e5cb12d: `@smithy/signature-v4` and `@aws-crypto/sha256-js` are now listed as optional peer dependencies. The Bedrock batch code already loaded them to sign requests. Install both to use it; without them it still logs a warning and sends unsigned requests.

  Signatures now include the `host` header, which AWS requires. Two kinds of requests had a wrong signature and are fixed:

  - Calls through Cloudflare AI Gateway are signed for Amazon's URL instead of the gateway's.
  - `createBedrockBatchJob` encodes the S3 key of its upload, so a job name or prefix can have spaces and other special characters. It refuses a `.` or `..` part, which sent the upload to another key than the job reads.

- e3d7b90: `BudgetTracker` counts the cost of a model whose name is also a property of every object, such as `constructor`. It counted nothing before.
- 7e2f778: `clearAsync()` of the function registry clears the other kinds of function when one kind fails. Before, it stopped at the first error.

  - **More than one error:** it rejects with an `AggregateError`.
  - **Limit:** it gives up on a kind after 1,000 rounds of deletions.
  - **Message:** the error for functions that are still there says that somebody may have created them again.

- 9ad0290: `cacheMiddleware({ store: 'disk' })` gives back the response time as a `Date` and the bytes of a file as a `Uint8Array`, as the model returned them. They came back as a string and a plain object.
- 5eb3335: The disk store of `cacheMiddleware()` skips a malformed entry and keeps the others. Before, it lost every entry after it, also from the file. The bytes of a `Buffer` come back unchanged, as a `Uint8Array`.
- 2d75655: The disk store of `cacheMiddleware()` ignores an entry whose parts are malformed or that has no usage or finish reason, and asks the model again.
- c770190: Declarations now type-check for users who turn `skipLibCheck` off.

  - `getDefaultEmbeddingModel()` in `ai-functions` returns the model object of `ai` 6, whose `EmbeddingModel` type takes no type argument. `.modelId` still works on it.
  - `ai-functions` and `ai-providers` install `@types/json-schema`, which the declarations of the AI SDK need. `ai-tests` installs `@types/chai`.
  - `ai-evaluate` describes the bundler with its own types, so its main entry point no longer needs the global types of Cloudflare Workers. `CreateWorker` now names only the options that `ai-evaluate` passes and the results that it reads. A function written for the full types of `@cloudflare/worker-bundler` still fits.

- 6865a56: Budgets count the higher price that some models have for long prompts: Claude Haiku 5.5 above 100,000 tokens, GPT-5.4 and later above 272,000, Gemini 3.1 Pro above 200,000, Grok from 200,000, and some Qwen models. A `maxCost` counted up to five times too little for such a request, so it now stops earlier.

  `ModelPricing` has the new optional field `longPrompts`, which `findModelPricing` fills and `customPricing` accepts. The price depends on the prompt of one request, so call `recordUsage()` once per request and not with a sum.

  The cost of an `Agentic` step in `services-as-software` gets the price of each model call by the prompt of that call, not by the sum of its calls.

- aeb7af9: `AgenticLoop` sends the prompt to the model. Before, the model got only the system message, or no message at all, and then its own tool calls. Requests are therefore longer by the prompt.

  A tool that throws an error without a message, or something that is not an `Error`, counts as failed. Before, the model was told that it succeeded, and `continueOnError: false` did not stop the loop.

- 229613c: If a tool of `AgenticLoop` throws, the model gets the message of what was thrown, or its `error` text, with a short `code` and `status`. This holds for an `Error` and for any other object, which was `[object Object]` before. The model gets no other field, because it can hold a secret such as a request header, and at most 1,000 characters.
- 34dfc81: Tools reach the model in a form that providers accept:

  - The tools of `AgenticLoop.getToolsForSDK()` also have `inputSchema`, which the AI SDK reads since version 5. With only `parameters`, `generateText()` told the model of no parameters.
  - **Breaking for tools with a dot, a space or another special character in the name:** the keys of `getToolsForSDK()` are names that Anthropic, OpenAI and Google accept, such as `web_search` for `web.search`. The name `__proto__` becomes `___proto__`; a tool with that name was missing before. `run()` and `stream()` still report `web.search`. Their `messages` have the name that the model used.
  - New: `toolNamesForModel(names)` gives such names and the way back, and `toolInputForModel(schema)` makes a tool input for the AI SDK from a JSON Schema.
  - A function with `type: 'agentic'` tells the model the parameters of its tools, and not only their names and descriptions.

- 9c24bfc: More model names have their real price in `findModelPricing()` and in budgets, which counted $1/$3 per million tokens for them: the IDs that OpenAI and Anthropic themselves use (`gpt-5-chat-latest`), variants without a provider (`gpt-4o:extended`), `-latest` after a Claude version, `gpt-4-0613`, and the Bedrock IDs of Claude and Nova. A `maxCost` can therefore stop such requests earlier than before.

  `BudgetTracker` warns once for each model whose price is unknown, because it counts the default price for it.

- ce597e1: Budgets and `findModelPricing` know the prices of the models of December 2026, such as
  `claude-opus-5-6`, `claude-haiku-5-5`, `gpt-6.2-sol` and `gemini-4-neon`. A `maxCost` counted $1 and
  $3 per million tokens for them before, so it now stops earlier for most of them.
- dd7db83: **Breaking:** `ask`, `approve` and `review` no longer return an answer that no person gave. The model could fill in `pending`, `response`, `respondedBy` and `respondedAt`, so an approval could be made up. These functions ask nobody. They now write only the request:

  - `pending` is always `true`, and `requestId` comes from this package.
  - `text` is the request. `artifacts` has the version for the new option `channel`, such as `emailHtml` for `email`, or all versions if you read `artifacts` from the promise.
  - `response`, `respondedBy` and `respondedAt` are never set.

  This also holds for streams, `.map()`, batches and single fields of the promise. For a real answer, use `digital-workers` or `human-in-the-loop`. Check your code for `if (await approve(…))`: the result is an object, so that is always true.

- 42f1346: `findModelPricing()` takes a price from the model list wherever it can. `claude-3-5-haiku-latest` costs $0.80/$4 per million tokens instead of $0.25/$1.25, and `claude-3-5-sonnet-latest` $6/$30 instead of $3/$15, so a `maxCost` stops them earlier.

  The list has Claude 3.5 Sonnet at the price of Amazon Bedrock. Anthropic itself asked $3/$15, so the cost of direct calls is counted too high and a budget stops them too early. Set `customPricing` for the exact price.

  Bedrock ARNs and IDs with a context size (`...-v1:0:48k`) of Claude and Nova have a price. Claude 4.5 and later cost 10% more on Bedrock outside its global endpoint, and that is now counted.

- 0668de3: A field of an AI result works in the template of another function. `` ai`why ${book.author}` `` sent the text `${dep_0}` to the model instead of the author.

  - **Values:** fields, fields of fields, items of a list, and objects or arrays with such values in them work in every function that takes a template, also with `stream()` and in `.map()`. `decide` takes them as options too. Several fields of one result need one call of the model.
  - **Schema:** `book.author.name` asks the model for an author with a name, and `ideas[0]` of `list` asks for a list. Before, the first asked for a text and the second for a field with the name "0".
  - **Arrays, plain objects, `Map` and `Set`** in a prompt are YAML, also as items of `.map()`. A plain object was `[object Object]`, and an array was its items with commas.
  - **Objects with a text of their own**, such as a URL or an instance of a class with `toString()`, are still that text, now also inside an array or an object. A `Date` is its ISO text. An `Error` is only its name and message, whatever its `toString()` gives. An instance with `toJSON()` but no `toString()` is what that gives. An instance that also has a field such as `headers` or `cookies` can hold a login, so inside an array or an object it is only `[object Object]`.
  - **Other instances of classes** stay `[object Object]`, also inside an array or an object, because their fields can hold a secret. To send the fields, use single fields, or `{ ...user }` for all. `parseTemplate` sent such instances as YAML, and no longer does.
  - **`.map()`:** `do` and `decide` work in the callback. They gave no result.
  - **`stream()` of a field** gives that field. A stream that fails no longer has a second, unhandled rejection, which could end a Node process.
  - **Memory:** a field that was read is freed after use. Each one stayed in memory, about 1.2 KB.

  **Breaking:** these now throw, and send nothing:

  - a prompt with a field that the other answer does not have. It said "undefined".
  - a promise inside an instance of a class, a `Map` or a `Set` in a prompt. Await it first.
  - an object that contains itself, or that has more than 500 levels.
  - a function or a symbol inside an array or an object.
  - a prompt with the `prompt` text of another promise that has such values. Use the promise itself.
  - `parseTemplate` and `withTemplate` with a promise as value, because they cannot wait. `createTemplateFunction` waits.

  The placeholders in `prompt` have a new form, so that text of yours such as `${dep_0}` is never replaced. `${dep_0}` still works with `addDependency()`.

- 4c44614: `getRecentCalls()` of the digital-objects registry returns the latest calls, the newest first. It returned the oldest calls, the oldest first.
- a1febeb: The function registry on digital-objects now works with more than 100 records. `clearAsync()` and `clear()` remove every stored function, `listAsync()` names every function, and `getCallHistory()` returns every call. Before, each stopped after the first 100 (of each kind of function). `clearAsync()` also rejects when the provider does not delete a function.
- 98bfc10: Budgets and `findModelPricing` assume a price for a part of a model name, and a warning says of which model. `claude-opus` gets the price of the model that `resolve()` finds, and `gpt-6`, for which it finds none, the highest input plus output price of the models that fit. They counted $1 and $3 per million tokens before. The model is in the new optional field `assumedModel` of `ModelPricing`, and `modelsFor()` of `language-models` lists all that a short name can mean.

  `deepseek-flash`, the name that DeepSeek uses, counts DeepSeek's price at peak hours: $0.30 and $1.20 per million tokens.

  A model is free only by its full ID or with `:free`. `llama-3.3-70b`, which runs a free variant here, counts the price of the paid model, because the name can come from another host. Without a paid model it has no known price.

  A model that costs a fixed amount per request and nothing per token, such as `google/lyria-4`, has no known price now. It counted as free; now it gets the default price and the warning.

- 9da2177: `maxTokens` and `maxSteps` have an effect. The AI SDK stopped reading both names in version 5, so they were ignored.

  - **Breaking: `maxTokens` limits the answer** of `generateObject()`, `generateText()`, `streamObject()`, `streamText()` and everything built on them, also in `.map()`. The thinking of a model counts too, so a value that did no harm until now can cut answers off: raise it or leave it out. `maxOutputTokens`, the name of the AI SDK, works as well.
  - **Breaking: an answer that was cut off does not look complete.** `generateObject()`, the streams of `streamObject()` and `.stream()`, `.map()`, and the functions that return only a text throw the new `OutputLimitError`, with every version of `ai` 6. It has the part of the `text` that there is, and the `usage` of all steps of the call if the AI SDK tells it. `generateText()` and `streamText()` give the text with its `finishReason`, as before, and write a warning to the console. An answer of Claude that ended because its context window is full counts as cut off too, if the package of the provider tells.
  - **Breaking: a batch result that the provider cut off has the status `failed`**, with an `error` and the reason in `cutOff`. It still has the part of the `result` that there is. This holds for all batch and flex adapters.
  - **Breaking: `.map()` throws when a request of a flex or batch run fails**, as it did when it asks immediately. The item was `undefined`. An answer that does not fit, such as an option of `decide` that does not exist, counts as failed too.
  - New: an error of `.map()` has the `results` of the other items in their places, because they are paid for. When it asks immediately, these are the items until the failure.
  - New: `cutOffReason(result)` tells why a result of `generateText()` was cut off, or gives nothing if it is complete.
  - **Breaking: `maxSteps` lets the model go on after a tool call**, up to that many calls of the model. Until now there was one call, so the text was often empty. `usage` of the result is that of the last call; `totalUsage` has the tokens of all calls, so use that for costs. New: `stopWhen`, for another condition; it wins over `maxSteps`.
  - New in the types, and passed on as before: `stopSequences`, `providerOptions`, `timeout` and `onStepFinish`.
  - **Types:** `headers` and `experimental_telemetry` have the types of the AI SDK. A header can be `undefined`, and the metadata of telemetry can have other values than strings. Code that reads these options may need a check.
  - The Google adapter sets no limit of 8192 tokens any more. Without `maxTokens`, the default of the model counts.
  - The batch adapter in memory reports no `usage`. It reported 100 and 200 tokens for every item.

- 45cd3a0: `AgenticLoop` gives the model each tool call before its result, and the result carries the ID of the call. The order was reversed, which model providers refuse. The text that came with a tool call is kept too.

  `continueOnError: false` now ends the loop after a step in which a tool failed, with `stopReason: 'error'`. It had no effect before. The default is now `true`, which is how the loop always behaved.

- 07f4749: `BudgetTracker` counts the price in the `language-models` catalog, by ID or alias, for all models. It knew 19 models, and every other one cost $1 per million input tokens and $3 per million output tokens. `deepseek/deepseek-chat`, for example, now costs less, and `sonnet` and `anthropic/claude-opus-4.5` cost more, so a `maxCost` can be reached earlier or later than before. Only a model that nobody knows still costs the old default. `customPricing` comes first, as before.

  The new `findModelPricing(model)` returns that price, or `undefined`. The cost estimates of `services-as-software` use it too.

- 60c88dc: **Breaking:** `read()` and `browse()` now fail with a clear "not supported yet" error. `read()` asked a model for the content of a URL that the model could not open, and `browse()` returned an object with empty methods, so both gave you made-up data. Fetch the page yourself and pass its text to another function.
- c965add: `withBatchQueue()` returns the results of the items that your function returns, in that order, and with their type. It ignored them and always returned the result of every item. It still does so if your function returns no items.

  The README named this helper `withBatch`, which is another function.

- 0abd67f: The services on Workers AI ask `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. Cloudflare stopped `@cf/meta/llama-3.1-8b-instruct` on 30 May 2026 and requests to it fail. This concerns `askAI()` and `decide()` of `DigitalWorkersService`, `executeWithAI()` of `TaskService`, and the plans and the actions `think` and `reason` of `AgentService`.

  - **Output costs 2.7 times as much as with the old model:** $2.253 instead of $0.827 per million tokens. Input costs $0.293 instead of $0.282.
  - The prompt and the answer can have 24,000 tokens together instead of 7,968, so a long prompt gets a longer answer.
  - The variable `WORKERS_AI_MODEL` chooses another model, which must give its answer in `response`. A blank one takes the default. The services know the context windows of `@cf/meta/llama-4-scout-17b-16e-instruct` and `@cf/ibm-granite/granite-4.0-h-micro`; for another model, set `WORKERS_AI_CONTEXT_WINDOW`.
  - The error of a failed request names the model and the variable.

  A batch for the `cloudflare` provider without a model asks the same model. It asked `mistral/mistral-7b-instruct-v0.1` at the address of OpenAI, which could not answer. A batch with a model of Workers AI now goes to the chat address that the AI Gateway has for it, with the API token.

  New in `@org.ai/types/workers-ai`: `WORKERS_AI_MODEL`, the default, `workersAIModel(variables)`, `requestFailed(model, error?)` and `answerText(response)`. `outputLimit` and `isCutOff` take the context window as their last argument.

### Patch Changes

- 64af629: `decide()` returns the chosen option again. It failed on every call with
  "AIPromise properties are read-only".

  `embedText()` and `embedTexts()` work with AI SDK 6, which requires a list of
  warnings from the embedding model.

  Reading several properties of one `AIPromise` at the same time makes one model
  call. Each property used to make its own call and could see a different answer.

- 2a8ca34: Fix two features that called `require()` from an ES module and so did not work in Node. `findSimilar`, `pairwiseSimilarity` and `clusterBySimilarity` threw a `ReferenceError`. `cacheMiddleware({ store: 'disk' })` ignored the error and never read or wrote its file.
- 35073c1: Stop a failed batch auto-submit from raising an unhandled rejection, which ended the Node process, when the caller handles the failure through the `error` event or `submissionError`.
- b786a06: `withContext()` keeps its settings across `await` in two cases where it lost them. The code after the first `await` then used the default model and provider. It never used the settings of another call.

  - Node: calls that ran while the module was still loading `AsyncLocalStorage` in the background.
  - Cloudflare Workers with `nodejs_compat`, where the runtime does not report a Node version. This affected every call.

  In Workers, the package needs `nodejs_compat`. With `nodejs_als` alone, it does not load. Settings are still lost after the first `await` in browsers, which have no `AsyncLocalStorage`. Node before 20.16, and 22.0 to 22.2, still load it in the background, so calls made while the module loads can lose them too.

- Updated dependencies [43abc75]
- Updated dependencies [ae7d428]
- Updated dependencies [40c62a1]
- Updated dependencies [64af629]
- Updated dependencies [6cfb42b]
- Updated dependencies [cf1a6e4]
- Updated dependencies [d58d6a4]
- Updated dependencies [65d47e5]
- Updated dependencies [cc04d88]
- Updated dependencies [4ad7d69]
- Updated dependencies [6c7b586]
- Updated dependencies [43fe789]
- Updated dependencies [8670aa5]
- Updated dependencies [69efbd9]
- Updated dependencies [97d8ad8]
- Updated dependencies [fae402b]
- Updated dependencies [eef4ee5]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [e73d76a]
- Updated dependencies [32380d5]
- Updated dependencies [3448d0e]
- Updated dependencies [d5a5f3b]
- Updated dependencies [9520904]
- Updated dependencies [397abde]
- Updated dependencies [12d3158]
- Updated dependencies [62b6d20]
- Updated dependencies [62b7fd8]
- Updated dependencies [af0e825]
- Updated dependencies [863b625]
- Updated dependencies [ad9b848]
- Updated dependencies [8c0eec4]
- Updated dependencies [eddba46]
- Updated dependencies [48226db]
- Updated dependencies [e587d24]
- Updated dependencies [f9a5c0c]
- Updated dependencies [c770190]
- Updated dependencies [b6bd84a]
- Updated dependencies [6865a56]
- Updated dependencies [761e422]
- Updated dependencies [5d8bdd8]
- Updated dependencies [2ff0609]
- Updated dependencies [57e1923]
- Updated dependencies [5625e7f]
- Updated dependencies [51a7103]
- Updated dependencies [044f464]
- Updated dependencies [4002b59]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [c8f9fc1]
- Updated dependencies [c7961c6]
- Updated dependencies [59fcb3b]
- Updated dependencies [6484890]
- Updated dependencies [5107379]
- Updated dependencies [e9da03f]
- Updated dependencies [517d65d]
- Updated dependencies [78bcbc9]
- Updated dependencies [402e132]
- Updated dependencies [391cd0f]
- Updated dependencies [732e446]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [acfb7a9]
- Updated dependencies [ccb9d2f]
- Updated dependencies [a752638]
- Updated dependencies [51f0773]
- Updated dependencies [98bfc10]
- Updated dependencies [7cd5b8d]
- Updated dependencies [6484890]
- Updated dependencies [e9bc1f9]
- Updated dependencies [044ec6a]
- Updated dependencies [48ac640]
- Updated dependencies [73342ed]
- Updated dependencies [6b84503]
- Updated dependencies [ba3156f]
- Updated dependencies [1db5b80]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
- Updated dependencies [cb5064d]
- Updated dependencies [73d4872]
- Updated dependencies [284c968]
- Updated dependencies [13ca109]
- Updated dependencies [b8b2303]
- Updated dependencies [43bb4fc]
- Updated dependencies [d6de626]
  - ai-workflows@2.6.0
  - digital-objects@1.2.0
  - ai-evaluate@3.1.0
  - ai-providers@2.6.0
  - language-models@2.6.0
  - @org.ai/types@2.6.0

## 2.5.0

### Minor Changes

- d574ed8: ai-functions: `runInSandbox` follows ai-evaluate 3.0 - `env.loader` only, Node >= 22 for the Node fallback (aip-263g.12)

  Release decision (aip-263g.12, integrator): only `ai-evaluate` takes the 3.0.0
  major; it leaves the fixed changeset group so the other 17 packages are not
  cascaded to a new major. `ai-functions` therefore ships this under a minor,
  but the first two items below change behaviour for callers that used the
  `LOADER` / `TEST` aliases or ran the Node fallback on Node < 22 - read them
  as breaking for those callers.

  - **Breaking:** `runInSandbox(options, env)` - and so `DefinedFunction.call`
    and `generateAndRunCode` with an `env` - switches on `env.loader` only; the
    uppercase `LOADER` / `TEST` aliases ai-evaluate 2.x accepted are gone, and
    an env carrying only `LOADER` takes the Node fallback instead of the
    Dynamic Workers loader. Rename the wrangler binding to `loader`.
  - **Breaking:** the Node fallback runs on `ai-evaluate/node`'s Miniflare 5
    host, which requires **Node >= 22** (Miniflare 5 is skipped at install time
    on older Node; the first sandboxed call then fails with
    `MINIFLARE_UNAVAILABLE_ERROR`). Every package that depends on
    `ai-functions` inherits that floor on Node.
  - The Node fallback now holds its own `createLocalRuntime()` handle rather
    than the process-wide host: `disposeSandbox()` tears down only the host
    ai-functions created, and the next sandboxed call starts a fresh one. A
    process still exits on its own without calling it (an idle host is unref'd).

- b2c1c83: ai-functions: `disposeSandbox()` releases the Miniflare host behind the Node sandbox fallback

  The Node fallback in `runInSandbox` uses the process-wide host from
  `ai-evaluate/node`, which is unref'd while idle so a process exits on its own
  without any teardown. `disposeSandbox()` shuts it down early (test teardown)
  and is a no-op if the Node entry was never used.

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [3111c86]
- Updated dependencies [b97d038]
- Updated dependencies [9ba30c2]
- Updated dependencies [eb9ec75]
- Updated dependencies [2d48c58]
- Updated dependencies [b907460]
- Updated dependencies [0f7dd9e]
- Updated dependencies [21a77e7]
- Updated dependencies [bd4697a]
- Updated dependencies [5c4c588]
- Updated dependencies [815a9ce]
- Updated dependencies [aef9570]
- Updated dependencies [fbad990]
- Updated dependencies [db0ede1]
- Updated dependencies [f9a8899]
- Updated dependencies [93803c4]
  - ai-evaluate@3.0.0
  - @org.ai/types@2.5.0
  - ai-workflows@2.5.0
  - ai-providers@2.5.0
  - language-models@2.5.0

## 2.4.0

### Minor Changes

- 4d58f5f: Route ALL dynamic code execution in `ai-functions` through `ai-evaluate`'s
  V8-isolate sandbox (Cloudflare Dynamic Workers, Miniflare fallback in Node), and
  ban `new Function`/`eval`.

  - **ai-evaluate fix:** the loaded-worker binding now passes under the Dynamic
    Workers loader-factory `env:` field (was `bindings:`), so the loaded worker's
    `env.TEST` resolves and the tests/SDK eval path works. Both `loader.get`
    callbacks are annotated `Promise<WorkerCode>` so a `bindings:` typo fails
    typecheck.
  - **Path A — `type: 'code'` stays deterministic, no model:** `handler` is a
    direct call (unchanged); inline `code` now runs via `evaluate({ script })`
    instead of `new Function` (JSON-serializable args only).
  - **Path B — new `generateAndRunCode`:** the non-deterministic generate → run →
    test → return capability. A model authors code, the sandbox runs and tests it,
    and the executed result is returned. Separate from `type: 'code'` so
    determinism is never blurred; string-only `generateCode()` is retained.
  - An optional `env` (host Workers env carrying `LOADER` + `TEST`) threads through
    `DefinedFunction.call(args, env?)` and `generateAndRunCode(def, args, env?)`;
    when absent, execution falls back to the Miniflare-backed Node runtime.

  `ai-functions` now depends on `ai-evaluate` (`workspace:^`). Both packages are in
  the fixed-version group, so this minor bump cascades across the group.

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-evaluate@2.4.0
  - @org.ai/types@2.4.0
  - ai-providers@2.4.0
  - language-models@2.4.0

## 2.3.0

### Minor Changes

- 9e2779a: Make `kind: 'code'` deterministic.

  Previously `defineFunction({ type: 'code' })` LLM-**generated** code at call time. A `CodeFunctionDefinition` now carries a deterministic `handler: (input) => output` (or an inline `code` string body), and `executeCodeFunction` runs it with **no model in the call path**. This aligns `Code` with the documented "Code = deterministic" contract (a fetch/transform/rule handler), keeping `Generative` / `Agentic` / `Human` semantics intact.

  The code-**authoring** behavior (have a model write code) is preserved but moved to an explicit, opt-in path so the change is not silent:

  - New `generateCode(definition, args)` export — returns generated source as a string.
  - New `CodeGenerationDefinition` type for that path.
  - `define.code(...)` now defines a deterministic handler function.
  - Auto-define (`define(name, args)`) authors a self-contained body once at define time and carries it as an inline `code` body, so the resulting function is deterministic on every call.
  - The `generate('code', prompt)` primitive is unchanged (a string-prompt code-authoring helper, distinct from the `FunctionDefinition` union).

  `CodeFunctionDefinition` drops `includeTests` / `includeExamples` (relocated to `CodeGenerationDefinition`). The four `*FunctionDefinition` shapes and the `FunctionDefinition` union remain source-compatible for consumers binding to the type surface.

### Patch Changes

- Updated dependencies [2787830]
  - language-models@2.3.0
  - ai-providers@2.3.0
  - @org.ai/types@2.3.0

## 2.2.0

### Minor Changes

- Make `kind: 'code'` deterministic. A `CodeFunctionDefinition` now carries a
  deterministic `handler: (input) => output` (or an inline `code` string body)
  and `executeCodeFunction` runs it with **no model in the call path** — the
  documented "Code = deterministic" contract. The previous call-time code
  _generation_ behavior is preserved but moved to an explicit opt-in path: the
  new `generateCode()` export (+ `CodeGenerationDefinition` type). `define.code`
  now defines a handler; auto-define authors a body once at define time and
  carries it as inline `code`. `Generative` / `Agentic` / `Human` semantics are
  unchanged; the `generate('code', prompt)` primitive is unchanged.
  `CodeFunctionDefinition` drops `includeTests` / `includeExamples` (relocated
  to `CodeGenerationDefinition`).
- Deepen `language-models` with per-model resilience and tier policy data
  (aip-70mk). The `ModelPolicy` MDXLD type (`$type: 'ModelPolicy'`) and
  `policyFor()` derivation layer now live in `language-models`. The runtime
  machinery in `ai-functions` (`RetryPolicy`, `CircuitBreaker`,
  `FallbackChain`) gains `forModel(alias)` factories that read policy from
  the catalog. Default behaviour is preserved when no alias is provided.
- New helpers: `tiersForModel(alias)`, `modelSupportsTier(alias, tier)`,
  re-exported `modelPolicyFor` (alias for `policyFor`).
- New types re-exported: `ModelPolicy`, `BatchTier`, `RetryPolicyData`,
  `CircuitBreakerPolicyData`, `ErrorCategoryName`, `FlexAdapter`.

## 2.1.3

### Patch Changes

- Documentation and testing improvements

  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

- Updated dependencies
  - ai-core@2.1.3
  - ai-providers@2.1.3
  - language-models@2.1.3

## 2.1.1

### Patch Changes

- 6beb531: Add TDD RED phase tests for type system unification

  - ai-functions: Add tests for AIFunction<Output, Input> generic order flip
  - ai-workflows: Add tests for EventHandler<TOutput, TInput> order and OnProxy/EveryProxy autocomplete
  - ai-database: Existing package - no changes in this release
  - @org.ai/types: New shared types package with failing tests for RED phase

  These tests document the expected behavior for the GREEN phase implementation where generic type parameters will be reordered to put Output first (matching Promise<T> convention).

  - ai-providers@2.1.1
  - language-models@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-providers@2.0.3
  - language-models@2.0.3

## 2.0.2

### Patch Changes

- workspace fix
  - ai-providers@2.0.2
  - language-models@2.0.2

## 2.0.1

### Patch Changes

- fixed dependencies
  - ai-providers@2.0.1
  - language-models@2.0.1
