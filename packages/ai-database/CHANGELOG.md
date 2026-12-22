# ai-database

## 2.6.0

### Minor Changes

- 8038359: `DatabaseDO` no longer ignores a filter that it cannot read. It left such a filter out and returned
  too many records. It now applies the filter or answers 400 and says which part is wrong.

  **Behavior change** in what the object accepts:

  - `where` and `orderBy` take any field name, such as `first-name`, except one with a double quote, a
    backslash, a control character or an empty part. They also take `$id`, `$type`, `$createdAt` and
    `$updatedAt`.
  - An empty `$in` matches nothing. `$in` with `null` also matches records without the field, and
    `{ $ne: null }` matches those that have it. `$eq` and `$nin` are new. As with `$ne`, a record without
    the field does not match `$nin`. Any other operator, an empty object or an array is refused.
  - `/query/search` and `/search/hybrid` apply `where`, which they ignored. `/query/search` also takes
    `orderBy`, `order` and `offset`. `/search/semantic` applies its filters before `limit`.
  - A `limit` or `offset` that is not a whole number, zero or more, is refused, as are an unreadable
    date, `fields`, `minScore`, `maxDepth` and `cascadeDepth`. An unreadable `cascadeDepth` deleted
    everything that the record led to. `limit: 0` and `fields: []` find nothing. A blank value, such as
    `cascadeDepth=` or `limit=`, is refused too, and so is an `order` other than `asc` or `desc`.
  - Requests that list, search, traverse, replay or delete refuse an option they do not know, one given
    twice, and options in the URL of a request that takes a JSON body. `?cascade=true&depth=1` deleted
    everything that the record led to. `/traverse/filter` never applied `direction` and `maxDepth`, and
    refuses them. A body that is not a JSON object gets 400, also for `/rels/delete`.
  - `/events` takes `_` and `%` as text, respects upper and lower case in `Post.*` and `*.created`,
    filters by `actor`, and refuses an unknown `cursor`. `/events/replay` applies `actor` and `until`,
    and understands `Post.*`.
  - A blank text filter in a URL, such as `/rels?from_id=`, matches nothing instead of everything.

  `search()` of the Durable Object adapter applies `orderBy`. `where` now has the same meaning in
  `search()` as in `list()`, so `null` also matches records without the field. Both throw for a `where`
  value of `undefined` or `NaN`, and for an `order` other than `asc` or `desc`.

  **Action required:** deploy the Worker that contains `DatabaseDO` before one that uses the new
  adapter. With an older object, `search()` ignores `where`, `offset`, `orderBy` and `limit: 0`, and so
  returns too many records. To roll back, go in the reverse order: first the Workers that use the
  adapter, then the one that contains `DatabaseDO`.

  In `DatabaseService`, `semanticSearch()` and `hybridSearch()` refuse a `where`, which they ignored.

- 6324841: `search()` of the Durable Object adapter applies `where` and `offset` before `limit`. It cut the
  results to `limit` first, and so returned too few records, or none on a later page. A search with
  `where` now reads all matches from the object, so expect larger responses.
