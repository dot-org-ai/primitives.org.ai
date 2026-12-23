# ai-database

## 2.6.0

### Minor Changes

- 38a1ab5: `await author.posts` returns the posts that point at the author when the schema says `author: 'Author.posts'`. It returned an empty array. Lists such as `tags: ['Tag.posts']` work too: `await tag.posts` returns every post with the tag. If several fields name the same back reference, such as `author: 'Author.posts'` and `editor: 'Author.posts'`, it holds the records of all of them, each once.

  **Behavior change:** code that reads a back reference now gets records where it got none, and reads them from the provider. For a list, that is every record of the other type, read once and held in memory.

  The read of a back reference starts when you await it, or call `then()`, `catch()` or `finally()`. It started as soon as the field was touched, so `{ ...author }` read every back reference. The value is still an instance of `Promise`, but not a native one: `util.types.isPromise()` returns false, and `structuredClone()` makes an empty object of it where it threw.

- efcabe5: `<~` references now work as the README describes:

  - **Behavior change:** a union such as `'<~Occupation|Role'` searches its types in order and takes the first type with a match above the threshold. It took the best score of all types. A list, `['<~Occupation|Role']`, still takes every match, best first.
  - **Behavior change:** with a provider that has no semantic search, `<~` links a record if its `name`, `title` or `label` is equal to the hint. If its type declares none of these as text, any text field that it declares counts. Case and space around the text do not matter, and thresholds do not apply. It always left the field empty, and still does if nothing is equal or there is no hint. So a hint with an email address or a code does not find a record of a type that has a name.
  - A list with several hints, such as `skillsHint: ['cooking', 'driving']`, searches for each of them. `create()` threw a `TypeError`.

  `createEntityOperations()` now resolves `<~` in the same way as `DB()`. **Behavior change:** without a hint or a prompt (or, without semantic search, without a hint) it leaves the field empty, where it searched for the text of the record's other fields. It stores the same metadata as `DB()`: `$searchedTypes` and `$textFallback` are gone, a union list has `$matchedTypes` and `$scores`, and only a union has `$matchedType` and `$score`. A search that fails on a list now rejects.

- cfd423f: `update()`, `upsert()`, `set()`, `create()` and `draft()` now accept a changed copy of a record that was read, such as `db.Job.update(id, { ...job, title: 'New' })`. Until now this replaced the ids of its references with `{}`, also of those that did not change, so that reading them failed. The ids were lost.

  - A reference, or a whole record such as `await job.team`, is stored as its id. Fields of that other record are not saved. To change it, update it itself.
  - Relations that are only loaded, such as `['<-Job.team']`, are left out.
  - **Behavior change:** an empty object in place of a reference is refused, because it has no id. `{ ...job.team }` gives one. Pass `job.team`, or `{ ...(await job.team) }`.

  This does not repair stored records. To find damaged ones, look for relation fields that hold an object in place of an id, or a list with such objects. In this version, such a field reads as `null`, and awaiting such a list throws a `ValidationError`. The ids of `~>` fields, and of `->` lists, can still be in their relations: `related(type, id, field)` of the provider gives them as they were when the record was created. With the Durable Object, the `previousData` of the update event that damaged the record has all of them. To repair a record, update the field with the id: `db.Job.update(id, { team: teamId })`.

- 3067949: One record with data nested more than 1,000 levels deep no longer breaks these parts of `DatabaseDO` for its type. SQLite cannot read such JSON, so they failed for all records of the type:

  - filters on a field, and sorts by one
  - `@unique`, when a record is created or changed and when a schema is set over existing records

  The object now does this work itself in that case, with the same results, and `@unique` holds for the deep record too. It then reads the records of the type one by one. Such records are stored as before. SQL of your own in `POST /schema/migrate` still fails if it uses a JSON function on such a record.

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
  results to `limit` first, and so returned too few records, or none on a later page.
- 93c6b60: **Behavior change:** `DatabaseDO` sorts and compares as the memory, PostgreSQL and ClickHouse providers do.

  - Records without the `orderBy` field, or with `null` in it, come last. They came first. With `order: 'desc'` they come first, not last.
  - `true` no longer equals `1`, and `false` no longer equals `0`, in `where`. `$gt`, `$gte`, `$lt` and `$lte` skip booleans. If records hold `1` or `0` for a flag, query for that number.
  - A `where` with more conditions than one query can hold is refused with status 400, not 500. About 48 fit, as before. For several values of one field, use `$in`.

  A list that continues with `offset` from a page read before the upgrade can skip or repeat records if it sorts by a field that some records lack.

