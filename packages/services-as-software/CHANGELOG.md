# services-as-software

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

- 16dfbff: A v3 service delivers exactly the output that a person approved. Until now, whoever read the `clarification-needed` event, or the step itself, could still change that output before or after the approval, and the service delivered the change. The `output` in the request is now a copy, one for each reader. To correct an output, refuse it.

  After an approval, each reader of the `delivered` event and `handle.result` have a payload of their own. They shared one object, so a reader could change what the others got. The previews of such a service are copies too, one for all readers. This does not apply to a payload that is not plain data, which only a step after the approval can return, and to a service without an approval.

  **Breaking:** an output that a person has to approve must be plain data: objects, arrays, primitive values, `Date`, `Map`, `Set`, `ArrayBuffer` and typed arrays. With a function, an instance of a class (also of a subclass of `Array`), a symbol as a key or an array or typed array with other fields in it, or more than 1,000 levels deep, the invocation fails before it asks. So it does for a field that is not enumerable. Return data from the step, such as `{ total: invoice.total }` in place of `invoice`.

- 563c489: A model that you create yourself with version 2 of `@ai-sdk/anthropic` or version 3 of `@ai-sdk/amazon-bedrock` leaves the tokens of the cache out of its `inputTokens`. `withBudget()`, `budgetMiddleware()` and the costs of `services-as-software` now count them. A budget with such a model and a cache stopped too late, and can now stop earlier.

  This also holds for a cache that is larger than the whole `inputTokens`, which shows that they are without it.

  For such a model, `cacheTokens()` also returns `inputTokens`, the whole prompt. Put it after your own `inputTokens` in `recordUsage()`, as in its example: `{ inputTokens, outputTokens, model, ...cacheTokens(step) }`.

- a5687ba: Tokens that Anthropic keeps in its cache for an hour now count at their own price, which is twice that of the input. They counted at the price for 5 minutes, which is 37.5% lower, so a budget could stop too late. This holds for `withBudget()`, `budgetMiddleware()`, batches and the costs of `services-as-software`. On Bedrock, the package of the AI SDK does not report which tokens these are, so they still count at the lower price.

  `cacheTokens()` and the `usage` of a batch have the new `cacheWrite1hInputTokens`, a part of `cacheWriteInputTokens`, and `recordUsage()` takes it. A price of your own can have `cacheWrite1hInputPricePerMillion`.

- 32d94e3: **Breaking:** With Anthropic and Bedrock, `usage.inputTokens` of a model from `ai-providers` is now the whole prompt, as with the other providers. It left out the tokens that the provider read from its cache or wrote to it. So with a cache, the budgets of `withBudget()` and `budgetMiddleware()` and the `cost-incurred` events of `services-as-software` were far too low there. They are now higher, and a budget that was enough can now stop a run. If you add `cachedInputTokens` or `cacheCreationInputTokens` to `inputTokens` yourself, remove that. A model that you create yourself with version 2 of `@ai-sdk/anthropic` or version 3 of `@ai-sdk/amazon-bedrock` still leaves them out of its usage.

  Tokens from a cache and tokens written to it now have their own prices, if the price list has them and the usage tells them apart from the others. Else they have the price of the input. For OpenAI and Google, this makes the costs with a cache lower. The price for writing is that for the shortest time, except the hour of Anthropic. A price for writing that is below that of the input, as the list has for Gemini, does not count.

  The batches of Anthropic, Bedrock and Claude on Cloudflare count the cache in the same way: `usage.promptTokens` is the whole prompt, with the parts `cachedInputTokens` and `cacheWriteInputTokens` if there are any. The batches of OpenAI and Google have these parts too, so their costs with a cache are lower. An answer that ends in an error because the package of the provider cannot read it counts its cache too.

  `budgetMiddleware()` counted nothing if `wrapLanguageModel()` got a model of AI SDK 5 directly, such as one from `ai-providers`. Now it counts it.

  In `ai-functions`, `recordUsage()` takes these tokens as `cachedInputTokens` and `cacheWriteInputTokens`, which are parts of `inputTokens`. The new `cacheTokens()` reads them from the result or the step of a call. A price has the optional `cachedInputPricePerMillion` and `cacheWriteInputPricePerMillion`, and `findModelPricing()` gives them from the catalog. For your own prices without them, all input tokens have the same price.

  In `language-models`, the type of `pricing` has `input_cache_read` and `input_cache_write`.

- 3f63ac0: A `cost-incurred` event has the new field `costUsd`: what the step cost in US dollars, not rounded. It can be an estimate: from the price list if the provider does not report the cost, or a guess, marked `estimated`, if it reports no usage either. Use it to add up costs and to compare them with a limit. The error of `invoke()` for `budget` now says so.

  `cost` is as before, and its docs now say that its amount is not in the smallest unit of the currency, as that of every other `Money`. It is in millionths of a cent, so `100_000_000n` is 1 US dollar. If you read it as cents, a call of $0.018 looks like $18,000, and a limit of $1 is reached at once. Code that makes such events itself, for example in a test, must add `costUsd`: without it, the typecheck fails.

- abcf6e9: A generative step of a service sends its `cost-incurred` event also when its answer was cut off or does not fit the schema, before it fails. Such an answer is paid for, but no event said so. Sums over these events can therefore be higher.

  An error of `generateObject()` about an answer now has its `providerMetadata`, which is of the last step only. If the answer does not fit the schema, it also has the `usage` of all steps of the call.

