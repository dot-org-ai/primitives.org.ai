# digital-workers

## 2.7.0

### Minor Changes

- fc36887: **Security:** a second check of the address of a request with a key. Since 2.6.0, the name of a model cannot change this address. The notes of 2.6.0 say which names are refused, and which keys to replace if others could choose the model.

  - `ai-providers` and the batches of Google and Bedrock now also send no key to an address outside of the base URL or gateway URL, whatever the reason. `video()` of `digital-workers` sends nothing outside of its gateway.
  - **Breaking:** batches with the provider `cloudflare` refuse the same names as those of Google and Bedrock.
  - **Breaking:** `resolveWithProvider()` of `language-models` throws for such a name on Workers AI, such as one that starts with `@cf/`. For other names it does not check this.
  - The new `language-models/addresses` has the checks: `checkModelName()` and `checkAddress()`. Use them if you put a name in an address yourself.

- 000c16f: **Breaking:** `fanOut()`, `pipeline()`, `race()` and `consensus()` of the workers service throw for a task that nobody can complete. They returned a task with the status `running`. When they throw, no worker gets a message.

  - A terminated worker gets no task. `pipeline()`, `race()` and `consensus()` gave it one.
  - `consensus()` throws if fewer workers can be reached than must agree: the `quorum`, or all of them without one.
  - `pipeline()` throws if any of its workers is missing or terminated, not only the first.
  - All four throw for a payload that cannot be written as JSON, such as one with a circular reference or a `bigint`. Only `fanOut()` did.

  The error names at most five of the workers that were not reached, and the number of the others.

- 5a6cfb0: `do()` with `maxRetries` does not try again when the error has `retryable: false`, such as the `BlockedAnswerError` of `ai-functions`. A new try cost again and most likely failed again.
- 1d5c219: The email transport answers in a thread. A `threadId` that is the Message-ID of an email, such as `<abc@mail.example.com>`, is sent in the headers `In-Reply-To` and `References`. `sendNotification()` and `sendApprovalRequest()` take it as `inReplyTo`, and give the same result for any other text.

  **Breaking:** with any other `threadId`, the email is not sent, and the result has the reason in `error`. The transport ignored it. The ID that `ask()` and `approve()` give is no thread, and starts a new one, as before.

- 227c7ae: The console loggers of `ai-database`, `ai-workflows` and `digital-workers` print only the name, message, stack, code, status, cause and inner errors of an error, as the one of `ai-functions` does. They printed every field, and an HTTP client puts the headers of the request there. The same applies to the errors that `ai-database` prints without a logger. A logger that you pass still gets the whole error.

  A thrown value that is not an `Error` is logged as an `Error` with that value as its `cause`.

- e78c1c4: The default console loggers also print an error inside the data of a log, such as `{ error }`, without its other fields. An HTTP client puts the headers of the request there, and such an error was printed whole. Data that has such an error, or is more than 10 levels deep or 10,000 values large, is cut: at most 99 items of a list with more than 100, 1,000 fields of each object, 10 levels and 10,000 values are printed. The upper levels come first, so an error beside a long list is always there. A logger that you pass still gets everything.

  These loggers no longer throw for a value that cannot be read, such as a proxy that throws.

- 51fdf3f: **Security, Breaking:** `AI_GATEWAY_TOKEN` goes only to the gateway of `AI_GATEWAY_URL`, or to another gateway of the same account at Cloudflare.

  - A batch of Google or Bedrock fails, and sends nothing, if `configureGoogleGenAI()` or `configureAWSBedrock()` has another `gatewayUrl` and no `gatewayToken`. That gateway got the token. Set its own `gatewayToken`. If `AI_GATEWAY_URL` is not the complete address of a gateway, the error says so.
  - `image()` with the `gatewayUrl` of another account at `gateway.ai.cloudflare.com` no longer sends the token. Only the host was compared.
  - If you used such a gateway and do not trust its owner, replace the token.