- b60f4ce: **Breaking:** callers can no longer choose the namespace of `DatabaseService`.
  `open(namespace)` served any name a caller passed, so everyone who held the service
  binding could read and change every namespace. It now serves only the namespace in
  the new `DATABASE_NAMESPACE` variable and refuses any other name.

  **Action required.**

  - Set `DATABASE_NAMESPACE` to the name your callers pass, or `default` if they pass
    none. Until then `open()` fails with "No valid namespace is configured".
  - If callers use several namespaces, authenticate each caller in your own
    `WorkerEntrypoint` and return `new DatabaseServiceCore({ namespace, authorize })`.
    The `authorize` check runs before every operation and every event delivery.
  - Return a new `DatabaseServiceCore` to each caller. Releasing one ends the subscriptions made
    through it, so a caller that releases a shared one ends those of everyone.
  - Replace `new DatabaseServiceCore('name')` with
    `new DatabaseServiceCore({ namespace: 'name' })`. The namespace is now required,
    and must be 1-64 letters, digits, hyphens or underscores.
  - On a direct instance, await `on()`, `clear()`, `setEmbeddingsConfig()`,
    `setUseAiFunctions()` and `setEmbeddingProvider()`. They now return promises, as
    they always did over RPC.
  - In the exported `DatabaseWorkerService` interface, `on()`, `unsubscribe()`, `clear()`
    and `setEmbeddingsConfig()` may now return promises. Await them if you call the
    interface directly.

  `createWorkerProvider()` takes an `onError(error, method)` option. It reports a refused
  or failed `on()`, unsubscribe or `setEmbeddingsConfig()`, which return no promise. The
  default is `console.error`. `on()` now throws for an invalid pattern, and a failing
  event handler now fails the `emit()` that called it, as with the in-memory provider. A
  subscriber whose `authorize` check takes longer than 5 seconds misses that event.

  This service keeps its data in memory, so there is nothing to migrate. `DatabaseDO`
  and the names of its objects are not affected.

  A handler passed to `on()` over RPC now receives the events caused by calls on the same
  service object, not those of another one that the same request opened. Before,
  Workers RPC released it when `on()` returned, and every matching `emit()` then failed.
  Delivery to other callers is not supported, unless a Durable Object hosts
  `DatabaseServiceCore`. That object does not hibernate while a handler is subscribed. Other
  clients can write while a handler is subscribed, and when its client disconnects, also in
  the middle of a call. The subscription ends when its service is released, when the
  connection is lost, or when the handler takes longer than 10 seconds. An event waits at
  most those 10 seconds for all such handlers together.

  The `concurrency` option of the in-memory provider now limits the handlers of each event
  on their own, not those of all events together. A request that ended while its handler ran
  kept its slot, so that after 10 of them no write with a matching handler finished.

- a55f388: All providers read paging, action filters and `toJSON()` in the same way.

  **Behavior change:**

  - `limit: 0` returns nothing. The memory provider returned everything for `list()`, `search()`,
    `listEvents()` and `listActions()`, `ClickHouseDurableProvider` for `listActions()`, and a vector
    search returned one result. Leave `limit` out, or pass `Infinity`, to get every match. A vector
    search does not take `Infinity`.
  - A `limit` or `offset` that is `NaN`, a fraction, negative or beyond `Number.MAX_SAFE_INTEGER` throws a
    `ValidationError`. It reached the database, or was ignored.
  - `list()` and `search()` throw for an `order` other than `asc` or `desc`. They sorted ascending.
  - `queryActions()` returns nothing for an empty list of statuses, and throws for an unknown status. It
    accepts the earlier words that `listActions()` of the service accepts, such as `done`. In the memory
    provider, `listActions()` also throws for an unknown status.
  - `queryActions()` finds nothing for a role whose value is not text, on every provider.
  - Objects with a `toJSON()` method are rejected if it returns a key such as `__proto__`.

  Reading the owner of a one-to-one relation from its target reads records 1000 at a time and stops at
  the first match. It read the whole type at once. If a type has more than one page and none matches, it
  reads the whole type once more, because a record deleted meanwhile can hide another one.

- 7eefb5c: **Behavior change:** every provider, `DatabaseDO` and the event bridge check what they store or send
  at any level: records, batches, relation metadata, events, actions, artifacts and stored schemas.
  They reject the key `__proto__`, and `constructor` or `prototype` when it holds an object or array.
  Before, only a top-level `constructor` was checked. The Durable Object answers 400.

  **Action required** if your data has such a field: rename it. A text, number, boolean or null in a
  field named `constructor` or `prototype` is fine, and so are the words as values. Records that already
  have such a field can still be read and updated, `update()` with the field set to `undefined` removes
  it, and a creation that fails still puts such values back.

  Cyclic records, and records that refer to one object many times, no longer hang `create()`.