- d7fff45: A `cost-incurred` event has `estimated: true` when the provider reported neither the tokens nor the cost of a model call of the step. The amount is then a guess: a call without any usage counts as $0.001, as before. Until now nothing told such an amount from a real one.
- 570eaf2: Budgets and the costs of `services-as-software` now count what a provider charges above the list price for a faster tier or a region. They counted the list price, so a budget could stop too late.

  - **Fast mode of Claude** counts at twice the price, and that of OpenAI (`fast`, `priority`, `ultrafast`) at the price in its list. The answer tells it, or else the request, such as for a stream that breaks off.
  - **`inference_geo: 'us'`** of Claude counts at 1.1 times the price, also in a batch.
  - **The regional addresses of OpenAI**, such as `eu.api.openai.com` in the settings of `ai-providers`, count at 1.1 times the price for models from March 5, 2026 on.

  A price in `customPricing` counts as it is. `cacheTokens()` also returns `serviceTier` and `isRegional` if they raise the price, and `recordUsage()` takes them. The README lists the cases we know that a budget still cannot see. `surcharge()` gives the factor for a cost that you calculate yourself.

- b546f03: **Breaking:** a human step of a v3 service that is answered with `choice: 'reject'` ends the invocation with the reason `'evaluator-blocked'`, whatever its `rationale` is. Until now the service delivered the text "reject". A text in `payload` is the reason in the error.

  **Breaking:** a human step with the `rationale` `'approval'` or `'regulatory'` goes on only with `choice: 'approve'`. Its request has the choices `'approve'` and `'reject'`, and in `output` what the person approves. The next step gets that output, and not the answer. An answer with another choice, only a `payload`, or nothing fails the invocation. If the person gives you data or a text of their own, use the `rationale` `'physical'`, `'trust'` or `'premium'`, and send it as the `payload`.

  With these three, `choice: 'approve'` without a `payload` passes on what the step got, and not the text "approve".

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

- b48c1b9: `verify()` with `emitToCascadeEventLog: true` no longer writes an output to the action log that a person refused, or that still waited for an approval. A `clarification-needed` event is there without the `output` of its request, and a `preview-available` event has its `payload` only if the invocation delivered. If you ran `verify()` with an earlier version, look for such outputs in the `verify-step` actions, and delete those that must not be there.
- 5e47ba6: - `onRequest` of `human-in-the-loop` always gets a copy of the request. It got the object of the store itself if the store returns instances of a class, and it was not called for a request with a very deep input.
  - If `clarificationTimeout` of `services-as-software` is longer than about 25 days, it is cut to that, as before. The error now says how long it waited, and not the time that you set.
- 35f4eaa: A question of a v3 service stays open until it is answered. Whoever starts to read `handle.events` later, or again after a lost connection, gets the open `clarification-needed` event first. Until now that reader never saw it. If two readers answer, the first answer counts.

  **Breaking:** the invocation fails if nobody reads `handle.events` within five seconds after a question, whatever `clarificationTimeout` is. An iterator counts only after its first `next()`. A human step waited for the whole `clarificationTimeout` before, and with `0` for ever. Start to read the events right after `invoke()`. Once somebody has the question, only `clarificationTimeout` limits the wait: with `0`, call `handle.cancel()` to end it.

- 5da7e13: Budgets and cost events count what OpenRouter charged for a call, not its list price. The list price is often that of the cheapest host, so a call could cost several times as much, and `maxCost` stopped too late.

  - **`ai-providers`** keeps the amount of each OpenRouter answer in `providerMetadata.openrouter.usage`, for texts, objects, streams and each step of a call with tools.
  - **`ai-functions`:** `budgetMiddleware()` counts it. New are `reportedCost(providerMetadata)` and the field `reportedCost` of `recordUsage()` and `recordRequest()`. It counts before `customPricing`. `generateObject()` now returns `providerMetadata` too.
  - **`services-as-software`:** the `cost-incurred` events of generative and agentic steps and the `costUsd` of a review panel use it.

  With your own provider key at OpenRouter, the amount is its fee plus the price of the provider, with its fee per request if it has one. Without a usable amount, or with 0, the price list counts as before.

- eb89863: The question of a human step with the `rationale` `'physical'`, `'trust'` or `'premium'` has `refuseWith: 'reject'` in its request. Offer that choice to the person: any other answer, such as `'no'` or a `payload` with the text "reject", is taken as their work and delivered.

  **Breaking:** a refusal may differ in case and in spaces around it, such as `'Reject '`. In these three steps, that text was delivered. An approval still has to be exactly `'approve'`.

- 01efaf6: When an action could not be logged, the warning no longer prints the fields of the error, which can hold the keys of a request. It goes to the logger of `configureLogger()` from `ai-functions`, which gets the whole error.
- 9ccf0e9: **Breaking:** `invoke()` of a v3 service throws for `idempotencyKey`, `budget` and `priority`, and `run()` of an `EvaluatorPanel` for `killThreshold`. They are no longer in the types. Nothing read them, so there was no limit on the cost and no protection against a second run. An option that is `undefined` or `null` is still fine.

  - In place of `idempotencyKey`, keep the first handle and use it again.
  - In place of `budget`, add up the `cost-incurred` events, and call `handle.cancel()` when it costs too much.
  - Leave out `priority`: each invocation starts at once.

