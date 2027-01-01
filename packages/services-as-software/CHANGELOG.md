# services-as-software

## 2.6.0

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