- f1402ec: **Behavior change:** with a provider that has no semantic search, a `~>` reference now links an existing record if its `name`, `title` or `label` is equal to the hint. If its type declares none of these as text, any text field that it declares counts. Case and space around the text do not matter. It always created a record.

  It still creates one if nothing is equal, or if there is no hint. So a hint with an email address or a code does not find a record of a type that has a name: look it up and pass its id. Thresholds do not apply. To get a new record every time, use `->`.

  Each hint now costs at least one `search()` per type, which scans the type. With the RDB adapter, one `create()` reads each type once for all its hints.

- 50d96b6: If several hints of a `~>` list find the same record, the list has its id once, in the place of the first. It was there once for each hint. So the list can be shorter than the list of hints: do not match the two by position. `onResolved` is called once for the record. Stored lists stay as they are.
- d86cddb: With generation off, a record that an optional or a list `~>` reference creates now gets placeholder text for its prompt fields too, such as `about: 'What is it about?'`. They were left out, although records that other references create had them. `$placeholderFields` lists them. The placeholder text of the other fields can differ from before.
- 9d2843c: If several records match an optional or a list `~>` reference equally well, the first one is used, and the first type of a union comes first. The last one was used. A required `~>` reference already used the first.
- 56f27f6: `stats().concurrency` of the memory provider counts the event handlers that `emit()` and writes run, or that wait for a slot. It counted only those of `replayEvents()`.

  The README now says that the limit of 10 seconds for handlers over RPC is per event. A `create()` emits two, so slow handlers can delay it by about 20 seconds.

- c468648: `/search/hybrid` of `DatabaseDO` refuses an `ftsWeight`, `semanticWeight` or `rrfK` that is not a number, zero or more, with status 400. It computed scores with whatever it got. Send numbers, not text such as `"0.7"`.

  The pages about queries now list the operators that each provider supports. They named many that no provider has, such as `$contains`, `$exists`, `$or` and `$rel`.

- 2d9b631: `orderBy` sorts `Infinity` and `-Infinity` as a missing value in `MemoryProvider` too: last, or first when descending. The databases did so already, because JSON has no `Infinity` and stores it as null. To sort such a value first or last, store a large or a small finite number.
- 122909e: A migration refuses steps that lose data or do nothing, before it changes a record. The result has the reason in `errors`.

  - `renameField` with the same old and new name. It deleted the field from every record.
  - `renameField` to `$id`, `$type`, `createdAt` or `updatedAt`, which the provider sets itself. The value was lost. With the RDB adapter, also to `id`, `type`, `_created_at` or `_updated_at`, which are columns of its own.
  - `renameField` or `removeField` of `$id`, `$type`, `createdAt` or `updatedAt`, and `changeType` of `$id` or `$type`.
  - A `transform` that returns a promise. `changeType` stored `{}` for every value, and `transformData` changed nothing. Load what the transform needs before you run the migration.

  Migrations that already ran are not checked, so they do not stop later ones.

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

- 2371dbb: Without semantic search, `create()` over the RDB adapter reads each type that `~>` and `<~` look in once, and again only after it updates a record of that type. It used to read the whole type for every hint, and again for every 1,000 results. The records of the type stay in memory until the `create()` ends. A hint finds what the same `create()` has made, but not what others write to the type after it was read. A long `create()` can therefore make a duplicate of a record that another caller has just added, or link one that has been deleted or renamed.

  A provider of your own whose `search()` reads the whole type can set `searchReadsAll: true` to get the same. Its `list()` without a limit must then return every record of the type.

- 9f17f52: `createEntityOperations()` now finds and creates the records of `->` and `~>` references in the same way as `DB()`. **Behavior changes** for its callers:

  - A record that a `~>` reference finds is no longer changed. `$matchedType` and `$similarity` were written to it. The new record gets `<field>$matched: true`.
  - `draft()` followed by `resolve()` calls the model for the references. They got placeholder text, even with generation on. `resolve()` also returns `$type`.
  - The model gets the prompt of the field, such as `Who wrote it?`. It got a text that `draft()` made up. A hint still reaches it with the other fields of the record.
  - With generation off, the created record gets `0` for a required number and `false` for a required boolean, and nothing for an optional string. A `<-` field of it no longer stores the id of the new record.

  With `DB()` as well, a list field of such a record, such as `tags: ['string']`, gets a list as its placeholder with generation off. It got a string.