- 565d2c2: **Breaking:** a step of a v3 service that needs the sign-off of a person now asks for it, and nothing is delivered without the approval. Until now such a step was delivered without any review. This concerns:

  - an agentic step with `mode: 'manual'` or `mode: 'supervised'`, whatever its `signOff` is, and one with `signOff: 'human'`
  - any agentic, code or generative step with `oversight: { mode: 'manual' }` or `'supervised'`

  After the work of the step, `handle.events` has a `clarification-needed` event. Its `request` has the `output` and the choices `'approve'` and `'reject'`. Answer it with `handle.clarify({ requestId, choice: 'approve' })`. Later steps and previews get the output only after that. The invocation fails:

  - with the reason `'evaluator-blocked'` after `'reject'`. A text in `payload` is the reason in the error.
  - with the reason `'timeout'` without an answer in time. **That is only 30 seconds by default**, so set `clarificationTimeout`.
  - if nobody reads `handle.events` within five seconds after the question.
  - if the answer is neither of the two choices.

  The model and the tools of the step have run by then: a refusal does not undo what a tool did, and `cost-incurred` still reports the cost. If no person has to approve a step, set `mode: 'autonomous'`, also in its `oversight`, and leave out `signOff: 'human'`.

  **Breaking:** `verify()` fails for a service with such a step, or with a human step, unless you pass the new option `onClarification`, which answers the request. A human step failed there after 30 seconds before.

  The `delivered` event has `notReviewed: true` if an agentic step has the `signOff` `'self'`, `'peer'` or `'panel'`, because nothing does these reviews yet.

