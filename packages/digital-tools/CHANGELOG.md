# digital-tools

## 2.6.0

### Minor Changes

- 8d48d2b: Every ID in `allProviders` now resolves after `registerAllProviders()`. **Breaking:** seven advertised IDs did not match their adapters and now use the registered IDs: `tasks.todoist`, `project-management.linear`, `development.github`, `crm.hubspot`, `ecommerce.shopify`, `forms.typeform` and `video-conferencing.zoom`. Mailchimp is now registered and advertised as `marketing.mailchimp`.

  **Breaking:** adapters no longer offer operations they cannot perform. Google Meet and Teams drop `endMeeting`, which deleted the meeting, along with `getParticipants` and `getRecordings`, which always returned an empty list. Jitsi drops the same three; its `endMeeting` changed only a local record. The in-memory XLSX adapter drops `export`, which returned JSON, and `import`, which ignored the file. Its description no longer claims SheetJS file support. All of these are optional in the provider interfaces, so check that an operation exists before calling it.

  Signed output now carries a real signature. Cloudinary `getUrl({ signed: true })` returns a signed delivery URL, and rejects `expiration`, which such URLs cannot enforce. Jitsi issues HS256 tokens that last until an hour after the planned end of the meeting. Each token is limited to its own room and grants no moderator rights or host identity, because `joinUrl` is shared with participants. The adapter does not issue a moderator token, since `MeetingData` has no separate field for a host URL. When `jwtSecret` is set, Jitsi now requires `jwtAppId`, because the server checks it as the token issuer. `jwtAudience` and `jwtSubject` are optional and default to the app ID and the server hostname.

- a31086f: Google Calendar refuses the conference types `zoom` and `teams`, which it cannot create. It made a Google Meet instead. `updateEvent()` adds a Google Meet if you ask for one; it ignored `conferenceData` before.

  Zendesk gets `customFields` as the list that its API takes. The keys are the numeric IDs of the fields, and another key is refused.