- 1fc2f11: `search()` and `list()` of the Postgres and ClickHouse providers follow the memory provider.

  - **Behavior change:** without `limit` they return every match. `list()` stopped at 1000 records and
    `search()` at 100, without saying so. Pass `limit` and `offset` to read a large type in pages.
  - `search()` applies `where`, `offset`, `fields` and `minScore`, puts the best match first instead of
    ordering by id, and treats `%` and `_` as text. `list()` applies `orderBy`.
  - **Behavior change:** `queryActions()` also returns every match without `limit`. It stopped at 1000
    actions without saying so. Actions of the same moment are ordered by id, so that pages do not repeat
    or skip any. A negative or non-numeric `limit` or `offset` throws.
  - **Action required** if you wrote your own `ClickHouseHttpFetcher`: filters, sorting and searches now
    pass a third argument, `params`. Send each entry as the URL parameter `param_<name>`, escaped as its
    documentation says. Until then ClickHouse rejects these queries. `createClickHouseHttpFetcher()`
    needs no change.
  - On ClickHouse, all three now reject when the server breaks off a response, instead of returning nothing.

- 09ff18a: **Security fix.** Some text from callers became part of the SQL instead of being sent as a value.

  - Postgres `queryActions()` put the names of the `role` filter into the query. Someone who could
    choose a role name could change the query and read the actions of other namespaces.
  - `ClickHouseDurableProvider` did the same with its namespace, and with the `status` and `limit` of
    `listActions()`.
  - The `schema`, `database` and vector size options of the Postgres, ClickHouse and docs-rels helpers
    went into SQL unchecked, as did `embeddingModel` in `createMigrationSql()`.

  **Action required** if you let callers choose any of these: upgrade.

  **Behavior change:** these now throw instead of sending a query: a `schema` or `database` that is not
  one identifier (use double quotes for a name such as `"my-schema"`), a vector size that is not a
  positive whole number, and an unknown status, priority, limit or date in `ClickHouseDurableProvider`.
  On ClickHouse, `queryActions()` finds nothing for a role whose value is not text. It ignored that
  filter before.

- 8dc5bf7: `DatabaseDO` stores schemas and migrations. `POST /schema` sets the schema,
  fills defaults into existing records, and takes the next version.
  `GET /schema`, `/schema/version`, `/schema/history` and `/schema/migrations`
  read them back. `POST /schema/diff` and `/schema/validate` check without
  changing anything. `POST /schema/migrate` runs a SQL migration.

  Once a schema is set, inserts and updates of its types are validated. A record
  that breaks the schema gets HTTP 400, and a repeated `@unique` value gets 409.
  A failed schema change or migration leaves nothing behind. Objects without a
  stored schema accept the same records as before.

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

- a1f74bb: **Behavior change:** a failed model call no longer stores placeholder text. `create()`, `resolve()`,
  cascades and natural language queries now reject with `AIGenerationError`, and `cause` holds the
  original error. The message says whether no model is configured or the call failed.

  Code that ran without model credentials and relied on the placeholders now rejects. To keep
  placeholders, turn generation off with `configureAIGeneration({ enabled: false })` or
  `DB(schema, { aiGeneration: { enabled: false } })`. Each record then lists the affected fields in
  `$placeholderFields`.

  - A rejected `create()` removes every record it stored, and the message names any it could not
    remove.
  - `stopOnError` now defaults to `true`, even with `onError` set. With `stopOnError: false` the
    cascade goes on, and the returned entity lists what failed in `$errors`.
  - `create()` now calls the model for the records behind required `->Type` and unmatched `~>Type`
    references. Some of these always got placeholder text before, even with a model configured.
  - Children made by a cascade no longer store `_pending_*` fields or generate a required reference
    twice.