### Patch Changes

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- Updated dependencies [69e731d]
- Updated dependencies [31eb311]
- Updated dependencies [bd67d2e]
- Updated dependencies [3aec7e4]
- Updated dependencies [03aae53]
- Updated dependencies [5b7f504]
- Updated dependencies [1a55b0f]
- Updated dependencies [afc05cc]
- Updated dependencies [fa4a4ea]
- Updated dependencies [c1e64cd]
- Updated dependencies [8d4a8de]
- Updated dependencies [fba01b7]
- Updated dependencies [3ad8bcd]
- Updated dependencies [c7b9367]
- Updated dependencies [536d4fd]
- Updated dependencies [1289fbe]
- Updated dependencies [00ba322]
- Updated dependencies [71f91d0]
- Updated dependencies [4f6bba4]
- Updated dependencies [4a10c75]
- Updated dependencies [40f577f]
- Updated dependencies [04594b4]
- Updated dependencies [d5f0e5b]
- Updated dependencies [542c096]
- Updated dependencies [8c80209]
- Updated dependencies [05a7f45]
- Updated dependencies [563c489]
- Updated dependencies [2b4e98c]
- Updated dependencies [a5687ba]
- Updated dependencies [32d94e3]
- Updated dependencies [a17de3d]
- Updated dependencies [b022c6e]
- Updated dependencies [e77c6bb]
- Updated dependencies [8bb1c60]
- Updated dependencies [f839a62]
- Updated dependencies [fc36887]
- Updated dependencies [b4d8f2b]
- Updated dependencies [8833024]
- Updated dependencies [f17743c]
- Updated dependencies [5c25cb8]
- Updated dependencies [9d7131e]
- Updated dependencies [bc17102]
- Updated dependencies [000c16f]
- Updated dependencies [dcc6135]
- Updated dependencies [9b5141c]
- Updated dependencies [e7d1b4e]
- Updated dependencies [abcf6e9]
- Updated dependencies [83ccdd8]
- Updated dependencies [301e07f]
- Updated dependencies [74b937a]
- Updated dependencies [fa5116a]
- Updated dependencies [52a49f2]
- Updated dependencies [dae4bd5]
- Updated dependencies [60eea1f]
- Updated dependencies [7072592]
- Updated dependencies
- Updated dependencies [1b77478]
- Updated dependencies [7da42f1]
- Updated dependencies [56d5bf4]
- Updated dependencies [b8b8a00]
- Updated dependencies [dc62038]
- Updated dependencies [5a6cfb0]
- Updated dependencies [0cad164]
- Updated dependencies [1d5c219]
- Updated dependencies [05c8505]
- Updated dependencies [72fd2de]
- Updated dependencies [77bd56d]
- Updated dependencies [c393505]
- Updated dependencies [8cb97aa]
- Updated dependencies [16bb338]
- Updated dependencies [227c7ae]
- Updated dependencies [e78c1c4]
- Updated dependencies [9ee97e4]
- Updated dependencies [570eaf2]
- Updated dependencies [fd965fb]
- Updated dependencies [073d428]
- Updated dependencies [51fdf3f]
- Updated dependencies [5d5fb72]
- Updated dependencies [3ff3c7d]
- Updated dependencies [9439d48]
- Updated dependencies [f2f0ba4]
- Updated dependencies [b32e79f]
- Updated dependencies [b32e79f]
- Updated dependencies [b32e79f]
- Updated dependencies [68097d1]
- Updated dependencies [efe6816]
- Updated dependencies [2725163]
- Updated dependencies [4b5fad5]
- Updated dependencies [bdc75a4]
- Updated dependencies [f4ce9bc]
- Updated dependencies [073d428]
- Updated dependencies [0e02932]
- Updated dependencies [7c7d718]
- Updated dependencies [2bf251b]
- Updated dependencies [db365a1]
- Updated dependencies [18c496e]
- Updated dependencies [1e3aecf]
- Updated dependencies [8156d9e]
- Updated dependencies [85aa6ea]
- Updated dependencies [54adeb5]
- Updated dependencies [5428dc7]
- Updated dependencies [db0417d]
- Updated dependencies [3fbf013]
- Updated dependencies [6d8fe04]
- Updated dependencies [76ed8c6]
- Updated dependencies [7c5db78]
- Updated dependencies [0793b08]
- Updated dependencies [5e169b0]
- Updated dependencies [7b8be8e]
- Updated dependencies [5061ac3]
- Updated dependencies [ffe2dd0]
- Updated dependencies [540708d]
- Updated dependencies [16fd3fb]
- Updated dependencies [c856c84]
- Updated dependencies [73cab10]
- Updated dependencies [c803ffd]
- Updated dependencies [9e74328]
- Updated dependencies [d827924]
- Updated dependencies [1ee2a05]
- Updated dependencies [9626891]
- Updated dependencies [17a53ae]
- Updated dependencies [1f33c19]
- Updated dependencies [8ae76e0]
- Updated dependencies [bbc78c4]
- Updated dependencies [a1d9639]
- Updated dependencies [c0667d9]
- Updated dependencies [de4cb0e]
- Updated dependencies [613fe96]
- Updated dependencies [c08769b]
- Updated dependencies [9014757]
- Updated dependencies [edd4a59]
- Updated dependencies [883c48d]
- Updated dependencies [5da7e13]
- Updated dependencies [1ed9f71]
- Updated dependencies [36eb589]
- Updated dependencies [7056f42]
- Updated dependencies [e2f0fc3]
- Updated dependencies [2f41a24]
- Updated dependencies [980da09]
- Updated dependencies [efe8c41]
- Updated dependencies [87f9c73]
- Updated dependencies [9e5531c]
- Updated dependencies [42ec601]
- Updated dependencies [e138fc3]
- Updated dependencies [1cd0743]
- Updated dependencies [df65609]
- Updated dependencies [f0cfec1]
- Updated dependencies [681afa5]
- Updated dependencies [93a12e2]
- Updated dependencies [9e22231]
- Updated dependencies [ac33182]
- Updated dependencies [da1ac88]
- Updated dependencies [d4eb768]
- Updated dependencies [021755c]
- Updated dependencies [141a6bb]
- Updated dependencies [2b81e90]
- Updated dependencies [6b0c160]
- Updated dependencies [28f2bc6]
- Updated dependencies [8661545]
- Updated dependencies [516ac01]
- Updated dependencies [f2a9d3d]
- Updated dependencies [0461e02]
- Updated dependencies [7fed990]
- Updated dependencies [fed0cca]
- Updated dependencies [e6ca9d8]
- Updated dependencies [fcd2b11]
- Updated dependencies [a0e3cbd]
- Updated dependencies [ab74d38]
- Updated dependencies [56d805d]
- Updated dependencies [8a7e1f6]
- Updated dependencies [177c6df]
- Updated dependencies [6d1b4d3]
- Updated dependencies [b9291b8]
- Updated dependencies [2b2f098]
- Updated dependencies [9061b02]
- Updated dependencies [0cbc01e]
- Updated dependencies [c91b49c]
- Updated dependencies [eb479ad]
- Updated dependencies [a5dc17a]
- Updated dependencies [983d8e3]
- Updated dependencies [19128e2]
- Updated dependencies [e8d2db4]
- Updated dependencies [b3cfd42]
- Updated dependencies [ea92d94]
  - ai-functions@2.7.0
  - ai-database@2.7.0
  - digital-objects@1.3.0
  - digital-tools@2.7.0
  - digital-workers@2.7.0
  - @org.ai/types@2.7.0
  - business-as-code@2.7.0

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

### Minor Changes

- 7490bbf: The event stream of an invocation ends when the buyer accepts the result. A stream that started after the acceptance waited for ever.

  A stream that started before gets the `ACCEPTED` event and ends. It gets no events of a later dispute: to follow that, start a new stream after `dispute()`.

- fb37ed5: An `Agentic` step of a service now works with tools. The model was called only once: when it asked for a tool, the step ended and delivered an empty text as its result. Now it goes on until the model answers, for at most 10 model calls. The model also gets the parameters of each tool with their types, which were missing, and a name that Anthropic, OpenAI and Google accept: `communication_email_send` for `communication.email.send`, whose dots they refuse. Errors still have the own name of the tool. A call without a parameter that has `required: true` does not run the tool; the model is told instead.

  - **Breaking:** the step, and with it the invocation, fails when the model still asks for tools after 10 calls, ends without a text, or gives an answer that was cut off. The `failed` event says which. All were delivered as a success before.
  - **Reported costs become higher, because they were too low.** `cost-incurred` for an agentic step now has the tokens of all its model calls, and there are more calls than before. It is also emitted when the step fails after at least one call. After `cancel()` there is no such event, also for the calls that were already made.