- 4855345: **Behavior change:** the migration steps `removeField` and `renameField` remove the old field from the records. They set it to `null`. So do `changeType` and `transformData` for a field whose new value is `undefined`.

  - The field is gone with `MemoryProvider`, with the PostgreSQL, ClickHouse, Durable Object and Worker providers, and with `createDBProviderAdapter()` over an `NSClient`. With `createDigitalObjectsProvider()` it is `undefined`.
  - It becomes `null`, as before, with a provider that ignores `undefined`, such as one that sends JSON.
  - Over an `NS` of an earlier version the migration stops with an error. Update the NS Worker and run it again.
  - If the value stays even then, the migration reports an error and the version does not move on.

  If a `create()` fails and is undone over such an `NS`, a field that it added to an existing record becomes `null`, and the error says that the record could not be restored.

  Each changed record is read once more to check. Records that an earlier migration set to `null` keep it. A `renameField` that runs again after a failure keeps the values that it had moved.

  `get()` of `createWorkerProvider()` returns `$type`, as `list()` and every other provider do.

- 4b52821: `create()` refuses required `->` references that form a cycle, such as `A: { b: '->B' }` with `B: { a: '->A' }`, if it would have to generate them. It throws a `ValidationError` that names the cycle, before it generates or stores anything. If only a list or a search leads to the cycle, it throws when it gets there and takes back what it stored.

  **Behavior change:** with generation off, this failed with "Maximum call stack size exceeded". With generation on, it stored about ten records, the last of them without fields. To create such a record, pass an existing one for the reference, or make one of the references optional.

  A chain of more than ten required references is now generated to its end. It stopped there, with a record without fields.

  There is no limit on the number of records. If each type requires two of the next, as in `A: { left: '->B', right: '->B' }`, the number doubles with every level: ten levels below the record you create are 2,046 more. With generation on, each can cost a model call. Make such references optional, or pass existing records.

- 396463e: `orderBy` no longer throws in `MemoryProvider` for a field whose value is a list or an object that holds a `BigInt`. It is sorted as text, with the `BigInt` as a number.
- a22376f: `orderBy` sorts the same in every provider of this package, as `DatabaseDO` does: numbers by value, then text by code point, then records whose field is missing or `null`. `true` and `false` count as 1 and 0. Descending is the reverse.

  **Behavior change:** lists that sort by a field with missing, `null` or mixed values come back in another order.

  - `MemoryProvider` left records with `null`, or with text among numbers, anywhere in the list.
  - `DurableProvider` put missing and `null` values first. It threw `unsupported_order` for a field that mixes types or holds objects, and now sorts it.
  - The RDB adapter had no fixed order for a field that mixes types.
  - `PostgresProvider` put `true` and `false` before all numbers. `ClickHouseProvider` sorted them as text.

  A list that continues with `offset` from a page read before the upgrade can skip or repeat records. `createDigitalObjectsProvider()` has the same order, through the new version of `digital-objects`.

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

- 0a595ce: `DB()` no longer stores the `$instructions` of a type on its records. It did so for each new record with a required reference, so a search for a word of the instructions found all of them. `resolve()` does not return `$instructions` any more either.

  Records that have it keep it, and nothing reads it. To remove it, update each record with `{ $instructions: undefined }`, for example in a `transformData` migration.

- 8dc5bf7: `DatabaseDO` stores schemas and migrations. `POST /schema` sets the schema,
  fills defaults into existing records, and takes the next version.
  `GET /schema`, `/schema/version`, `/schema/history` and `/schema/migrations`
  read them back. `POST /schema/diff` and `/schema/validate` check without
  changing anything. `POST /schema/migrate` runs a SQL migration.

  Once a schema is set, inserts and updates of its types are validated. A record
  that breaks the schema gets HTTP 400, and a repeated `@unique` value gets 409.
  A failed schema change or migration leaves nothing behind. Objects without a
  stored schema accept the same records as before.

