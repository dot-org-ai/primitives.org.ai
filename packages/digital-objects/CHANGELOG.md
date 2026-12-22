# Changelog

## 1.2.0

### Minor Changes

- 65d47e5: - Workflows: storing an artifact under a key that exists replaces it on every database provider,
  also when several callers store the key for the first time at once. Providers that reject duplicate
  ids made it fail. The digital-objects adapter does the same, and refuses a key that is the id of
  another kind of thing, such as a workflow.
  - Workflows: if two `DurableWorkflow`s with one `instanceId` initialize at the same moment on the
    memory provider, the second is rejected, as on `NS`. It replaced the first. Calling `initialize()`
    again restores the workflow.
  - Digital objects: **behavior change:** `create()` rejects an id that exists, in the memory provider
    and in the ai-database adapter, as `NS` already did. They replaced the thing. Use `update()` to
    change a thing, or `put()` to replace it. Ids are unique across nouns, so `create('Page', data, id)`
    also fails when a `Post` has that id.
  - Digital objects: restoring a snapshot, replaying a write-ahead log and importing JSONL replace
    things that exist on every provider. They failed on `NS`. If the new thing is not valid or cannot
    be stored, the old one stays.
  - Digital objects: add `put(noun, data, id)`, which creates a thing or replaces all of it in one
    step, to `MemoryProvider`, `NS` (`PUT /things/:id`), `NSClient` and `DigitalObjectsService`. It is
    optional in `DigitalObjectsProvider`. `putThing()` uses it, and works with providers that do not
    have it.
  - **Action required:** deploy `NS` and `DigitalObjectsWorker` before their clients. Over `NSClient`
    or RPC, restores, imports and `storeArtifact()` of `ai-workflows` need the new `put()` on the
    server, also for ids and keys that do not exist yet.
    Then update the clients soon: with the new `DigitalObjectsWorker`, an old client gets a
    `ConflictError` when it calls `create()` with an id that exists, stores an artifact again or
    imports over things that exist. These calls replaced the thing before. `NS` already rejected them.
  - **Action required:** `DigitalObjectsAPI` has a new required method `put(noun, data, id)`. Custom
    transports and mocks that implement the interface need it to compile.
  - Digital objects: `update()` and `updateMany()` of `NS` never set `updatedAt` before `createdAt`.
  - Digital objects: a thing that is deleted and created again in the same millisecond gets a later
    `createdAt`, so that undo in `ai-database` cannot mistake one for the other.
- eef4ee5: Export `NS` from `digital-objects/worker`, so that one import supplies both the RPC
  service and the Durable Object class. The package's own `wrangler.jsonc` now
  deploys. It bound a class that its entry point did not export, and it bound
  `DigitalObjectsWorker`, which is not a Durable Object.

  **Check your own migration.** Earlier documentation and the package's configuration
  registered `NS` under `new_classes`. `NS` needs `new_sqlite_classes`: without it,
  every request fails, so such a deployment never stored any data. Changing the entry
  of a migration that is already applied has no effect, and Cloudflare cannot convert
  a class. If `NS` is the Worker's only class, delete the Worker and deploy it again.
  Otherwise export it under a new name, `export { NS as Namespace }`, and register
  that name in a new migration under `new_sqlite_classes`.

  Deployments that already use `new_sqlite_classes` are not affected. Keep your
  existing migration tags.

- 4878c1e: Add `digital-objects/durable-effects`, which recovers the gap between an outside effect and its receipt. `createEffectRunner` records the intent and a budget reservation before a provider call and one outcome after it. A retry with the same key gives the same Action across processes, releases and routes. An unanswered call is repeated only while the provider deduplicates it. Otherwise the effect stays `active` with the reason `awaiting-evidence` until `reconcile` ends it.

  `carryEffects` moves keys and budgets to a new owner and fences the old one. `auditEffects` replays the journal against the provider's statement and rejects a completion without outcome evidence.