- ab656ef: Require an explicit model for `aggregate-single-call` evaluator panels. One
  call cannot follow several persona hints, and the panel used `sonnet` without
  saying so. Set the new panel-level `modelHint`, or `model`. In
  `parallel-multi-call` mode, `modelHint` applies to personas without their own.

  **Breaking:** `EvaluatorPanel.define` now throws for an aggregate panel with
  neither field, including one that only received a model through `run()`. To
  keep the previous behavior, set `modelHint: 'sonnet'`.

- 1e4fd85: `handle.cancel()` now stops the work as well as the invocation. No further step or tool starts, a running model call is aborted, and a human step stops waiting. Before, the cascade went on and paid for its remaining model calls. A `code` handler or tool that is already running still runs to its end, and the provider can charge for an aborted call.

  A `cancel()` right after `invoke()`, before the first step, now has an effect. It was ignored.

  A cancelled invocation no longer causes an unhandled rejection when nobody reads `handle.result`. A loop over `handle.events` that starts after a cancellation or failure now ends. It waited forever.

  The descriptions of `InvokeOpts.idempotencyKey` and `InvokeOpts.priority` now say that nothing reads them. Two invocations with the same key both run.

- aa9502b: `service.invoke(input, { clarificationTimeout })` sets how many milliseconds a human step waits for `handle.clarify()`. It was always 30 seconds, and still is without the option, so set it when a person has to answer. `0` or `Infinity` means no limit.
- ef682e7: The `delivered` event of `service.invoke()` has `notReviewed: true` when the service has `evaluators`, because nothing asks them yet. Before, nothing showed that the panel had not looked at the result. Services without `evaluators` are the same as before.
- 0523b77: Require an independent decision before a service dispute closes.
  `handle.dispute()` now waits in `ESCALATED_TO_HUMAN_REVIEW`. It previously
  closed the dispute in the same call. `decideDispute` records the reviewer,
  evidence and remedy, and `completeDisputeRemedy` records proof of a refund. A
  party to the dispute cannot rule on it.

  Hosts must call `configureDisputeAuthority` before any ruling is accepted, and
  `configureDisputeRepo` to keep pending disputes across restarts.

  Compatibility: a dispute no longer emits a `failed` event. Consumers that
  treated that event as closure should wait for the `CLOSED` or `REFUNDED` state.
  An expired review adds the transition from `ESCALATED_TO_HUMAN_REVIEW` to
  `DISPUTED`.

- 4ddb831: **Cost estimates change:** service cost estimates now use the prices in the `language-models` catalog. They tried to load a file that was never published, so most models were priced as Sonnet. `cost-incurred` events that rest on these estimates change with them. In dollars per million input / output tokens:

  | Model                | Before      | Now         |
  | -------------------- | ----------- | ----------- |
  | `opus`               | 15 / 75     | 5 / 25      |
  | `sonnet`             | 3 / 15      | 3 / 15      |
  | `haiku`              | 0.25 / 1.25 | 1 / 5       |
  | `openai/gpt-4o-mini` | 3 / 15      | 0.15 / 0.60 |
  | `gemini`             | 3 / 15      | 0.30 / 2.50 |
  | `llama`              | 3 / 15      | 0.35 / 1    |

  A name may differ in case, use `provider:model`, leave out the provider, write dashes for dots, or end with a release date: `anthropic:opus`, `claude-opus-4.5` and `claude-opus-4-5-20251101` all get the price of Claude Opus 4.5.

  A model without a known price still gets Sonnet rates and one warning.

- 0cdcf4e: Correct the description of `InvokeOpts.budget`. It promised that an invocation fails with `budget-exceeded` above this amount, but nothing enforces it. Do not rely on it to limit cost.
- ab6242d: Find a service under every audience it serves. A listing for several audiences
  now records them all in `audiences`, and `Service.collection({ audience })`
  matches any of them. `Service.load` restores the full list, not only the first.

  Compatibility: `audience` still holds the primary audience, and listings with
  one audience are stored as before. Listings published earlier for several
  audiences recorded only the first, so publish them again to match the rest.
  `MarketplaceRepoSchema` gains an optional `audiences` column.

- 6865a56: Budgets count the higher price that some models have for long prompts: Claude Haiku 5.5 above 100,000 tokens, GPT-5.4 and later above 272,000, Gemini 3.1 Pro above 200,000, Grok from 200,000, and some Qwen models. A `maxCost` counted up to five times too little for such a request, so it now stops earlier.

  `ModelPricing` has the new optional field `longPrompts`, which `findModelPricing` fills and `customPricing` accepts. The price depends on the prompt of one request, so call `recordUsage()` once per request and not with a sum.

  The cost of an `Agentic` step in `services-as-software` gets the price of each model call by the prompt of that call, not by the sum of its calls.

- c0e5ddf: A service invocation no longer reports what did not happen.

  - **Breaking:** a `Code` step whose `handler` is the name of an action fails the invocation. It passed its input on, which was then delivered as the result.
  - **Breaking:** an invocation of a service with `evaluators` emits no `evaluator-signoff` events for them. It emitted an approval by each persona, though none was asked. **To have the output reviewed, run the panel yourself.**
  - **Breaking:** a human step in `autonomous` mode asks nobody, so it emits no `evaluator-signoff` event any more. Its `cascade-progress` event has `skipped: true`.