- 9a457fa: `PaymentRail` and `ToolHandlerContext.payment` are deprecated. Use `paymentReceipt`, which carries the rail as `id.org.ai` defines it. Both keep working.
- 93fdf54: The result of `createToolExecutor().execute()` no longer has `error.details` in its JSON or in copies, such as `{ ...result.error }`, `structuredClone(result)` or a result that is sent over RPC. It is the whole value that the tool threw, which can hold secrets such as request headers. You can still read `result.error.details` on the result itself.
- bff78ee: The Google Calendar provider uses its `calendarId` setting. Pass an empty calendar ID to a method, or no IDs to `findAvailability()`, to use that calendar, or the primary one if none is set. The setting had no effect before.
- e587d24: Use `digital-tools/client/core` or `digital-objects/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `./transports/rpc`. Existing `./client` imports retain their default client and URL-first factory.
- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- f1eef26: The token that you pass to `initialize()` of the Slack provider comes before the one of its factory, also if one is an `accessToken` and the other a `botToken`. `findAvailability([''])` of Google Calendar looks up the configured calendar.
- 7faccfa: Provider factories such as `createStripeProvider(config)` use their config: `initialize({})` takes every setting that it does not get from there. They ignored it before. A setting that you pass to `initialize()` comes first.
- 300b616: The S3 provider refuses an empty key in every call that takes one. `delete('')` sent a DELETE for the bucket itself, and `createFolder('')` made an object named `/`.

  Requests to a custom `endpoint` with `+` or another special character in its path are signed correctly. An `endpoint` that is not a URL now fails in `initialize()`, not at the first request.

- ea4d46d: The S3 provider signs its requests and URLs as AWS checks them:

  - `getSignedUrl()` returned URLs that AWS refused, for every key.
  - Keys with spaces or other special characters work in all methods, and `list()` returns them without XML escapes. The `url` of a file is encoded. A key with a `.` or `..` part is refused, because a URL cannot express it.
  - Binary uploads carry the hash of their bytes.
  - A custom `endpoint` is signed with its own host and path instead of the AWS host.
  - The new optional setting `sessionToken` allows temporary credentials.

- 3c74438: Add nouns, products, tools, providers and verifiers to one `$` instead of the whole process: `$.extend(nouns([...]))`, `products([...])`, `tools([...])`, `providers([...])` and `verifiers([...])`. Each adds a read-only set of the same name to the new `$`. The existing `register*` functions and shared registries work as before.

  `createToolExecutor`, `executeTool` and `listMCPTools` accept a set of tools such as `$.tools`, and `service.verify()` accepts `verifiers`. Given a set, they use nothing else.

  Also new: `defineNoun` builds a noun schema without registering it, `builtinProviders` and the category arrays list the built-in providers, and `digital-products` exports `createRegistry`.

- bbe3539: New: `toolInputSchema(tool)` gives the input of a tool as JSON Schema, with the type of each parameter. `toMCP()` and `listMCPTools()` use it, so they keep what a parameter declares without `type`, such as `enum`, `anyOf` or a Zod schema. Of a parameter with a schema of Zod 4 only the description is left. Declare `z.toJSONSchema(schema, { io: 'input' })` to keep its type.

  `defineTool()` with an optional Zod object as its input now gives the parameters of the object, and no longer a single one named `input`.

- 5aae2fe: **Breaking:** the communication, file, git and shell tools no longer invent results. They reported emails, messages, writes, commits and pushes as successful that never happened, and returned made-up file contents and command output.

  - `sendEmail`, `sendSlackMessage`, `sendNotification`, `sendSms` and all tools of `systemTools` except `bashAnalyze` now **throw a `ToolNotConfiguredError`** when the host gives them nothing to work with. That includes the tools from `registerBuiltinTools()` without arguments. `createToolExecutor` returns the error code `TOOL_NOT_CONFIGURED`.
  - `createCommunicationTools({ email, slack, sms, push, webhook })` makes tools that send with your providers, such as the ones from `createProvider('email.resend', …)`. What a provider refuses comes back as `success: false` with its error.
  - `createSystemTools({ fsRead, bashExec, … })` makes tools that call your handlers. This package runs no commands.
  - `registerBuiltinTools()` and `getBuiltinTools()` take both as `{ communication, system }`.
  - `sendNotification` sends to each recipient alone and lists in `failed` those it did not reach.
  - `bashAnalyze` never returns `safe: true`. It only searches for a few patterns, so a command without a match now has the risk level `medium` and a warning that it was not analyzed.

  The names, IDs and schemas of the tools are the same.

  The email tool passes on only the fields that it describes, so an agent cannot set `from`. It throws when `attachments` is no list of files, each with a `filename` and `content`. The handlers of `createSystemTools()` also get only the described fields, and a call without a needed input throws. A communication tool also throws when its input is no object, and names the fields it needs. A list is no such object. Where a tool takes a list of recipients, a single text is one recipient.

- 1db6c37: `updateTicket()` of the Zendesk provider refuses a new `description`. Zendesk cannot change it, and the provider sent the text to the customer as a public comment instead. Use `addTicketComment()` for a comment.
- c3a0cfd: `defineTool()` with a Zod schema now describes the real input. It gave agents, MCP clients and catalogues one parameter `input` with an empty schema. A Zod object now has one parameter for each property, with its type, description, default and whether it is required.

  **Breaking:** a schema of Zod 4 throws. Pass `z.toJSONSchema(schema, { io: 'input' })` instead. Code that reads the single `input` parameter of a tool with a Zod object must read the parameters by name. The handler still gets its input as before, and the schema is not used to validate it.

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

- Updated dependencies [ae7d428]
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [cf1a6e4]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [cc04d88]
- Updated dependencies [e5cb12d]
- Updated dependencies [70363e7]
- Updated dependencies [e3d7b90]
- Updated dependencies [0b6cc3d]
- Updated dependencies [f447d4f]
- Updated dependencies [fabf273]
- Updated dependencies [4651296]
- Updated dependencies [43fe789]
- Updated dependencies [3d6c270]
- Updated dependencies [7e2f778]
- Updated dependencies [97d8ad8]
- Updated dependencies [b786a06]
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
- Updated dependencies [a1f74bb]
- Updated dependencies [863b625]
- Updated dependencies [8c0eec4]
- Updated dependencies [48226db]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [c770190]
- Updated dependencies [6865a56]
- Updated dependencies [aeb7af9]
- Updated dependencies [229613c]
- Updated dependencies [34dfc81]
- Updated dependencies [9c24bfc]
- Updated dependencies [ce597e1]
- Updated dependencies [dd7db83]
- Updated dependencies [2ff0609]
- Updated dependencies [57e1923]
- Updated dependencies [5625e7f]
- Updated dependencies [51a7103]
- Updated dependencies [044f464]
- Updated dependencies [4b60871]
- Updated dependencies [4002b59]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [09f2686]
- Updated dependencies [a22e2fc]
- Updated dependencies [d4fb951]
- Updated dependencies [42f1346]
- Updated dependencies [0668de3]
- Updated dependencies [a327795]
- Updated dependencies [f5a9460]
- Updated dependencies [4c44614]
- Updated dependencies [c8f9fc1]
- Updated dependencies [a1febeb]
- Updated dependencies [59fcb3b]
- Updated dependencies [8a9fd9c]
- Updated dependencies [5107379]
- Updated dependencies [e9da03f]
- Updated dependencies [586409b]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [ccb9d2f]
- Updated dependencies [a752638]
- Updated dependencies [65e9d93]
- Updated dependencies [98bfc10]
- Updated dependencies [7cd5b8d]
- Updated dependencies [4b19a21]
- Updated dependencies [6484890]
- Updated dependencies [044ec6a]
- Updated dependencies [9da2177]
- Updated dependencies [45cd3a0]
- Updated dependencies [07f4749]
- Updated dependencies [48ac640]
- Updated dependencies [83ab7a0]
- Updated dependencies [73342ed]
- Updated dependencies [6b84503]
- Updated dependencies [ba3156f]
- Updated dependencies [60c88dc]
- Updated dependencies [c965add]
- Updated dependencies [1db5b80]
- Updated dependencies [ba4d60e]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
  - digital-objects@1.2.0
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

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
- Updated dependencies [d30c2e8]
  - ai-functions@2.4.0
  - business-as-code@2.4.0
  - ai-database@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
- Updated dependencies [b7c7c57]
  - ai-functions@2.3.0
  - ai-database@2.3.0

## 2.1.3

### Patch Changes

- Updated dependencies
  - ai-functions@2.1.3
  - ai-database@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - ai-database@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-database@2.0.3
  - ai-functions@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - ai-database@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-database@2.0.1
  - ai-functions@2.0.1