- 93efbfd: Every provider now says when a record was created and changed, so natural language queries with a time range work on all of them.

  **Behavior change:**

  - `create()` and `update()` of `createDurableProvider` and `createDigitalObjectsProvider` store `createdAt` and `updatedAt` in the record, as the other providers do. They replace fields of those names that `create()` gets, and `update()` keeps `createdAt`. If you keep your own dates there, store them under another name. `mutate()` of the durable provider still writes exactly what it gets.
  - `commitBatch()` of the PostgreSQL and ClickHouse providers adds both fields to records that do not have them.
  - A natural language query with a time range rejects if any record it would check has no `createdAt`. It left such records out. The error names up to five of them. To repair a record that has none, pass it to `update()`: `update(type, id, { createdAt })`. `update()` still ignores it for a record that has one.

- d0d8f38: `/traverse` of `DatabaseDO` follows the `direction` that it gets, whichever of `from_id`, `to_id` and `id` names the start, and with or without a `relation`.

  **Behavior change:** these requests return other records than before:

  - `from_id` with `direction=in` returns the incoming records. It returned the outgoing ones, or none with a `relation`.
  - `from_id` or `to_id` with `direction=both` returns both. It returned one side.
  - `to_id` with `direction=out` returns the outgoing records. It returned the incoming ones.
  - `to_id` without a `relation`, and `id` with `direction=in` or `direction=out`, returned nothing.

  Requests without a `direction` that have `from_id`, or `to_id` and a `relation`, return what they did.

- 69a223f: `DatabaseDO` failed with status 500 when `/traverse` or `/traverse/filter` found more than 100 related records. It now returns all of them. `/traverse` also refuses a `direction` other than `in`, `out` or `both` with status 400. Before, it followed outgoing relationships, or incoming ones if only `to_id` was given.
- e160316: **Behavior change:** records that a `create()` or a transaction makes along the way without an id, for example for `~>` or nested data, now get a UUID from `ai-database`, as the main record did. A provider of your own must store the id that it is given. One that accepts only its own ids, such as numbers, now fails for these records too.

  If a `create()` or a transaction fails, the undo now also covers the write that failed. A provider can store a write and still report an error, for example on a timeout, or when an `NS` of an earlier version cannot remove a field. Such a write used to stay, and the error did not mention it.

  - If the failed write stored nothing, nothing changes. What it stored on records that the `create()` made itself is taken back.
  - On other records, and on a record with an id that you chose, the undo cannot tell the failed write from the same write by another caller. So it leaves it and names it after `Could not undo:`. `DurableProvider` cannot look up relations outside a snapshot, so a failed relation between existing records is always named there.
  - A write that reaches the store only after the undo, for example after a timeout, stays and is not named.

- bd7cdcc: If a provider of your own returns another `$id` than it was given, even only in another spelling, the undo of a failed `create()` leaves that record, and names it by the returned `$id` after `Could not undo:`. The undo cannot tell whether your provider made the record or had it before. Until now the record stayed too, but the error did not name it. To have such records removed, store them under the given id.

  - The undo also leaves and names changes to such a record, and its relations to records that the `create()` did not make.
  - If your provider stores a record under an id of its own and then reports an error, nobody knows that id. The record stays and is not named.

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

- Updated dependencies [ae7d428]
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [cc04d88]
- Updated dependencies [e5cb12d]
- Updated dependencies [01782a8]
- Updated dependencies [e3d7b90]
- Updated dependencies [43fe789]
- Updated dependencies [7e2f778]
- Updated dependencies [97d8ad8]
- Updated dependencies [b786a06]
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
- Updated dependencies [98d60ca]
- Updated dependencies [48226db]
- Updated dependencies [e587d24]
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
- Updated dependencies [4002b59]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [42f1346]
- Updated dependencies [0668de3]
- Updated dependencies [4c44614]
- Updated dependencies [c8f9fc1]
- Updated dependencies [a1febeb]
- Updated dependencies [59fcb3b]
- Updated dependencies [5107379]
- Updated dependencies [e9da03f]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [ccb9d2f]
- Updated dependencies [a752638]
- Updated dependencies [98bfc10]
- Updated dependencies [7cd5b8d]
- Updated dependencies [6484890]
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
  - digital-objects@1.2.0
  - ai-functions@2.6.0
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