- 428ed6b: **Breaking:** `Service.asRPC()` throws, because it is not supported yet. It returned an object with only the name and version of the service. The documentation now says that the handlers of `on()`, `every()` and `queue()` are only stored, and that nothing runs them. Each of the three warns about that once per service.
- e107ac1: **Breaking:** `EvaluatorPanel.define()` throws for `signOffPolicy: 'weighted'`, and the type no longer has it. Personas have no weights, so the panel counted a majority instead. Use `'majority'` for the same result.
- 08f2dfe: Recover a service publication interrupted between its two repository writes.
  The runtime unit now carries the listing it was written for, and
  `Service.recoverPublication(serviceRef)` finishes the listing write from any
  process. Retrying a failed `service.publish()` replaces the same pair instead
  of leaving an orphaned unit.

  Compatibility: existing records load unchanged. A unit orphaned by an earlier
  version has no stored listing, so verify and publish that service again. Each
  new runtime unit is larger by one listing.

- 3c74438: Add nouns, products, tools, providers and verifiers to one `$` instead of the whole process: `$.extend(nouns([...]))`, `products([...])`, `tools([...])`, `providers([...])` and `verifiers([...])`. Each adds a read-only set of the same name to the new `$`. The existing `register*` functions and shared registries work as before.

  `createToolExecutor`, `executeTool` and `listMCPTools` accept a set of tools such as `$.tools`, and `service.verify()` accepts `verifiers`. Given a set, they use nothing else.

  Also new: `defineNoun` builds a noun schema without registering it, `builtinProviders` and the category arrays list the built-in providers, and `digital-products` exports `createRegistry`.

- 98bfc10: Budgets and `findModelPricing` assume a price for a part of a model name, and a warning says of which model. `claude-opus` gets the price of the model that `resolve()` finds, and `gpt-6`, for which it finds none, the highest input plus output price of the models that fit. They counted $1 and $3 per million tokens before. The model is in the new optional field `assumedModel` of `ModelPricing`, and `modelsFor()` of `language-models` lists all that a short name can mean.

  `deepseek-flash`, the name that DeepSeek uses, counts DeepSeek's price at peak hours: $0.30 and $1.20 per million tokens.

  A model is free only by its full ID or with `:free`. `llama-3.3-70b`, which runs a free variant here, counts the price of the paid model, because the name can come from another host. Without a paid model it has no known price.

  A model that costs a fixed amount per request and nothing per token, such as `google/lyria-4`, has no known price now. It counted as free; now it gets the default price and the warning.

- 07f4749: `BudgetTracker` counts the price in the `language-models` catalog, by ID or alias, for all models. It knew 19 models, and every other one cost $1 per million input tokens and $3 per million output tokens. `deepseek/deepseek-chat`, for example, now costs less, and `sonnet` and `anthropic/claude-opus-4.5` cost more, so a `maxCost` can be reached earlier or later than before. Only a model that nobody knows still costs the old default. `customPricing` comes first, as before.

  The new `findModelPricing(model)` returns that price, or `undefined`. The cost estimates of `services-as-software` use it too.

### Patch Changes

- cf1a6e4: Route expenses to the smallest inclusive approval limit that covers them.
  An omitted amount or one above every limit goes to the highest authority.

  Reject malformed JSON, including structured +json bodies, with HTTP 400
  after authorization and before payment.
  Keep the original request available to payment brokers that read the body.

  Require boolean `true` for a successful external verification, including
  cached results. Strings and numbers cannot satisfy the proof requirement.

  Use stored workflow deadlines when processing reads, decisions and alarms.
  An early wakeup re-arms the timer. A decision at or after the deadline
  cannot win while the alarm is delayed.

  Workflow runs now isolate step results. Concurrent calls to the same step
  share one execution and action record. Standalone calls execute independently.
  Scheduled workflows dispatch through the current registration.

  Service verification requires the service predicate on every fixture and
  real panel evidence for evaluator predicates. Publication checks the verified
  behavior and lifecycle before writing, and records passing fixture references.