- b32e79f: These options now work. They were accepted and had no effect:

  - `timeout` of `fanIn()`.
  - `maxTokens` and `temperature` of `generate()`, and `language` for the type `code`, unless the target has a `generate` of its own.
  - `primaryColor` of the email templates, in the default styles. A color with `<`, `>`, `{`, `}`, `;` or `\` throws, because it could add HTML to the email, and so does one with `url(` or an image function, which could load an image from outside.
  - `threadId` of a message with the Slack transport, for the `ts` of the message to answer to. `sendApprovalRequest()` has `threadTs` too.
  - `attachments` of an email with the Resend provider.

  **Breaking:** the Slack transport sends nothing and gives a failed result for a `threadId` that is not the `ts` of a Slack message. It ignored it and sent the message. The ID of the request, which `ask()` and `approve()` use, is still fine. A `ts` belongs to one channel, so with several recipients it gives a failed result too.

  **Breaking:** `footerText` of the email templates is text: HTML in it is shown and not interpreted. `styles` still goes into the email as it is, so it must come from someone you trust.

  **Breaking:** `EmailTransport` throws if `provider` is `sendgrid`, `ses`, `smtp` or `custom` and there is no `customProvider`. It sent the email with Resend. The types no longer have options which did nothing: `correlationId` of `requestFromAgent()`, which finds the response by the ID of the request, `timeout` of `spawn()`, `logoUrl` of the email templates, and `appId` and `defaultChannel` of the Slack transport.

- efe6816: **Security, Breaking:** `image()` sends `OPENAI_API_KEY` only to OpenAI. It went with every image request, so your gateway also got it on the paths for Stability, Flux, Midjourney and upscaling, and could pass it on.

  What you must do:

  - **Replace the OpenAI key** if it was set while you made images with other models or used `image.upscale()`, and you do not trust each host behind your gateway.
  - **Let the gateway supply the key** of each other provider. These requests now have only `AI_GATEWAY_TOKEN`, so they fail if your gateway relied on the OpenAI key.
  - **Write `openai/gpt-image-1`**, not `gpt-image-1`. Only `dall-e…` and `openai/…` models take the OpenAI path of a gateway. If the gateway is `api.openai.com` itself, each model still gets the key.
  - **`AI_GATEWAY_TOKEN` goes only to the host of `AI_GATEWAY_URL`** if that is set. A `gatewayUrl` option on another host no longer gets it.
  - **Set the final address of your gateway.** `image()` follows no redirect of it, because the other host would get the token.

  `notify()` prints a notification that it could not send for lack of a transport. The line no longer has the `secret` of a webhook contact or the `botToken` of a Slack contact, only the address, and of a web address only the host. If you keep such logs, replace those secrets.

- 2725163: `image()`, `image.variations()` and `image.edit()` work with OpenAI itself as the gateway, also at the host of a region such as `https://eu.api.openai.com/v1`.

  - Such a host gets `OPENAI_API_KEY` for each model, and not `AI_GATEWAY_TOKEN`. The path has no `/openai`, and the prefix `openai/` is not part of the name of the model that is sent.
  - **Breaking:** a `gatewayUrl`, `AI_GATEWAY_URL` or `IMAGE_GATEWAY_URL` that does not start with `https://` or `http://` gives an error that names the setting. It said only `Invalid URL`. One with a user name or password gives such an error too, which does not show them. The error of `fetch()` did.

  `notify()` prints only the host of a web address when it cannot send for lack of a transport. The address of a webhook can be a secret itself. It shows nothing of an address without `https://`. The errors of transports, also in `ask()` and `approve()`, do not have the address of a webhook, its path or its query either. A single value or part of the path is hidden from 16 characters, so that an error keeps words such as `production`. If you keep such logs, replace those webhooks.

- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

- edd4a59: **Breaking:** the workers service counts a worker that is named more than once as one worker.

  - `consensus()` refuses a `quorum` above the number of different workers. `consensus([b, b], …, { quorum: 2 })` started a task that one worker could decide alone.
  - `fanOut()`, `race()` and `consensus()` send such a worker the task once, and `workers` of the task lists it once.
  - `pipeline()` is as before: it may visit a worker twice.

  Errors of the service show only the first 60 characters of a longer worker id.

- 36eb589: `createResendProvider()` sends a `User-Agent`. Resend answers 403 without one, and `fetch` in Cloudflare Workers sends none, so no email went out from there.
- f0cfec1: `lookupUserByEmail()` of the Slack transport finds the user. It sent the address as JSON, which Slack ignores for this method, so it always returned `null`.
- 93a12e2: The Slack transport sends a message to every recipient in `to`, as the email transport does. It sent to the first only and reported a success. Each recipient gets a message of its own. An approval or a question has the same `requestId` for all of them. For several recipients the result is a success only if every message was sent, `metadata.deliveries` has the result for each, and there is no `messageId` for all together.
- 9e22231: The Slack transport waits as long as Slack says in `Retry-After` when it gets too many requests, and then sends again. The message to one recipient waits 30 seconds at most in all, so several recipients can take longer. If Slack asks for more, the delivery fails and the error says how long. It also fails if the message would go out after the `timeout` of the request, or after the deadline of `approve.withDeadline()`, so nobody is asked then. A wait below one second is one second. Before, it failed at once.

  A channel that is in `to` with and without the `#` gets the message once.

- da1ac88: The Workers of `digital-workers` and `autonomous-agents` are much smaller, because they no longer reach the code sandbox of `ai-functions`, which has a large WebAssembly file. The compressed upload of `wrangler deploy --minify` with `nodejs_compat`:

  - `digital-workers/worker`: 24 KB instead of 5,417 KB
  - `autonomous-agents/worker`, only the service and the Durable Object: 9 KB instead of 5,416 KB
  - `autonomous-agents/worker` with everything, also as the `main` of a Worker: 408 KB instead of 5,419 KB. `agentAsWorker()` needs the model providers.
  - `agentAsWorker()` with `Agent` from `autonomous-agents`: 439 KB instead of 5,462 KB

  All of them now also build without `nodejs_compat`. Calls to a model through the model providers, such as those of `agentAsWorker()`, still need that flag.

  New: `ai-functions/schema` with `schema()` and `SimpleSchema`, for code that needs only those.

  **Breaking:** a test that mocks `ai-functions` to replace the model of `digital-workers` or `autonomous-agents` must mock `ai-functions/generate` now. Change this before you run such a test: the old mock has no effect any more, so if the key of a provider is set, the test calls a real model, which costs money.

- 8661545: **Breaking:** `fanOut()`, `pipeline()`, `race()` and `consensus()` of the workers service throw if the task reaches no worker, for example because none of them exists. They returned a task with the status `running`. If `fanOut()`, `race()` or `consensus()` reaches only some of the workers, the `errors` of the task name the others.
- e8d2db4: The services on Workers AI write a warning when `WORKERS_AI_CONTEXT_WINDOW` is not a number of tokens.

  - A long prompt gets a longer answer, because the services count about 3 bytes of ordinary text for each token instead of 2. Long runs without a space, such as hex and base64, still count 2.
  - The error of a failed request says whether the model is the default or was chosen with `WORKERS_AI_MODEL`.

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
- Updated dependencies [f839a62]
- Updated dependencies [fc36887]
- Updated dependencies [b4d8f2b]
- Updated dependencies [8833024]
- Updated dependencies [5c25cb8]
- Updated dependencies [dcc6135]
- Updated dependencies [abcf6e9]
- Updated dependencies [b8b8a00]
- Updated dependencies [6f42f42]
- Updated dependencies [16bb338]
- Updated dependencies [227c7ae]
- Updated dependencies [e78c1c4]
- Updated dependencies [570eaf2]
- Updated dependencies [fd965fb]
- Updated dependencies [073d428]
- Updated dependencies [51fdf3f]
- Updated dependencies [3ff3c7d]
- Updated dependencies [f2f0ba4]
- Updated dependencies [b32e79f]
- Updated dependencies [68097d1]
- Updated dependencies [bdc75a4]
- Updated dependencies [f4ce9bc]
- Updated dependencies [073d428]
- Updated dependencies [0e02932]
- Updated dependencies [7c7d718]
- Updated dependencies [2bf251b]
- Updated dependencies [db365a1]
- Updated dependencies [18c496e]
- Updated dependencies [1e3aecf]
- Updated dependencies [85aa6ea]
- Updated dependencies [54adeb5]
- Updated dependencies [0793b08]
- Updated dependencies [7b80f86]
- Updated dependencies [5e169b0]
- Updated dependencies [7b8be8e]
- Updated dependencies [ffe2dd0]
- Updated dependencies [540708d]
- Updated dependencies [16fd3fb]
- Updated dependencies [c803ffd]
- Updated dependencies [9e74328]
- Updated dependencies [d827924]
- Updated dependencies [1ee2a05]
- Updated dependencies [9626891]
- Updated dependencies [17a53ae]
- Updated dependencies [1f33c19]
- Updated dependencies [a1d9639]
- Updated dependencies [c0667d9]
- Updated dependencies [de4cb0e]
- Updated dependencies [613fe96]
- Updated dependencies [c08769b]
- Updated dependencies [883c48d]
- Updated dependencies [5da7e13]
- Updated dependencies [7056f42]
- Updated dependencies [f3d54c1]
- Updated dependencies [2f41a24]
- Updated dependencies [efe8c41]
- Updated dependencies [87f9c73]
- Updated dependencies [42ec601]
- Updated dependencies [df65609]
- Updated dependencies [ac33182]
- Updated dependencies [da1ac88]
- Updated dependencies [d4eb768]
- Updated dependencies [021755c]
- Updated dependencies [141a6bb]
- Updated dependencies [6bc734c]
- Updated dependencies [516ac01]
- Updated dependencies [f2a9d3d]
- Updated dependencies [e6ca9d8]
- Updated dependencies [fcd2b11]
- Updated dependencies [a0e3cbd]
- Updated dependencies [eaa5212]
- Updated dependencies [ab74d38]
- Updated dependencies [56d805d]
- Updated dependencies [20d5378]
- Updated dependencies [eb479ad]
- Updated dependencies [a5dc17a]
- Updated dependencies [983d8e3]
- Updated dependencies [19128e2]
- Updated dependencies [e8d2db4]
  - ai-functions@2.7.0
  - language-models@2.7.0
  - digital-objects@1.3.0
  - @org.ai/types@2.7.0
  - ai-workflows@2.7.0

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

### Minor Changes

- **Security, Breaking:** the name of a model can no longer change the address of a request. `video()` fails, and sends
  nothing, for a name with `.` or `..` as a part, a control character, or one of `\`, `?`, `#` and `%`. Its request has
  no key, so there is none to replace. Update if others can choose the model in your app.

- **Security:** `parseApprovalReply()` reads an email with a text and an HTML version in time that grows with its
  length. In builds of 2.6.0 before this change, one specially made email of 400 KB could take a minute of
  processor time. Version 2.4.0 is not affected.

- e69814a: **Breaking:** agents no longer report thoughts, actions and verdicts that never happened.

  - `approve` of an agent with an `approvePolicy` now **throws** when the model fails or gives no verdict. It returned a refusal in the name of the agent, and a `Worker.rejected` event could follow. If you set `defaultApproved`, you still get that answer, now with `byDefault: true` and without `approvedBy`. `ApprovalResult` and `WorkerApproveOutput` of `digital-workers` have the new field, and `approve.all` counts such answers in its notes. If another approver still has an open request, `approve.any` returns `pending` although there is a default approval, and does not apply the default later.
  - `AgentServiceCore.execute()` returns the status `failure` with an `error` when there is no model or it gives no answer, or a blank one. It returned `success` with "Thought process completed". A tool always fails, because an agent of this service stores no code for it: before, the model made up what the tool returned. The action `longRunningTask`, which only waited 100 ms, is gone.
  - `coordinate()` returns the status `failed`, with the reasons in the new field `errors`, when an agent or the consensus has no result. If an agent does not exist, `sequential` and `parallel` also return `failed` and run the others, while the other types throw. Every type throws without agents, and so does an unknown type: both returned `completed`. **`sequential` and `parallel` now also run without a `goal`, which costs model calls.** They did nothing then and returned `completed`. With `collaborative`, `consensus` is now what the model finds that the agents agree on, not a fixed sentence.
  - `notify()`, `agent.notify()`, `team.broadcast()` and `team.sendTo()` return `{ sent: false, notes }`, because they only write to the console. They returned nothing.

- 42870dc: Document that `approve.withDeadline()` throws a `TimeoutError` when the approval is recorded before the deadline but comes back after it, so that the store can say approved while the caller gets an error.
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

- fd9eb49: `approve.any()` returns `approvals`, with what each approver answered so far. Several people can have a request, each with its own `requestId`, and all but one were lost.

  `approve.all()` no longer throws when one approver cannot be asked, for example without a contact, while others already have the request. That approver has `pending: { sent: false, reason }` in `approvals`, and `notes` name them. It still throws when every request fails.

  **Breaking:** `approve.all()` throws without any approver. It returned `approved: true`.

- 2c52a30: **Security fix:** an approval after the deadline of `approve.withDeadline()` no longer counts.

  A deadline in the past was passed on as a timeout of 0, which a person from `personAsWorker()` takes as no limit, so any later approval counted. Now:

  - When the deadline has passed, `approve.withDeadline()` asks nobody and throws an error with the name `TimeoutError`. Before, it sent the request, so **catch this error**.
  - That includes a deadline that passes while a role is resolved. The worker gets the time that is left just before it is asked.
  - An approval at or after the deadline throws the same error, also from a worker that ignores its timeout. If the worker or the channel itself fails, and that is noticed only after the deadline, the `TimeoutError` has that error as its `cause`. An error before the deadline stays as it is.
  - `approve.withDeadline()` ends at the deadline, also when the worker, the role or the channel never answers. What comes later is ignored.
  - An invalid date throws a `RangeError` that says so.

  A request whose timeout passes while the store saves it is no longer sent, by `personAsWorker()` and by `submitRequest()`.

- bb6686a: **Breaking:** `approve.any()` returns `pending` when one person refused and another has the request and can still approve. It returned the refusal. If the others could not be reached, the refusal stands, and `notes` name them with the reason. An answer by default (`byDefault`) counts only when nobody gave a real one and nobody can still answer.

  `approve.all()` returns the `pending` of a request that was sent, if there is one, and its `notes` name who could not be reached. It counted them as pending.

- 10dcdd3: **Breaking:** `askAI()` of the worker service (`digital-workers/worker`) throws when the answer of the AI does not fit the `schema`. It returned any JSON. The schema may be in the short form, such as `{ colors: ['Color name'] }`, or a JSON Schema, of which it checks `type`, `properties`, `required`, `items`, `enum` and `const`. Other keywords of JSON Schema refuse nothing. When a schema can be read in both forms, such as `{ type: 'string', title: 'The title' }`, the answer may fit either. `{ title: 'Color', description: 'A color' }` is the short form with two fields, because nothing in it is a sign of JSON Schema, such as a `type`. An answer in more than 500 levels is refused.
- b70ec33: `ask.choose()` and `ask.yesNo()` offer the answers as buttons on Slack. Before, they sent text only, so there was nothing to click. The buttons carry the request ID that `answer` reports.

  As with `approve()`, the functions do not wait for the click. Read it in the route that receives Slack interactions, with `SlackTransport.handleWebhook()`: `value` is `{ choice, requestId }`, and `userId` is the person who clicked, whom you must compare with the person you asked. `HumanRequestProcessor.handleSlackWebhook()` answers only requests that the processor sent.

  With more than 5 choices, or an empty one or one of more than 75 characters, the message holds the list only, because Slack would refuse the buttons. `ask()` itself knows no answers and sends no buttons.

- 7c2fc14: A request processor whose `logger` is async no longer causes an unhandled rejection when that logger fails. In Node, that ends the process by default.
- 7179ffd: **Breaking:** `browse()` and its helpers, such as `browse.extract()` and `browse.screenshot()`, now throw. They gave a language model no browser, so the page, the data and the clicks in the result were invented, and reported as a success. Use a browser library, or `do(worker, task)` with a worker that has a browser. The types stay.
- 4939dd5: `decide()` works when an agent from `agentAsWorker()` chooses between options that are not all text. The model now sees each option as JSON with a number, gives the number, and you get the option itself. Before, it saw "[object Object]". The same holds for a text that has a line break or `|`, or starts or ends with a space or a bar, and for a single option that ends like a type, such as `(number)`. Other options that are all text have the same prompt as before.

  When the AI decides without a worker, also in the worker service (`digital-workers/worker`), it sees text options as JSON too, so that a line break in one cannot imitate another option.

  `decide.withApproval()` accepts a worker, team or role as the approver, and a third argument with `via`, `transports` and the other options of `approve()`. With only an ID, it still throws, because an ID has no contacts. It no longer insists on Slack.

- e96dd43: **Breaking:** `image()` and `video()` no longer fall back to `https://image.workers.do` and `https://video.workers.do`. If you relied on those defaults, configure the gateway:

  - Images: pass `gatewayUrl`, or set `AI_GATEWAY_URL` or `IMAGE_GATEWAY_URL`. To keep the previous host, set `IMAGE_GATEWAY_URL=https://image.workers.do`.
  - Videos: pass `gatewayUrl`, or set `VIDEO_GATEWAY_URL` or `VIDEO_WORKER_URL`. To keep the previous host, set `VIDEO_GATEWAY_URL=https://video.workers.do`.

  Without configuration, image calls reject and video calls return a `failed` result. Both name the settings to use and send no request. Callers that already set `AI_GATEWAY_URL` or `IMAGE_GATEWAY_URL` for images, or `VIDEO_WORKER_URL` for videos, are unaffected.

- cf6dd82: **Breaking:** `decide()` throws when a worker answers with a copy that fits several options with other data. It returned the first. A copy loses some data, so `{ s: new Set([1]) }` and `{ s: new Set([2]) }`, `null` and `NaN`, or a `Date` and its text look the same. The option itself, if it is an object, is always accepted. Also, `null`, a number or a boolean no longer selects the option with that text, such as `'null'`.
- 5c544f4: **Breaking:** `decide()` and `$.decide` throw when the AI or a worker chooses something that is not one of the options, and no `Worker.decided` event follows. They returned whatever came back. The AI now gives the number of an option, so `choice` is the value that you passed, also for an object. Before, an object came back as text. A worker may answer with a copy of an option or its JSON text. `alternatives` leaves out what was not offered.

  `decide()` of the worker service (`digital-workers/worker`) has the same rule: it accepts only a whole number inside the list, and numbers the options in the prompt as it asks for them, from 0.

- 2f57498: `ask()`, `approve()` and `notify()` pass `via` to a worker's own dispatcher, as a new optional field of `WorkerAskInput`, `WorkerApproveInput` and `WorkerNotifyInput`. They used to drop it. The dispatcher still chooses the channel, and `personAsWorker()` of human-in-the-loop always uses its own channel adapter, so there `via` still has no effect.
- 32380d5: **Breaking: errors about size have new texts.** Code that looks for `SQLITE_TOOBIG` in them has to look
  for the texts below.

  **An error now names what has become too large to store.** A Durable Object stores at most 8 MB in one
  entry, or 128 KiB if its class has no SQLite storage. Beyond that a change failed with `string or
blob too big: SQLITE_TOOBIG`, without a hint of what was too large. As before, nothing is stored, and
  the object goes on with its other work.

  - Tasks, reviews, agents, workflows, their history and delayed events, and state machines say
    `The stored entry "task:abc" would be too large, so nothing was changed`. A task queue, which is one
    entry, says `"queue"`.
  - A `DurableOwner` throws `version_too_large`. Deleting a record stores all its links in one version,
    so a record with very many links cannot be deleted at once. Remove some of the links first.

  `digital-objects/scope` exports `putEntries()`, which writes entries within a transaction and throws
  this error, and `isTooLarge()` and `tooLarge()` for storage of your own.

- e8becd7: One request that the store cannot expire no longer keeps other overdue requests open. The timeout checker of `HumanRequestProcessor` stopped at the first error, so if the store failed for the same request each time, the requests after it never expired and `onTimeout` did not run for them. Now it goes on with the others and tries the failed one again at the next interval. A write that hangs no longer holds up the others either.

  New option `logger` of `HumanRequestProcessor`, with the `Logger` that `createSlackTransport()` takes. It hears of each failure with the `requestId`, and of a failed `listExpired()`. Without it these failures stay silent, as before.

- 62b7fd8: `digital-workers` now also exports the types `AgentType`, `HumanType`, `RoleType`, `TeamType` and `TaskType`, and `business-as-code` exports `EmployeeType`, `CustomerEntityType` and `GoalEntityType`. They come from `@org.ai/types`, whose README now lists their factories, guards and schemas.
- 79c87bd: **Breaking:** `ask()`, `approve()` and `doTask()` stop waiting after `timeout`, also when a transport or a worker with a `do` dispatcher hangs. They waited for ever.

  - `timeout` applies to each channel in `via`. When one hangs, the next is tried, so a list can take that many times as long. The message may still arrive on the channel that hung, with the same `requestId`. A host with its own store must therefore accept only the first answer.
  - `ask()` and `approve()` throw when no channel took the message in time. `doTask()` returns `success: false`, but the worker may still do the task.

- ec1095f: A store call that never returns no longer blocks every later response to that request. This concerns a `HumanRequestStore` without `updatePending()`.

  `HumanRequestProcessor` now waits at most 30 seconds for such a store to record a decision, or `storeTimeoutMs`, and then `handleWebhook()` and `cancelRequest()` return `success: false`:

  - When the write had not started, nothing is recorded and the person can answer again.
  - When it had, it may still arrive, and the error says so. Until the store answers, the processor refuses every other decision for that request at once, so that two cannot count, and says that an earlier change is still open. If the decision is then recorded, `onComplete` and the notice follow. If the store never answers, restart the process and check the status of the request.

  After a decision is recorded, the processor reads the request again for `onComplete`. That read now has the same limit, also for stores with `updatePending()`. If it fails, hangs or finds nothing, `handleWebhook()` still returns `success: true`, and `onComplete` gets the request as it was read before, with the decision added. Before, `handleWebhook()` threw or never returned, and `onComplete` did not run.

  The timeout checker goes on with the other requests, and does not try the same request again while a change to it is open. **If your store can take longer than 30 seconds, set `storeTimeoutMs`.**

- 02b9c1c: Use `<package>/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `<package>/transports/rpc`. Existing `<package>/client` imports retain their default client and URL-first factory.
- f9a5c0c: Make the packages that depended on `org.ai` installable with npm again. `org.ai@0.0.1` on npm has `workspace:` ranges and no built files, so `npm install` failed for `ai-primitives`, `autonomous-agents`, `autonomous-startups`, `business-as-code`, `digital-tasks`, `digital-tools`, `digital-workers`, `human-in-the-loop` and `services-as-software`. No published package depends on `org.ai` now, and `human-in-the-loop` no longer lists it as a peer.

  `@org.ai/types` now has the types and functions that these packages used from `org.ai`: `Role`, `Team`, `Goal`, `KPI`, `OKR` and their related types, `createRole`, `createTeam`, `isRole`, `isTeam`, `isGoal`, `isKPI`, `isOKR`, `calculateProgress`, `calculateProgressPercent`, `isOnTrack` and `calculateGap`. If you import them from `org.ai`, import them from `@org.ai/types` instead. The exports of the other packages do not change.

- 4e6c0f0: A request that takes longer than `timeout` may still arrive, so its `requestId` is no longer lost. `approve.any()` left such a request out, and `approve.all()` said only `sent: false`. In both, `approvals` now has it with `pending: { sent: false, reason, requestId }`.

  When every request fails, the error of `ask()` and `approve()` has the `requestId` of a request that may still arrive. The error of `approve.any()` and `approve.all()` is then one of those, and has all of them in `approvals`.

- 169adcb: **Security fix:** a response at or after the deadline no longer decides a request.

  - `digital-workers`: `HumanRequestProcessor` checked deadlines only in a background task, and only with an `onTimeout` callback. Every response is now checked. A late one expires the request, calls `onTimeout` and returns `success: false`.
  - `human-in-the-loop`: `completeRequest()` and `rejectRequest()`, and both in-memory stores, throw when the timeout has passed or the request is already completed, rejected, cancelled or timed out. Every escalation starts the timeout again, recorded in the new `escalatedAt`. **Requests that were escalated before this release have no `escalatedAt`**, so their timeout runs from their creation and has usually passed. Escalate them again to reopen them.
  - `human-in-the-loop`: `personAsWorker()` throws when the answer comes at or after the `timeout` of the call. A `timeout` of 0 means no limit. Lifecycle items have a new optional `expiresAt`, after which they cannot be resolved. `slaDeadline` stays a target that does not refuse responses.

- 5d7f8f7: The check for expired requests now waits at most `storeTimeoutMs` (30 seconds by default) for `listExpired()` of your store, logs when it takes longer, and tries again at the next interval. A store that hung there stopped the expiry of requests without any sign. **Raise `storeTimeoutMs` if your `listExpired()` can take longer**, because a late answer is ignored.
- b99fb1d: A time limit of `Infinity` now means no limit, and a very long one works. Before, a limit of 2^31 milliseconds (almost 25 days) or more ran out after about 1 ms, because `setTimeout()` cannot hold it.

  - **`Infinity`**: no limit. A request gets no expiry date, and a background check does not run.
  - **Longer than 2^31 - 1 ms**: a timer is cut to that, almost 25 days. A deadline that is stored as a date, such as `expiresAt`, is kept in full.
  - **`NaN` and negative numbers**: refused with a `RangeError` that names the option. `submitRequest()` and `AgentMessageBus.send()` return the error instead, as they do for other bad input. Before, some of these were ignored and others ran out at once, so **check code that passes a negative timeout to mean none**, and use `0` or `Infinity`.

  **`0` means no limit in every timeout option.** That was already so for most. It is new for `storeTimeoutMs`, `heartbeatTimeout` and `requestFromAgent()`, where 0 ran out at once. `submitRequest()` now refuses a `timeout` of 0: it sent a request that nobody could answer, and a host that computes the time left until a deadline gets 0 when it has passed. The README of digital-workers has a table.

  In digital-workers this concerns `storeTimeoutMs`, `checkIntervalMs`, `heartbeatTimeout`, the `timeout` of `submitRequest()`, `approve()`, `ask()`, `do()`, `requestFromAgent()` and handoffs, and the `ttl` of a message. `do()` also no longer leaves a timer running after it finishes.

  In human-in-the-loop it concerns `timeout`, `defaultTimeout`, `slaMs`, the delays of `withRetry()` and of webhook retries, `batchWindowMs`, `checkExpirationInterval`, `resetTimeoutMs`, and the deadlines of `SLATracker`. A `checkExpirationInterval` of 0 or less still turns the checks off.

- dd35066: **Breaking for types:** `confidence` of a decision is optional. When a worker decides, `decide()` returned a confidence of 1 that nobody had given. It is now absent, unless the dispatcher gives one: `WorkerDecideOutput` has the new optional fields `confidence` and `reasoning`.
- 7f1bc4b: `notify()` now does what its options `fallback` and `timeout` say. It used to ignore both.

  - `fallback: true`: if no chosen channel works, it tries the worker's other channels that have a transport, one by one, until one does. `via` and `delivery` in the result list every channel it tried.
  - `timeout`: the milliseconds that each channel may take. After that the channel counts as failed, but the message may still arrive, so with `fallback` a person may get it twice. If a worker's own dispatcher takes longer, `notify()` rejects. 0 and `Infinity` mean no limit, and `NaN` or a negative number is refused.

  **If you already pass these options, they now take effect.** `context` still has no effect on notifications and is marked as deprecated. Use `metadata`.

- 0750552: **Breaking:** `notify()` no longer reports a message as sent on a channel that has no registered transport. It only wrote the message to the console and returned `sent: true`. **If you call `notify()` without transports, you now get `sent: false`**, and `delivery` has the status `failed` with the reason for each channel. The message is still logged. Register a transport, for example with `createSlackTransport(…).register()`, or pass `transports`. In a test, register a handler that returns `{ success: true, transport }`.

  With `fallback: true`, such a channel no longer ends the search: `notify()` goes on to the channels that do have a transport. Before, `via: 'slack'` without a Slack transport counted as sent, and a working email transport was never used.

- 5b72c9a: `HumanRequestProcessor` records one decision when several arrive at the same moment. Before, two people could both get `success: true` for opposite answers, `onComplete` ran twice, and the last answer replaced the first. A cancellation, a timeout or a failed delivery could also overwrite a decision.

  The later one now returns `success: false` with the status of the request, and `onComplete`, `onTimeout` and the notification run once.

  **If several processors share your own `HumanRequestStore`, implement the new optional `updatePending(id, data)`**, for example as `UPDATE ... WHERE id = ? AND status = 'pending'`. It updates a request only while it is pending, in one step, and otherwise returns undefined. Without it, each processor still records one decision, but two processors can both record one. Such a store also gets one more `get()` for each decision. `InMemoryRequestStore` implements it.

- c624cae: **Breaking:** `ask()` and `approve()`, and with them `$.ask` and `$.approve`, use only the channels that `via` names. If the worker had no contact for it, such as `via: 'sms'` for somebody without SMS, the message went to another channel, such as Slack. They now throw. An empty list throws too.

  With a list, they try each channel in order until one takes the message. Before, they used only the first. All messages of one request have the same `requestId`. If every channel fails, the error gives every reason.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- defcde5: These options never had an effect and are now marked as deprecated. Nothing breaks.

  - `background` of `do()`: the call always waits for the result.
  - the config of `createRetryState()`: pass it to `shouldRetry()` and `calculateBackoff()`.

- 2e63b44: **Breaking:** notifications no longer claim a delivery or an acknowledgement that did not happen.

  - `notify()` to a worker of `personAsWorker()` returns `sent: false` when the worker has no `channelAdapter` and no `notifyHandler`, when its only handler throws, and when the adapter is the stub `slackAdapter` or `emailAdapter`, which only log. It returned `sent: true`.
  - After a delivery, the lifecycle item has the verb `delivered`, and `claimedBy` and `resolvedBy` name the channel (the `kind` of the adapter, or `notifyHandler`). It had `acknowledged` with the name of the person, who had not reacted. If the message was not delivered, the item stays `pending`. A `notifyHandler` now gets the item while it is `pending`.
  - `deliver()` of a channel adapter may return `{ delivered: false, notes }`. The two stubs do. An adapter that returns nothing counts as delivered, as before.
  - `notify()` to a worker of `agentAsWorker()` without a `notifyHandler` returns `sent: false`. The message is still logged.
  - `Human.notify()` and `notify()` of `human-in-the-loop` return a notification with `sent: false`, because they only make a record.
  - The result of `notify()` of `digital-workers` has the new field `notes`, with what the worker's dispatcher says, such as why nothing was sent.

- 327938c: **Breaking:** `decide.prioritize()` throws when the AI does not rank every item exactly once. It returned what the AI wrote, also items that nobody had given. Each `choice` is now the item that you passed. Before, an object could come back as text.

  It also throws for a rank that is no whole number between 1 and the number of items. Several items can have the same rank. When the AI gives no valid number as `confidence`, `decide()` and `decide.prioritize()` leave it out. It was `NaN`.

- a722f48: **Breaking for types:** `HandleErrorOptions` has no `simulateRetrySuccess` and `simulateRetryFailure` any more. They only changed the metrics, and nothing else could: `retriesSuccessful` and `retrySuccessRate` stayed 0. Report how a retry ended with the new `engine.recordRetry(succeeded)`. `retrySuccessRate` is the share of the reported retries that succeeded.
- c9b3c31: `consensus()` of the worker service records its `quorum` option in the task that it returns and that `getTaskStatus()` reads. It used to drop it. The service still does not count votes itself. A quorum that is not a whole number from 1 to the number of workers is refused.
- ef6d27f: **Breaking: `notify.schedule()` now throws a "not supported" error.** It returned `scheduled: true`, but it never stored or sent the notification. Call `notify()` from a scheduler instead, such as a workflow step that sleeps or the alarm of a Durable Object.
- 2e1bd2b: **Breaking: `notify()` of the worker service (`digital-workers/worker`) now throws a "not supported" error.** It returned `sent: true`, but it dropped the message and sent nothing, because the service has no transports. Call `notify()` of `digital-workers` with your transports instead.
- 34fd181: The `logger` of `HumanRequestProcessor` also hears when your own `onComplete` or `onTimeout` callback throws or rejects, with the error and the `requestId`. These errors used to disappear. Nothing else changes: the decision or the expiry still counts, and the callback does not run again.
- 629ee70: The `logger` of `HumanRequestProcessor` also hears when a store with `updatePending()` takes longer than `storeTimeoutMs` (30 seconds by default) to expire a request. It hears this once for each request, and the check still waits and tries again. Such a store used to hang without a sign.
- aec31c2: **Breaking: hosts of the digital-workers service must change their configuration.** Until they
  do, `DigitalWorkersService` refuses every connection. Before deploying:

  1. Set the `WORKER_SCOPE` variable to
     `{ "tenant": "...", "env": "...", "ns": "...", "branch": "...", "variant": "..." }`.
  2. Bind `WORKER_STATE` to the new `WorkerStateDO` class, and export that class from your
     Worker if you have your own entry file.
  3. Add a migration with `"new_sqlite_classes": ["WorkerStateDO"]`.
  4. If you construct `DigitalWorkersServiceCore` yourself, pass a grant as its second argument:
     `new DigitalWorkersServiceCore(env, { scope, authorize })`. Take the scope from configuration
     or a verified session, never from a request. A deployment with several tenants must do this
     for each caller, because `DigitalWorkersService` serves one scope.

  **Security fix:** all callers of one deployment shared the workers, messages and tasks in its
  memory, so each could list and terminate the workers of the others and read their messages.
  Each scope now has its own Durable Object. An optional `authorize` check runs before every
  operation, including `notify()`, `decide()` and `askAI()`, which store nothing.

  Data now survives a restart. Earlier data existed only in memory, so there is nothing to
  migrate, and it is gone after the deployment, as after any restart before.

- 8631222: An async logger that fails no longer ends the process when the Slack transport logs something. A logger that throws no longer changes the result either.
- 7725d8b: **Security fix:** text from a person can no longer notify a whole Slack channel through a notice.

  - With `notifyRequestor`, the notes of a decision are escaped, as answers are. Before, `<!channel>` in the notes of a reply notified everyone in `notifyChannel`. A link that a person wrote as `<https://…|text>` now shows as typed.
  - The notice repeats the request without `<!channel>`, `<!here>`, `<!everyone>` and group mentions, which show as text. Links and other formatting stay.
  - The same mentions show as text in the `context` of an approval and the `metadata` of a notification.

  **A mention of one person still works in these places.** `<@U1>` in the repeated request, the `context` or the `metadata` notifies that person. In notes and answers it shows as text.

  The text of a request, question or notification that your code sends may still hold them. Escape `&`, `<` and `>` in it if a person wrote part of it.

  A notice is now at most 3000 characters, the limit of Slack, with "…" where the request, the notes or the answer were cut. Before, a long one was refused by Slack and lost without an error. When a notice cannot be delivered, the decision still counts, and both the result of `handleWebhook()` and the data of `onComplete` say why in the new optional `noticeError`. That includes a `notifyChannel` without a Slack transport.

- 5aacf5d: Questions sent to Slack can offer answers as buttons, and the answer is recorded as it was offered.

  - `HumanRequestProcessor.submitRequest()` accepts `choices` for a question on Slack. Before, there was no way to pass them, so these questions had no buttons. It refuses more than 5 choices, and `choices` on an approval, a notification or an email. `HumanRequest` and `CreateRequestData` have the new optional `choices`, which your own store may keep.
  - A choice with spaces, such as `Ship it now`, was reported as `Ship+it+now`, because `SlackTransport.handleWebhook()` did not decode `+` in the form that Slack sends. **If your code replaces `+` with a space in answers, remove that.** A real plus sign now stays one.
  - With `notifyRequestor`, an answered question was announced as "Your request ... was rejected". The message is now `Your question "..." was answered: ...`, with as much of the answer as fits in a Slack message. An answer that is not text, a number or a boolean is left out.

- b2f5dc3: **Security fix:** a Slack click now counts only when the person who clicked was asked. `HumanRequestProcessor` recorded a decision by anyone who could see the message.

  - Requests have a new `responders` list of Slack user IDs or email addresses. It defaults to the target when that is one Slack user or email address.
  - `submitRequest()` refuses to send an approval to a Slack channel without `responders`, because nobody could decide it. **Add `responders` to existing channel approvals.** Channel approvals that were stored without it can no longer be decided, so send them again.
  - An `approval_response` to a Slack request must name one of them in `respondedBy`. Any other response leaves the request pending and returns the reason.
  - The new `handleSlackWebhook()` verifies Slack's signature and records the click.
  - `responders` also lets named people answer a request that was emailed to a group address. `submitRequest()` refuses an email approval or question to several addresses without it.

  `SlackTransport.handleWebhook()` now reads the payload from the raw body that was signed, and refuses every request when the signing secret is empty or the timestamp is not a number.

- 71608e3: A Slack target such as `@alice` still fails, but the error now says why and what to use: the user ID, which `lookupUserByEmail()` finds. The documentation promised that `@user` works, but the transport never looked the name up.
- 0361450: **Action required if one process serves several customers.** Pass each customer's transports to
  every call: `notify(target, message, { transports })`. If you do not, nothing fails, but
  messages keep going out through the transport that was registered last, which can be the email
  or Slack account of another customer. Processes with a single tenant need no change.

  `notify`, `ask`, `approve` and their variants accept `transports`, a map of handlers. They then
  use nothing else, and throw if it is `undefined`. To fill one, pass a registry to
  `transport.register(registry)`, `registerSlackTransport(config, registry)` or
  `registerTransport(name, handler, registry)`. `getTransportHandler`, `hasTransport`,
  `listTransports`, `sendViaTransport` and `sendToMultipleTransports` take a registry as their
  last argument. If you leave it out, all of these use the registry shared by the process, as
  before. If you pass `undefined`, they throw.

- b05b7a2: `notify.alert()`, and `notify()` with `priority: 'urgent'`, now use the first channel of a worker who has no Slack, SMS or phone contact. Such a worker, for example with only an email address, got nothing.
- 92fd785: **Security fix, and hosts that receive email must change their code:** an email reply decides nothing unless the host says that it verified the sender. Anyone could approve a request by forging the From header.

  `WebhookPayload` and `InboundEmail` have a new `verifiedDomain`. **Set it to the domain in From, only when your mail provider or your own mail server reports that the message passed DMARC.**

  - Do not copy the result from an `Authentication-Results` header that the sender could have written. Such a header counts only if your own server added it, and removes any that arrive under its name.
  - An SPF or DKIM pass for another domain than the one in From proves nothing about the sender. The library therefore compares `verifiedDomain` with the domain in From.

  Until you set it, email replies stop working, and requests stay pending:

  - `HumanRequestProcessor.handleWebhook()` refuses an `email_reply`, for approvals, refusals and questions, and returns the reason.
  - `parseApprovalReply()` and `EmailTransport.parseReply()` return no decision, and `senderVerified: false`. Ask a person again only when `senderVerified` is true, because a forged From address may belong to somebody else.
  - `toApprovalResult()` throws, and `isApproved()` and `isRejected()` return false, also for a reply that an earlier release parsed.

  Pass the domain that DMARC checked, often called `header.from`, if your provider reports it, and the whole From header as `from`. Refuse messages with several From headers yourself, because the library sees only the value that you pass. Give a Unicode domain in the same form as in From.

  A From value that may name more than one person is refused. `eve@example.com, Ann <ann@example.com>` counted as Ann. The same rule applies to the `target` of an email approval or question without `responders`. Names that are not valid without quotes and hold a full domain, as in `Ann @ Acme.com <ann@example.com>`, are refused too, and so are names that combine quotes with a comment, as in `Ann "A" Lee (Legal) <ann@example.com>`. An unquoted `,`, `:`, `@`, `[` or `]` next to an encoded word is accepted only when every encoded word certainly holds no part of an address: `Ann =?utf-8?q?M=C3=BCller?= [Acme] <ann@example.com>` counts, and `=?utf-8?q?eve=40example.com?=, <ann@example.com>` is refused. A malformed word, an unusual charset, or an encoded `@`, `"`, `<`, `>` or `\` is refused there too. Put the whole name in quotes, or encode all of it.

  To let delegates or the members of a group address decide, name each person in `responders`. Slack is unchanged.

- 9b36d2c: The errors of `ask()`, `approve()`, `$.ask` and `$.approve` name every channel in `via` that could not be used, each with its reason. When only a transport is missing, `ask()` and `approve()` give the same reasons in the new field `pending.reason`.
- 1db5b80: Let a worker be `code` or `generative` as well as `agent` or `human`. `WorkerType` in `digital-workers` and `digital-tasks` now derives from `FunctionKind` through the new `WorkerKind` in `@org.ai/types`, which also exports `WorkerKinds` and `isWorkerKind`.

  An exhaustive `switch` over `WorkerType` needs two more cases. `Team.aiMembers` now includes generative workers, `Team.codeMembers` is new, and startup validation accepts all four types.

- 343849d: **Breaking:** `decide()` and `askAI()` of the worker service (`digital-workers/worker`) now throw when the worker has no `AI` binding, and when the AI fails or gives no usable answer. `decide()` returned the first option with the reasoning "Selected based on analysis" and a confidence of 0.7. `askAI()` returned "Simulated AI response", "I cannot provide an answer at this time.", or, for a schema with `colors`, three fixed colors. With a schema, `askAI()` now also throws when the answer is not JSON, where it could return the text. `alternatives` holds only scores that the AI gave.
- 2cf4489: The services on Workers AI set a limit for the answer: up to 2048 tokens, and less after a long prompt. Without one, Workers AI stops after 256 tokens. This concerns `askAI()` and `decide()` of `DigitalWorkersService`, and the plans and the actions `think` and `reason` of `AgentService`.

  **Breaking:** they fail when the answer was still cut off. The part of it was taken as the answer.

  New: `@org.ai/types/workers-ai` with `outputLimit(prompt)` and `isCutOff(response, limit)`.

- 0abd67f: The services on Workers AI ask `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. Cloudflare stopped `@cf/meta/llama-3.1-8b-instruct` on 30 May 2026 and requests to it fail. This concerns `askAI()` and `decide()` of `DigitalWorkersService`, `executeWithAI()` of `TaskService`, and the plans and the actions `think` and `reason` of `AgentService`.

  - **Output costs 2.7 times as much as with the old model:** $2.253 instead of $0.827 per million tokens. Input costs $0.293 instead of $0.282.
  - The prompt and the answer can have 24,000 tokens together instead of 7,968, so a long prompt gets a longer answer.
  - The variable `WORKERS_AI_MODEL` chooses another model, which must give its answer in `response`. A blank one takes the default. The services know the context windows of `@cf/meta/llama-4-scout-17b-16e-instruct` and `@cf/ibm-granite/granite-4.0-h-micro`; for another model, set `WORKERS_AI_CONTEXT_WINDOW`.
  - The error of a failed request names the model and the variable.

  A batch for the `cloudflare` provider without a model asks the same model. It asked `mistral/mistral-7b-instruct-v0.1` at the address of OpenAI, which could not answer. A batch with a model of Workers AI now goes to the chat address that the AI Gateway has for it, with the API token.

  New in `@org.ai/types/workers-ai`: `WORKERS_AI_MODEL`, the default, `workersAIModel(variables)`, `requestFailed(model, error?)` and `answerText(response)`. `outputLimit` and `isCutOff` take the context window as their last argument.

- e90137e: **BREAKING:** `withWorkers` and `registerWorkerActions` are removed. Extend `$` with `workers` instead, which registers the `Worker.*` handlers and adds `notify`, `ask`, `approve` and `decide` in one call.

  Before:

  ```ts
  import { Workflow } from 'ai-workflows'
  import { registerWorkerActions, withWorkers } from 'digital-workers'

  Workflow(($) => {
    registerWorkerActions($)
    const worker$ = withWorkers($)

    $.on.Expense.submitted(async (expense) => {
      await worker$.notify(finance, `New expense: ${expense.amount}`)
    })
  })
  ```

  After, with `business-as-code` installed:

  ```ts
  import { Workflow } from 'ai-workflows'
  import { createDollar } from 'business-as-code'
  import { workers } from 'digital-workers'

  Workflow((workflow) => {
    const $ = createDollar({ workflow }).extend(workers)

    $.on.Expense.submitted<Expense>(async (expense, $) => {
      await $.notify(finance, `New expense: ${expense.amount}`)
    })
  })
  ```

- 9fc474b: `$.notify`, `$.ask`, `$.approve`, `$.decide` and `Worker.do`, and the exported `notifyAction`, `askAction`, `approveAction` and `decideAction`, now do what they say. They were placeholders: they reported a message as sent that never went out, returned "Pending response..." as an answer, named an approver who was never asked, always chose the first option, and called work complete that nobody did. They now call `notify()`, `ask()`, `approve()`, `decide()` and `do()` of this package, with the same dispatchers, transports, timeouts and errors.

  **Breaking:**

  - They throw when no transport can reach the target, also when the target is only an ID. Nothing is sent then.
  - `Worker.do` throws when the target has no `do` dispatcher. `maxRetries` has no effect, because a repeat could do half-finished work twice.
  - `Worker.decide` throws when `object` is a worker without a `decide` dispatcher. With a text, and in `$.decide`, the AI decides, which needs a configured model.
  - `$.ask` and `$.approve` return when a message on a channel such as Slack is sent. The result then has the new field `pending`, with the `requestId`. `answer` is `undefined`, `approved` is `false`, and `answeredBy`, `approvedBy` and their dates are absent. **Check `pending` before you treat `approved: false` as a rejection.** An `else` branch with `$.notify` now really tells somebody that they were rejected, although nobody has decided.
  - `Worker.answered`, `Worker.approved` and `Worker.rejected` do not follow while the answer is pending. The last two also follow a default (`defaultApproved`), which nobody decided: **check `result.byDefault` in the event.** If an event cannot be sent, the action still returns its result and logs the error, so that nobody is asked again.

  The results of `ask()`, `approve()`, `approve.all()` and `decide.withApproval()` also have `pending` when there is no answer yet. `approve.all()` does not count such an answer as a rejection, and one refusal still decides.

### Patch Changes

- dac9384: `approve.any()` now does what its documentation says: any one approver can approve. It returned the first answer, so one quick refusal, or a request still waiting for an answer, overruled everybody else. Without an approval it waits for every approver. Then it returns `pending` if somebody can still approve, and otherwise the first refusal. It throws when every request fails, and for an empty list, which never settled.
- d9ea0f3: Acknowledging a message as `failed` now records it as `failed`. `AgentMessageBus.acknowledge` ignored the status and recorded every message as `acknowledged`. An acknowledgment made inside the message handler is also kept, where delivery used to overwrite it with `delivered`, and a failed message no longer turns into `expired`.

  The `acknowledge()` helper accepts `failed` and an optional error message for the sender.

- b8b2303: Type the step functions that `registerWorkflow` takes as `(...args: never[]) => unknown`. They were `Function`. Ordinary functions still fit, but a value typed as bare `Function` no longer compiles: give it a signature.

  `CascadeContext` from `ai-workflows/worker`, which `ai-workflows` exports as `DurableCascadeContext`, and `OrgRole` in `digital-workers` are now type aliases. You can still extend them, but declaration merging no longer works. Nothing changes at runtime.

- Updated dependencies [43abc75]
- Updated dependencies [ae7d428]
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [cf1a6e4]
- Updated dependencies [d58d6a4]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [cc04d88]
- Updated dependencies [e5cb12d]
- Updated dependencies [e3d7b90]
- Updated dependencies [43fe789]
- Updated dependencies [8670aa5]
- Updated dependencies [69efbd9]
- Updated dependencies [7e2f778]
- Updated dependencies [97d8ad8]
- Updated dependencies [b786a06]
- Updated dependencies [fae402b]
- Updated dependencies [eef4ee5]
- Updated dependencies [9ad0290]
- Updated dependencies [5eb3335]
- Updated dependencies [2d75655]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [e73d76a]
- Updated dependencies [32380d5]
- Updated dependencies [62b6d20]
- Updated dependencies [62b7fd8]
- Updated dependencies [863b625]
- Updated dependencies [8c0eec4]
- Updated dependencies [eddba46]
- Updated dependencies [48226db]
- Updated dependencies [e587d24]
- Updated dependencies [f9a5c0c]
- Updated dependencies [c770190]
- Updated dependencies [6865a56]
- Updated dependencies [aeb7af9]
- Updated dependencies [229613c]
- Updated dependencies [34dfc81]
- Updated dependencies [9c24bfc]
- Updated dependencies [5d8bdd8]
- Updated dependencies [ce597e1]
- Updated dependencies [dd7db83]
- Updated dependencies [2ff0609]
- Updated dependencies [57e1923]
- Updated dependencies [5625e7f]
- Updated dependencies [51a7103]
- Updated dependencies [044f464]
- Updated dependencies [4002b59]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [42f1346]
- Updated dependencies [0668de3]
- Updated dependencies [4c44614]
- Updated dependencies [c8f9fc1]
- Updated dependencies [c7961c6]
- Updated dependencies [a1febeb]
- Updated dependencies [59fcb3b]
- Updated dependencies [6484890]
- Updated dependencies [5107379]
- Updated dependencies [e9da03f]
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
- Updated dependencies [9da2177]
- Updated dependencies [45cd3a0]
- Updated dependencies [07f4749]
- Updated dependencies [48ac640]
- Updated dependencies [73342ed]
- Updated dependencies [6b84503]
- Updated dependencies [ba3156f]
- Updated dependencies [60c88dc]
- Updated dependencies [c965add]
- Updated dependencies [1db5b80]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
- Updated dependencies [cb5064d]
- Updated dependencies [73d4872]
- Updated dependencies [284c968]
- Updated dependencies [13ca109]
- Updated dependencies [b8b2303]
- Updated dependencies [43bb4fc]
  - ai-workflows@2.6.0
  - digital-objects@1.2.0
  - ai-functions@2.6.0
  - @org.ai/types@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - ai-workflows@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - ai-workflows@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
  - ai-functions@2.3.0
  - ai-workflows@2.3.0

## 2.1.3

### Patch Changes

- Documentation and testing improvements

  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

- Updated dependencies
  - ai-functions@2.1.3
  - ai-workflows@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - ai-workflows@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-functions@2.0.3
  - ai-workflows@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - ai-workflows@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.1
  - ai-workflows@2.0.1
