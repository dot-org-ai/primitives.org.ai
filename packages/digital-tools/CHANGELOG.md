# digital-tools

## 2.6.0

### Minor Changes

- 8d48d2b: Every ID in `allProviders` now resolves after `registerAllProviders()`. Seven advertised IDs did not match their adapters and now use the registered IDs: `tasks.todoist`, `project-management.linear`, `development.github`, `crm.hubspot`, `ecommerce.shopify`, `forms.typeform` and `video-conferencing.zoom`. Mailchimp is now registered and advertised as `marketing.mailchimp`.

  Adapters no longer offer operations they cannot perform. Google Meet and Teams drop `endMeeting`, which deleted the meeting, along with `getParticipants` and `getRecordings`, which always returned an empty list. Jitsi drops the same three; its `endMeeting` changed only a local record. The in-memory XLSX adapter drops `export`, which returned JSON, and `import`, which ignored the file. Its description no longer claims SheetJS file support. All of these are optional in the provider interfaces, so check that an operation exists before calling it.

  Signed output now carries a real signature. Cloudinary `getUrl({ signed: true })` returns a signed delivery URL, and rejects `expiration`, which such URLs cannot enforce. Jitsi issues HS256 tokens that last until an hour after the planned end of the meeting. Each token is limited to its own room and grants no moderator rights or host identity, because `joinUrl` is shared with participants. The adapter does not issue a moderator token, since `MeetingData` has no separate field for a host URL. When `jwtSecret` is set, Jitsi now requires `jwtAppId`, because the server checks it as the token issuer. `jwtAudience` and `jwtSubject` are optional and default to the app ID and the server hostname.

- e587d24: Use `digital-tools/client/core` or `digital-objects/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `./transports/rpc`. Existing `./client` imports retain their default client and URL-first factory.
- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 3c74438: Add nouns, products, tools, providers and verifiers to one `$` instead of the whole process: `$.extend(nouns([...]))`, `products([...])`, `tools([...])`, `providers([...])` and `verifiers([...])`. Each adds a read-only set of the same name to the new `$`. The existing `register*` functions and shared registries work as before.

  `createToolExecutor`, `executeTool` and `listMCPTools` accept a set of tools such as `$.tools`, and `service.verify()` accepts `verifiers`. Given a set, they use nothing else.

  Also new: `defineNoun` builds a noun schema without registering it, `builtinProviders` and the category arrays list the built-in providers, and `digital-products` exports `createRegistry`.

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

- Updated dependencies [64af629]
- Updated dependencies [2a8ca34]
- Updated dependencies [cf1a6e4]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [cc04d88]
- Updated dependencies [70363e7]
- Updated dependencies [0b6cc3d]
- Updated dependencies [f447d4f]
- Updated dependencies [4651296]
- Updated dependencies [43fe789]
- Updated dependencies [3d6c270]
- Updated dependencies [b786a06]
- Updated dependencies [8038359]
- Updated dependencies [6324841]
- Updated dependencies [b60f4ce]
- Updated dependencies [a55f388]
- Updated dependencies [7eefb5c]
- Updated dependencies [1fc2f11]
- Updated dependencies [09ff18a]
- Updated dependencies [8dc5bf7]
- Updated dependencies [eef4ee5]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [a1f74bb]
- Updated dependencies [8c0eec4]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [044f464]
- Updated dependencies [4b60871]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [09f2686]
- Updated dependencies [a22e2fc]
- Updated dependencies [d4fb951]
- Updated dependencies [a327795]
- Updated dependencies [f5a9460]
- Updated dependencies [8a9fd9c]
- Updated dependencies [586409b]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [65e9d93]
- Updated dependencies [4b19a21]
- Updated dependencies [83ab7a0]
- Updated dependencies [1db5b80]
- Updated dependencies [ba4d60e]
  - ai-functions@2.6.0
  - business-as-code@2.6.0
  - digital-objects@1.2.0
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