- d58d6a4: **Security fix:** a refusal can no longer approve a request. `parseApprovalReply`
  approved any reply whose first line contained "approve", "yes", "ok" or "lgtm",
  so "I do not approve", "not ok" and "approved?" all authorized the action.

  A reply now approves or refuses only when it says so clearly. A conditional,
  mixed, questioning, empty or unrecognized reply is no decision:
  `isApprovalResponse` is false and `approved` is absent, so ask the person again.
  One greeting line is skipped.

  The line with the decision approves only when it holds a decision and plain
  courtesies, such as "Approved, thanks". "Approved, the blue one" is no decision.
  The lines after it stay as `notes`. They cancel an approval when they contain a word
  that usually limits or reverses one, but no parser recognizes every condition, so
  show `notes` to a person before acting on the approval.

  Only text above the first sign of a quoted or forwarded message can approve. The
  requester wrote the quoted text, and a mail client that wraps long lines leaves parts
  of it without a quote mark. Text below that sign, and struck-out or hidden HTML, can
  stop an approval but never give one. **A decision written below the quote no longer
  counts**, so ask that person to write it at the top.

  Every line without a quote mark is checked for conditions and kept in `notes`, also one
  that looks like a mail header or a signature, or repeats the request. The one exception
  is a full copy of the request below a quote sign, as Outlook makes. Legal footers are
  kept in `notes` but do not stop an approval. In quoted mail headers, email addresses and
  the names of the sender and recipient do not count as conditions.

  `parseApprovalReply(email, { sent })` and `parseReply(email, { sent })` accept the email
  that was sent, so that its words never approve and its full copy is recognized.
  `HumanRequestProcessor` does this itself. Without `sent`, a condition or question in a
  request that Outlook quotes stops the approval. A body longer than 200,000 characters gives no decision.

  HTML entities in a reply are decoded once: the names of the Latin-1 characters, common
  punctuation, `&hearts;`, `&check;`, `&larr;` and `&rarr;`, and all numbers. `Per&ograve; domani` below "APPROVED" stops the approval, as
  `Però domani` does. A reply that still holds an entity decides nothing, neither an approval nor
  a refusal: a name that is not known here, such as `&omicron;`, one that was encoded twice, as in
  `&amp;ograve;`, or one without its semicolon. Links are not checked for this.

  CSS escapes in an inline style are decoded before the check for hidden text, because
  `d\69splay:none` hides text as `display:none` does. A font name with escapes, as mail clients write
  for Chinese fonts, does not hide text. A style with both a comment and a quote mark, bracket or
  backslash counts as hidden.

  In an HTML reply, a line that starts with ">" outside a quote element is kept in `notes` and
  checked for conditions: `APPROVED<br>&gt; but not yet` no longer approves. In plain text, a line
  that starts with ">" is still read as a quote and left out.

  Request and notification emails now escape the keys and values of `context` and
  `metadata`, which were inserted into the HTML unchanged.

  `HumanRequestProcessor.handleWebhook` applies the same rule and leaves the request
  pending when there is no decision, where it used to record a rejection. It also
  refuses an email reply that is not from the address that was asked, or that names
  another request, and an approval response whose `approved` is not a boolean. The
  From header can be forged, so an email reply also needs `verifiedDomain`, the domain that
  passed DMARC. For a group address or a delegate, name each person in `responders`.

  `EmailTransport.toApprovalResult` throws when the reply contains no decision, where
  it used to return a rejection. An email that names two request IDs now yields none.
  Requests sent by `approve()` and `ask()` carry the ID that they report, on email and Slack.

  `EvaluatorPanel` approved any prose answer that did not start with "reject" or
  "no". It now follows the rule above and otherwise rejects, so a reviewer who answers in
  prose must give the reason on the next line: "approve", then "Clear and complete." Decision
  analytics no longer count "disapproved" or "not approved" as approvals.

  New export: `readApprovalDecision(text)` in `digital-workers`.