- 02b9c1c: Use `<package>/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `<package>/transports/rpc`. Existing `<package>/client` imports retain their default client and URL-first factory.
- 044f464: Use one Action status list, exported from `digital-objects/action-status`: `pending`, `active`, `completed`, `failed`, `cancelled` and the new `refused`. An exhaustive `switch` over the status needs a case for `refused`.

  `normalizeActionStatus` reads the words used before, such as `in_progress`, `running` and `approved`, and api.sb's. It keeps an approval apart from execution, and throws on a word it does not know. Stored rows are read and filtered this way without a migration.

  The Actions API in `ai-database/worker` still accepts `in_progress` and returns `active`. `GET /actions?status=` in `digital-objects` answers 400 for an unknown status instead of an empty list.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- a22e2fc: The placeholder generator no longer looks for keywords in UUIDs, which the memory provider gives
  to records. One that happened to contain `b2b` gave a record the description of a business product.
  Ids that you choose yourself are still searched. No action is needed.
- a327795: `RDBProviderAdapter` now works over a real RDB, and the providers agree on what an update does.

  - `RDBProviderAdapter.search()` finds records. It always came back empty on SQLite, because the
    adapter relied on a filter SQLite cannot run and dropped the error. Errors from RDB now reject.
  - `RDBProviderAdapter` records carry `createdAt` and `updatedAt`. `list()` sorts by any field and,
    like `search()` and `related()`, no longer stops at 100 rows. `list()` without `orderBy` is
    ordered by id.
  - **Behavior change:** natural language queries apply the time range the model asks for, to the time
    a record was created. They reject if the model returns an unreadable date, or if the provider
    does not store `createdAt`.
  - **Behavior change:** `update()` removes a field set to `undefined`, in every provider here. Use `null`
    to keep the field empty. For the Durable Object, `PATCH /data/:id` accepts the names in `remove`.
    Deploy the Durable Object before the clients that use it.
  - **Behavior change:** `update()` ignores a supplied `createdAt`, as `create()` already did.
  - **Behavior change:** `create()` rejects an id that exists on Postgres and ClickHouse, with
    `EntityAlreadyExistsError`, as the other providers do. Postgres kept the old record and returned
    the new data as if it were stored. ClickHouse replaced the record. Use `upsert()` to write either
    way. ClickHouse cannot claim an id safely: when several instances create one id at the same
    moment, all of them can be rejected while one record stays, or one can succeed and its record
    can still be lost. Postgres ids are unique across types. A custom `PgExecutor` must return the rows of
    `INSERT ... RETURNING`. `commitBatch()` still accepts ids that exist.
  - A failed `create()` or cascade no longer deletes a record that was there before, or its relations.
    It removes only records it can prove it created, and the error names any that it leaves. Providers
    can implement `undoCreate()` to give that proof. Without it, as with `RDBProviderAdapter`, records
    with an id the caller chose are left. The Durable Object has a new route for it, so deploy it
    before its clients. Undo of a create also removes what others have changed in that record since.
  - ClickHouse and Postgres creation times have six random digits after the milliseconds.
  - `related()` and `vectorSearch()` work on ClickHouse. The query had a syntax error.
  - `POST /events/rebuild` leaves out fields that an update removed. It does not enforce the stored
    schema, because the history may be older, and lists violations in `schemaErrors`.
  - A failed `create()` or cascade restores the records it had updated without leaving null fields.
  - The memory provider applies `limit` and `offset` of a search to the matches.

- ba4d60e: **Breaking:** `createWorkerProvider()` and `createBasicWorkerProvider()` throw when given a
  `namespace`. The option was documented as scoping operations but was ignored, so every provider of a
  service read and wrote the same data.

  **Action required** if you pass it: remove the option, and open the service for the namespace.
  `env.AI_DATABASE.open('name')` refuses any but the configured one. For several tenants, return
  `new DatabaseServiceCore({ namespace, authorize })` to each authenticated caller. Records that
  different namespaces wrote through one service were stored together, so check for mixed data if you
  relied on the option.

### Patch Changes

- d4fb951: Keep the durable adapter's TypeScript declarations independent of optional schema and Markdown parsers. Preserve the existing expanded document shape.

  Honor the per-database model and enabled settings during creates and cascades. Use resolved context for generated prompts and keep caller-supplied values intact.

- 8a9fd9c: Resolve related records in `$instructions` templates from the schema's declared relation instead of the shape of the ID. A plain ID such as `brand` now resolves like `brand-1`, including to any member of a union relation. A declared scalar keeps its value even when it matches a record, and a bare `{relation}` renders the record's ID instead of `[object Object]`.

  Template values are now inserted literally. A value that contains `$&` or `{braces}` no longer changes the surrounding instructions.

- Updated dependencies [64af629]
- Updated dependencies [2a8ca34]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [cc04d88]
- Updated dependencies [01782a8]
- Updated dependencies [43fe789]
- Updated dependencies [b786a06]
- Updated dependencies [eef4ee5]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [8c0eec4]
- Updated dependencies [98d60ca]
- Updated dependencies [e587d24]
- Updated dependencies [f9a5c0c]
- Updated dependencies [044f464]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [1db5b80]
  - ai-functions@2.6.0
  - digital-objects@1.2.0
  - @graphdl/core@0.5.0
  - @org.ai/types@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - @org.ai/types@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - @org.ai/types@2.4.0

## 2.3.0

### Minor Changes

- b7c7c57: Fold db-docs-rels primitive into ai-database (consolidate accidentally-scoped @primitives/db-docs-rels).

  The canonical Drizzle schema for the four-table docs+rels+search+events spine (Neon Postgres + pgvector, halfvec(1536) embeddings, HNSW cosine index, plus the parametric `createMigrationSql()` migration builder and the `halfvec` / `tsvector` Drizzle custom-type factories) now lives inside `ai-database` under `src/docs-rels/`.

  Import via the subpath:

  ```ts
  import {
    createDocsRelsSchema,
    createMigrationSql,
    halfvec,
    tsvector,
    DEFAULT_EMBEDDING_DIM,
  } from 'ai-database/docs-rels'
  ```

  `drizzle-orm` is added as an OPTIONAL peer dependency on `ai-database` — it is only required when consumers actually import from the `docs-rels` subpath. Existing ai-database consumers that never touch docs-rels are unaffected.

  The standalone `@primitives/db-docs-rels` package is removed — it was accidentally scoped under `@primitives/`, an npm scope we do not own, and was always intended to live alongside ai-database's other persistence primitives.

### Patch Changes

- Updated dependencies [9e2779a]
- Updated dependencies [aff0c81]
  - ai-functions@2.3.0
  - @graphdl/core@0.4.0
  - @org.ai/types@2.3.0

## 2.1.3

### Patch Changes

- Documentation and testing improvements

  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

- Updated dependencies
  - ai-functions@2.1.3

## 2.1.1

### Patch Changes

- 6beb531: Add TDD RED phase tests for type system unification

  - ai-functions: Add tests for AIFunction<Output, Input> generic order flip
  - ai-workflows: Add tests for EventHandler<TOutput, TInput> order and OnProxy/EveryProxy autocomplete
  - ai-database: Existing package - no changes in this release
  - @org.ai/types: New shared types package with failing tests for RED phase

  These tests document the expected behavior for the GREEN phase implementation where generic type parameters will be reordered to put Output first (matching Promise<T> convention).

- Updated dependencies [6beb531]
  - ai-functions@2.1.1

## 2.1.0

### Minor Changes

- **Natural Language Query Execution**: Wire up tagged template literal handler (`db.Lead\`query\``) and `db.ask()`method for natural language database queries. Supports AI-powered query generation via`setNLQueryGenerator()` with fallback to keyword search.

- **Schema Input Validation**: Comprehensive validation for entity names, field names, field types, and operator syntax. Prevents SQL injection, XSS, and provides helpful error messages. Throws `SchemaValidationError` with error codes and paths for programmatic handling.

### Patch Changes

- Fixed TypeScript build error in parse.ts operator validation

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-functions@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2

## 2.0.1

### Patch Changes

- fixed dependencies
- Updated dependencies
  - ai-functions@2.0.1