- de63466: Add `getMany(route, keys)` to the SQLite Durable Object owner. Owners that enable `maxBatchSize` can read several records under one read grant at a single owner head. Requests stay within `maxBatchSize`, at most 64 keys, and 1 MiB of UTF-8 JSON.
- 55fa1ae: Add an opt-in SQLite Durable Object owner, replayable journal delivery and scoped database provider. Expose versioned operation assembly and GraphDL behavior declarations. Existing applications keep their current storage defaults.

  Expose verified CDC reads for canonical raw and Pipelines journal files. Preserve the v1 writer and reject unsupported schemas before advancing delivery.

  Share reads across concurrent database projections and resolve nested relations by
  type and ID. Reject incomplete behavior plans before starting a simulation.
  SQLite upgrades now check imported orders against the same print floor as replay.
  Re-linking a previously claimed order preserves the last issued print.
  Validate projection results before pinning the first successful snapshot.

  Database iteration now saves resumable checkpoints in the action result.
  Persisted items require stable, unique IDs. A failed notification or checkpoint
  stops iteration without repeating a successful item.

- 8c0eec4: **Breaking:** callers can no longer choose the namespace. The HTTP handler for the
  `NS` Durable Object opened whichever namespace the caller put in `?ns=`, so anyone
  who could reach the Worker could read and change every namespace. It now serves
  only the namespace in the new `NS_NAMESPACE` variable.

  **Action required.** Until the namespace is set, every request fails with
  `500 NAMESPACE_NOT_CONFIGURED`. Object names have not changed, so no data moves.

  - For one namespace, set `NS_NAMESPACE` to the name you already use. If callers
    never sent `ns`, that is `default`.
  - For several, authenticate each caller in your own handler and call the new
    `fetchNamespace(request, env, { namespace, authorize })` from
    `digital-objects/ns`. The `authorize` check runs on every request.

  An `ns` parameter that differs from the granted namespace is refused with
  `403 NAMESPACE_DENIED`. `NSClient` sends `ns` only when you give it a `namespace`,
  where it used to send `default`.

  `DigitalObjectsWorker` had the same fault. `open()` now serves `NS_NAMESPACE` and
  refuses any other name, and `DigitalObjectsService` takes a
  `{ namespace, authorize }` grant instead of a name. `digital-objects/ns` now also
  exports the default handler. The README describes the upgrade.