- Updated dependencies [ae7d428]
- Updated dependencies [8d48d2b]
- Updated dependencies [e69814a]
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [cf1a6e4]
- Updated dependencies [42870dc]
- Updated dependencies [d58d6a4]
- Updated dependencies [fd9eb49]
- Updated dependencies [2c52a30]
- Updated dependencies [dac9384]
- Updated dependencies [bb6686a]
- Updated dependencies [65d47e5]
- Updated dependencies [10dcdd3]
- Updated dependencies [b70ec33]
- Updated dependencies [7c2fc14]
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [cc04d88]
- Updated dependencies [e5cb12d]
- Updated dependencies [70363e7]
- Updated dependencies [7179ffd]
- Updated dependencies [e3d7b90]
- Updated dependencies [0b6cc3d]
- Updated dependencies [f447d4f]
- Updated dependencies [fabf273]
- Updated dependencies [4651296]
- Updated dependencies [43fe789]
- Updated dependencies [3d6c270]
- Updated dependencies [4939dd5]
- Updated dependencies [7e2f778]
- Updated dependencies [97d8ad8]
- Updated dependencies [a31086f]
- Updated dependencies [e96dd43]
- Updated dependencies [b786a06]
- Updated dependencies [cf6dd82]
- Updated dependencies [38a1ab5]
- Updated dependencies [efcabe5]
- Updated dependencies [cfd423f]
- Updated dependencies [3067949]
- Updated dependencies [8038359]
- Updated dependencies [6324841]
- Updated dependencies [93c6b60]
- Updated dependencies [f1402ec]
- Updated dependencies [50d96b6]
- Updated dependencies [d86cddb]
- Updated dependencies [9d2843c]
- Updated dependencies [56f27f6]
- Updated dependencies [c468648]
- Updated dependencies [2d9b631]
- Updated dependencies [122909e]
- Updated dependencies [b60f4ce]
- Updated dependencies [a55f388]
- Updated dependencies [7eefb5c]
- Updated dependencies [2371dbb]
- Updated dependencies [9f17f52]
- Updated dependencies [4855345]
- Updated dependencies [4b52821]
- Updated dependencies [396463e]
- Updated dependencies [a22376f]
- Updated dependencies [1fc2f11]
- Updated dependencies [09ff18a]
- Updated dependencies [0a595ce]
- Updated dependencies [8dc5bf7]
- Updated dependencies [93efbfd]
- Updated dependencies [d0d8f38]
- Updated dependencies [69a223f]
- Updated dependencies [e160316]
- Updated dependencies [bd7cdcc]
- Updated dependencies [5c544f4]
- Updated dependencies [eef4ee5]
- Updated dependencies [9a457fa]
- Updated dependencies [9ad0290]
- Updated dependencies [5eb3335]
- Updated dependencies [2d75655]
- Updated dependencies [2f57498]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [e73d76a]
- Updated dependencies [32380d5]
- Updated dependencies [62b6d20]
- Updated dependencies [93fdf54]
- Updated dependencies [e8becd7]
- Updated dependencies [62b7fd8]
- Updated dependencies [d9ea0f3]
- Updated dependencies [a1f74bb]
- Updated dependencies [863b625]
- Updated dependencies [bff78ee]
- Updated dependencies [8c0eec4]
- Updated dependencies [79c87bd]
- Updated dependencies [ec1095f]
- Updated dependencies [48226db]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [4e6c0f0]
- Updated dependencies [169adcb]
- Updated dependencies [c770190]
- Updated dependencies [5d7f8f7]
- Updated dependencies [6865a56]
- Updated dependencies [b99fb1d]
- Updated dependencies [aeb7af9]
- Updated dependencies [229613c]
- Updated dependencies [34dfc81]
- Updated dependencies [9c24bfc]
- Updated dependencies [ce597e1]
- Updated dependencies [dd35066]
- Updated dependencies [dd7db83]
- Updated dependencies [2ff0609]
- Updated dependencies [7f1bc4b]
- Updated dependencies [0750552]
- Updated dependencies [57e1923]
- Updated dependencies [5625e7f]
- Updated dependencies [51a7103]
- Updated dependencies [044f464]
- Updated dependencies [5b72c9a]
- Updated dependencies [4b60871]
- Updated dependencies [4002b59]
- Updated dependencies [c624cae]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [defcde5]
- Updated dependencies [2e63b44]
- Updated dependencies [09f2686]
- Updated dependencies [a22e2fc]
- Updated dependencies [d4fb951]
- Updated dependencies [42f1346]
- Updated dependencies [327938c]
- Updated dependencies [0668de3]
- Updated dependencies [f1eef26]
- Updated dependencies [a327795]
- Updated dependencies [7faccfa]
- Updated dependencies [f5a9460]
- Updated dependencies [a722f48]
- Updated dependencies [4c44614]
- Updated dependencies [c9b3c31]
- Updated dependencies [c8f9fc1]
- Updated dependencies [ef6d27f]
- Updated dependencies [2e1bd2b]
- Updated dependencies [a1febeb]
- Updated dependencies [59fcb3b]
- Updated dependencies [8a9fd9c]
- Updated dependencies [34fd181]
- Updated dependencies [629ee70]
- Updated dependencies [5107379]
- Updated dependencies [e9da03f]
- Updated dependencies [300b616]
- Updated dependencies [ea4d46d]
- Updated dependencies [586409b]
- Updated dependencies [aec31c2]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [ccb9d2f]
- Updated dependencies [a752638]
- Updated dependencies [65e9d93]
- Updated dependencies [98bfc10]
- Updated dependencies [7cd5b8d]
- Updated dependencies [8631222]
- Updated dependencies [7725d8b]
- Updated dependencies [5aacf5d]
- Updated dependencies [b2f5dc3]
- Updated dependencies [71608e3]
- Updated dependencies [4b19a21]
- Updated dependencies [6484890]
- Updated dependencies [044ec6a]
- Updated dependencies [9da2177]
- Updated dependencies [bbe3539]
- Updated dependencies [45cd3a0]
- Updated dependencies [5aae2fe]
- Updated dependencies [07f4749]
- Updated dependencies [0361450]
- Updated dependencies [48ac640]
- Updated dependencies [b05b7a2]
- Updated dependencies [92fd785]
- Updated dependencies [83ab7a0]
- Updated dependencies [73342ed]
- Updated dependencies [6b84503]
- Updated dependencies [ba3156f]
- Updated dependencies [60c88dc]
- Updated dependencies [9b36d2c]
- Updated dependencies [c965add]
- Updated dependencies [1db5b80]
- Updated dependencies [ba4d60e]
- Updated dependencies [343849d]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
- Updated dependencies [e90137e]
- Updated dependencies [9fc474b]
- Updated dependencies [b8b2303]
- Updated dependencies [1db6c37]
- Updated dependencies [c3a0cfd]
  - digital-objects@1.2.0
  - digital-tools@2.6.0
  - digital-workers@2.6.0
  - ai-functions@2.6.0
  - business-as-code@2.6.0
  - @org.ai/types@2.6.0
  - ai-database@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - ai-database@2.5.0
  - business-as-code@2.5.0
  - digital-tools@2.5.0
  - digital-workers@2.5.0
  - language-models@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
- Updated dependencies [d30c2e8]
  - ai-functions@2.4.0
  - business-as-code@2.4.0
  - ai-database@2.4.0
  - digital-tools@2.4.0
  - digital-workers@2.4.0
  - language-models@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
- Updated dependencies [b7c7c57]
- Updated dependencies [2787830]
  - ai-functions@2.3.0
  - ai-database@2.3.0
  - language-models@2.3.0
  - digital-tools@2.3.0
  - digital-workers@2.3.0

## 2.1.3

### Patch Changes

- Updated dependencies
  - ai-functions@2.1.3
  - ai-database@2.1.3
  - digital-workers@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - ai-database@2.1.1
  - digital-workers@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-database@2.0.3
  - ai-functions@2.0.3
  - digital-workers@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - ai-database@2.0.2
  - digital-workers@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-database@2.0.1
  - ai-functions@2.0.1
  - digital-workers@2.0.1
