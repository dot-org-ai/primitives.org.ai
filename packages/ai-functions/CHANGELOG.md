# ai-functions

## 2.6.0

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