- e587d24: Use `digital-tools/client/core` or `digital-objects/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `./transports/rpc`. Existing `./client` imports retain their default client and URL-first factory.
- 044f464: Use one Action status list, exported from `digital-objects/action-status`: `pending`, `active`, `completed`, `failed`, `cancelled` and the new `refused`. An exhaustive `switch` over the status needs a case for `refused`.

  `normalizeActionStatus` reads the words used before, such as `in_progress`, `running` and `approved`, and api.sb's. It keeps an approval apart from execution, and throws on a word it does not know. Stored rows are read and filtered this way without a migration.

  The Actions API in `ai-database/worker` still accepts `in_progress` and returns `active`. `GET /actions?status=` in `digital-objects` answers 400 for an unknown status instead of an empty list.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 03870f5: Give every tenant, environment, namespace, branch and variant its own task and
  review Durable Object. Previously all callers of the task worker shared one
  object named `global`, and all callers of the review worker shared one map in
  memory. `digital-objects/scope` exports the scope type, its unambiguous
  encoding and the grant that hosts supply.

  **Action required for the task worker.** `TaskService` now refuses connections
  until the `TASK_SCOPE` variable names its scope. `TaskServiceCore` requires a
  grant as its second argument, `new TaskServiceCore(env, { scope, authorize })`.
  Take the scope from configuration or a verified session, never from a request.

  Existing tasks stay in the `global` object. While it holds any, every operation
  fails until `TASK_GLOBAL_SCOPE` names their owner. For a single tenant, set it
  to the same value as `TASK_SCOPE` and no data moves. For an object that several
  tenants shared, set it to a scope no tenant holds, then recreate each task under
  its owner. The digital-tasks README describes both paths.

  **Action required for the review worker.** Set `HUMAN_REVIEW_SCOPE`, bind
  `HUMAN_REVIEW_STATE` to the new `HumanReviewStateDO` class and apply the `v2`
  migration. `HumanReviewServiceCore` requires a grant in the same way. Reviews
  now survive a restart. Earlier reviews existed only in memory, so there is
  nothing to migrate.

  Late results are refused. After a task is retried, `complete`, `fail` and
  `updateProgress` accept only its current attempt. The connection that started
  the task supplies the attempt itself. Other connections pass `{ attempt }`.
  Only a current assignee can decide an assigned review, and a decided review
  cannot be reopened. An optional `authorize` check runs before every operation,
  so revoking access also stops connections that are already open.

- 2444640: Add `bindOwner()`, `putAll()`, `accepted()` and the `Answer` and `ScopeOwners` types to
  `digital-objects/scope`. `bindOwner(owners, grant, binding)` checks a grant before every
  call and resolves to the Durable Object that owns its scope. It refuses a missing scope or
  binding with an error that says what to configure. After a failed call, the next one reaches
  the object through a new stub. The failed call is not repeated, because it may have had an
  effect. `putAll(storage, entries)` stores all entries or none.

  `digital-objects/creation-times` exports `ascendingDates()`, a clock whose dates never repeat.

- 3c74438: Add nouns, products, tools, providers and verifiers to one `$` instead of the whole process: `$.extend(nouns([...]))`, `products([...])`, `tools([...])`, `providers([...])` and `verifiers([...])`. Each adds a read-only set of the same name to the new `$`. The existing `register*` functions and shared registries work as before.

  `createToolExecutor`, `executeTool` and `listMCPTools` accept a set of tools such as `$.tools`, and `service.verify()` accepts `verifiers`. Given a set, they use nothing else.

  Also new: `defineNoun` builds a noun schema without registering it, `builtinProviders` and the category arrays list the built-in providers, and `digital-products` exports `createRegistry`.

### Patch Changes

- cc04d88: Make batch operations work on real Durable Objects. `createMany`, `updateMany`,
  `deleteMany` and `performMany` on `NS`, and the `/batch/*` routes, always failed
  there because Workers refuse SQL `BEGIN TRANSACTION`. They now run in
  `storage.transactionSync()`, so a batch is stored in full or not at all.
- f2f48bf: Define applicable obligations, interchangeable agents and exact books. Run scoped orders from a SQLite journal with independent receipts, role handoffs, frozen terms, reconciliation and autonomy measures. Connect the workflow database provider, reject unsafe integer evidence and keep previous digests out of new journal entries.
- Updated dependencies [43fe789]
- Updated dependencies [f9a5c0c]
- Updated dependencies [1db5b80]
  - @org.ai/types@2.6.0

## [1.0.0] - 2026-01-15

### Added

- Core model: Nouns, Verbs, Things, Actions
- MemoryProvider for in-memory storage
- NS Durable Object with SQLite persistence
- NSClient HTTP client
- R2 persistence (snapshots, WAL, JSONL)
- ai-database adapter (DBProvider interface)
- Schema validation with opt-in validation
- Batch operations (createMany, updateMany, deleteMany, performMany)
- Graph traversal (related, edges)
- Linguistic derivation (pluralization, verb conjugation)
- Query limits (DEFAULT_LIMIT=100, MAX_LIMIT=1000)
- Custom error classes (NotFoundError, ValidationError, ConflictError)

### Security

- SQL injection prevention with orderBy validation
- GDPR compliance with deleteAction support

### Documentation

- Comprehensive MDX documentation in content/digital-objects/
- README with quick start and examples
