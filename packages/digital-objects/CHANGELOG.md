# Changelog

## 1.3.0

### Minor Changes

- 4f6bba4: **Breaking:** `bind()` of a `DO()` definition returns a copy that keeps its records in that storage only. It returned the definition itself, which used the storage that was bound last. Several Durable Objects of one isolate share a definition in a module, so this could go wrong:

  - With `ctx.storage` of a Durable Object, the first object failed with "Cannot perform I/O on behalf of a different Durable Object" as soon as a second one had started.
  - With a storage that keeps records in memory, one object read and changed the records of the other.

  Use what `bind()` returns:

  ```ts
  this.startups = Startup.bind(storage)
  this.startups.create('acme', { name: 'Acme' })
  ```

  Code that uses the definition itself after `bind()` still works while there is only one storage. This also works after that object restarts, unless its `$bound` was lost: after `deleteAll()`, or if the constructor failed for another reason. The definition itself then throws. What `bind()` returns always works. After the definition is bound to a second storage, `create()`, `get()`, `put()`, `delete()`, `instances()` and `ready()` of the definition itself throw, also if you bind it again before each use.

  To recognise an object after a restart, `bind()` stores a random ID under the key `$bound`. Do not copy that entry to another object. The `$` of an event handler or a migration also stays with its own storage. Records that you made before `bind()` stay in memory, and the definition does not show them after it. This is as before.

  - What `bind()` returns is a copy, so assignments such as `Startup.$version = 5` after `bind()` do not reach it.
  - What `bind()` returns can be called to extend it, as what `DO()` returns. The extension has no storage until you bind it too.
  - A subclass of `DigitalObjectDefinition` with `#private` fields does not work with `bind()`, because the copy does not have them.
  - Test suites that bind one definition of a module to a new storage for each test must use what `bind()` returns.

- f4ce9bc: - The result of `restoreSnapshot()` of `digital-objects` has `newerVersion` if a newer version made the snapshot. Without `strict`, the counts looked like a full restore.
  - A `StateMachineDurableObject` of `ai-workflows` refuses a stored state with the mark of a later form, and writes nothing. This is for later releases: what is stored now has no mark and does not change. Versions before this one do not know the mark: once a later release has stored a state in a later form, they start the machine again and overwrite that state.
- 2bf251b: Security: a very long run of blanks no longer keeps the processor busy for many seconds in a script given to `evaluate()`, in a label in a chart given to `fromMermaid()`, or before the sign or type in a field of a digital object, as in `The age (number)`. A description with a dozen `|`, several blanks between them, and then a comma could take minutes. The results do not change.
- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

- 5e169b0: **Breaking:** a negative `limit` or `offset` throws a `ValidationError` in every provider, as in ai-database. With `NS`, a negative `limit` gave every record, also above the highest limit. The memory provider left out records at the end, and with a negative `offset` it started from there.

  The adapter for ai-database refuses the same in `list()` and `search()`, also without an `orderBy` and with `fields`. There, `offset: -1` gave the last record, `NaN` none and `1.5` a wrong page.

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

- c803ffd: **Breaking:** `DO()` of `digital-objects` waits for each async migration before it starts the next one and records its version. It recorded the version at once, so a migration that failed later counted as done and never ran again. If that happened to you, run the migration again yourself.

  - `bind()` still returns at once. With an async migration, wait for the new `ready()` before you use the object. It rejects if a migration fails. Without an async migration, nothing else changes: they are done when `bind()` returns, and it throws if one fails.
  - The first migration that fails stops the others. The version of each finished one is recorded, also if none is async, so the next start goes on with the one that failed, and does not repeat those before it.
  - A second start with the same `DOStorage` object waits for the migrations of the first, and does not run them again. If they fail, it fails too. With two adapters for one `ctx.storage`, each runs the migrations, so make one adapter for each instance of the Durable Object.
  - A migration does not run in a transaction. If it fails or the object crashes, what it wrote until then can stay, and the next start runs it again from its beginning. Write migrations so that this is safe.
  - There is no time limit. While a migration does not end, `ready()` waits and no version is recorded.

- 1ee2a05: `where`, `orderBy` and `order` now work in `listActions()`, `related()` and `edges()`, in the memory provider, `NS` and `NSClient`. The types had them, and they were ignored, so that you got every record. `NSClient` also sends every status of `listActions({ status: [...] })`, not only the first, and `limit: 0`. An empty list of statuses finds nothing. Update the NS Worker first: an older one ignores the order and all statuses but the first. It also applies the limit before `where`, so a new client that gives both gets too few records.

  **Breaking:** the types `SemanticSearchOptions` and `HybridSearchOptions` are gone. No method took them.

- 9626891: **Breaking:** the memory provider, `NS` and `NSClient` refuse the same options of a list with a `ValidationError`. An `orderBy` that is not a plain name, such as `a.b`, threw in `NS` but had no effect in memory. A `limit` or `offset` that is no whole number, such as `2.5` or `NaN`, gave `SQLITE_MISMATCH` or a wrong part of the list. `null`, and a number as text such as `'10'` from a query string, worked and are refused now: leave the option out, or convert it with `Number()`. `limit: Infinity` still stands for the highest limit, now also through `NSClient`. Over HTTP, a `limit` such as `10abc` gets status 400 and is no longer read as 10.
- c08769b: **Breaking:** `related(type, id, relation)` of `createDBProviderAdapter()` works as on every other provider of ai-database: `type` is the type of the record with this `id`, and the result has every record that it has the relation to, of any type. It took `type` as the type of the results and also followed a relation backwards, so a relation list of a `DB()` on `createDigitalObjectsProvider()` was empty unless both types were the same. Pass the type of the source, and filter by `$type` if you need one type only.

  `unrelate()` of the memory provider of ai-database also deletes a relation if you name the wrong type of a union, as the other providers do. `hasRelation()` already found such a relation.

- 883c48d: Hosts change nothing: no bindings, migrations or variables.

  **A restore says what it skipped.** `importJSONL()`, `importFromR2()` and `restoreSnapshot()` skip
  records of a type that this version does not know, such as those of a newer version. Until now they
  did not say so. The result now has `skipped`, for example `{ later: 2 }`. It is absent if nothing was
  skipped.

  With the new option `strict: true`, they refuse such a backup before they write anything, and name the
  line or the snapshot. They then also check first that each record has the fields that it needs, such as
  the noun of a thing. `importJSONL()` checks that each line is valid, and `restoreSnapshot()` that no
  newer version made the snapshot. An import of a stream holds its lines in memory, and stops reading at
  the first bad one. The provider can still refuse a record later, for example because it is too large.
  Then the records before it stay.

  An unknown field of a snapshot counts its records if it is a list, and one if it is an object. A name
  of more than 200 characters is cut. A snapshot without one of its four lists is now always refused
  before anything is written. Until now the restore stopped halfway.

  `restoreSnapshot()` now returns the numbers of nouns, verbs, things and actions, as `importJSONL()`
  does. `replayWAL()` still stops at an entry of an unknown type.

- efe8c41: `setProvider()` warns once in the console when it gets a second store after the first one was used. It sets one store for the whole process, so data of one customer can then go to the store of another. The warning names the safe form: `DB(schema, { provider })`, or `Noun(name, definition, { provider })`.

  - A Durable Object that restarts also causes the warning, because its new store looks like another one.
  - To replace the store on purpose, such as in a test, call `setProvider(null)` first. This is new in `digital-objects`.
  - A second store that is set before the first was used gives no warning, although calls that overlap can mix then too.

- eb479ad: `NSClient` throws the new `UnsupportedError` (`code: 'UNSUPPORTED'`) from `put()` and `exportPage()` if the NS Worker is too old for them. It was a `ServerError` with the code `SERVER_ERROR`, like any other failure. `UnsupportedError` extends `ServerError` and has the same message and status. It tells that nothing has changed, so that a caller can safely store the thing in another way.

  For `put()`, only the answer that NS gives for an unknown route counts. For `exportPage()`, any answer with the status 404 counts, also one because `baseUrl` is wrong.

  **Breaking:** `NSClient` refuses the ids and names `.` and `..` with a `ValidationError`, before it sends anything, because an address cannot have them. `create()` stored such a thing, but nothing could read, change or delete it by its ID. `put()` said that the NS Worker is too old.

### Patch Changes

- 9e74328: Documentation: `setProvider()` sets one store for the whole process, and the last call wins. If you call it for each request, or in the constructor of a Durable Object as the README of `ai-database` showed, records can go to the store of another customer. Pass the store to `DB(schema, { provider })` or `Noun(name, definition, { provider })` instead. `setProviderFactory()` does not separate customers either, because it gets no context. Nothing changes in what these functions do.
- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- Updated dependencies [b4d8f2b]
- Updated dependencies [16bb338]
- Updated dependencies [1f33c19]
- Updated dependencies [c0667d9]
- Updated dependencies [df65609]
- Updated dependencies [f2a9d3d]
- Updated dependencies [e8d2db4]
  - @org.ai/types@2.7.0

## 1.2.0

### Minor Changes

- ae7d428: The ai-database adapter returns every record when the call has no limit, as ai-database expects.
  Before, `list()`, `search()` and `related()` gave the first 100 without a warning, and `unrelate()`
  removed only the first 100 copies of a relation. **Set a `limit` where you relied on the 100.**

  - Update the NS Worker before the client. With an older NS, `list()` and `search()` without a limit or an order stop with an error. **`search()` with a `limit` or `orderBy` can leave out matches without an error**, and ignores the order, because an older NS does not know these options. `related()` stops with an error once it gets 100 records or more, because an older NS ignores the new `offset`.
  - Without a limit, `related()` and every call with `orderBy` read page by page from an offset. If a
    record is deleted during the read, they can skip another.
  - `related()` and `edges()` take an `offset`, on every provider. `NS` returns both in the order in
    which the edges were made.
  - `unrelate()` of `DigitalObjectsService` removes every copy of the relation. Before, it removed
    one, so the things could stay related.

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
- 97d8ad8: **Backups made before this release can be incomplete.** `exportJSONL()`, `exportToR2()` and
  `createSnapshot()` kept only the first 100 things of each noun and the first 100 actions, and left
  out things whose noun was not defined. They gave no error. Make new backups after you update.

  They now hold every record that stays from the start of the export to its end. What is written
  meanwhile may be missing, so stop the writes if the parts must agree.

  - Update the NS Worker before a client exports from it. An older NS refuses with an error.
  - `exportLines()` gives the export one line at a time, for data that does not fit in memory.
    `importJSONL()` accepts it.
  - `exportPage()` is new on the memory provider, `NS`, `NSClient` and `DigitalObjectsService`. It is
    optional for providers of your own. If you implement `DigitalObjectsAPI`, add it.
  - `replayWAL()` and `compactWAL()` handle more than 1,000 entries. Before, they ignored the rest.
  - `NS` keeps action data that is `false`, `0` or an empty string. Before, it was lost.
  - `exportPage()` refuses any kind but `things` and `actions`.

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

- e73d76a: `edges(id, verb, 'both')` and `related(id, verb, 'both')` on `NS` return only edges with that verb.
  Before, they also returned every outgoing edge with another verb. `related()` of the ai-database
  adapter uses this direction, so it could return records of another relation. Update the NS Worker.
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

- 62b6d20: `unrelate()` of `DigitalObjectsService` and of the ai-database adapter removes only relations whose
  subject, verb and object are exactly the ones given. Before, an empty or missing value meant "any",
  so `unrelate('', 'likes', 'b1')` could remove the likes of everybody. An empty string now means the
  empty id. `undefined`, `null` and other values that are not strings are refused with a
  `ValidationError`, and nothing is deleted. `hasRelation()` of the adapter follows the same rule.
- 863b625: `find()` returns every match. Before, it gave the first 100 without a warning. **Use `list()` with
  `where` and a `limit` where you relied on the 100.** Update the NS Worker before its clients:
  `NSClient.find()`, and `list()` and `search()` of the ai-database adapter without a limit, now need
  `GET /export/things`, and stop with an error if the NS does not have it.

  - `find()` of `NS` refuses an answer of more than about 12 MB with a `ValidationError`. `NSClient`
    reads pages and has no such limit.
  - `exportPage('things', after, filter)` takes a `noun`, a `where` and a `query`.
  - `search()` of the ai-database adapter looks only in the given `fields`. Before, it ignored them.
    For this it reads every record of the type that meets `where`.
  - `list()` and `search()` of the adapter, without a limit or an order, no longer skip a record when
    another is deleted during the read.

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

- 48226db: `importJSONL()` throws a `ValidationError` with the number of the line, such as `Line 2 is not a
record`, for a line that is valid JSON but holds no record, such as `null`. Until now that was a `TypeError`
  without a line number, and lines such as `1` or `[]` were skipped. What came before that line is
  imported, as before. A line of an unknown type is still skipped.

  A stream of lines can hold `Buffer`s, whose content is then read as text.

- e587d24: Use `digital-tools/client/core` or `digital-objects/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `./transports/rpc`. Existing `./client` imports retain their default client and URL-first factory.
- 2ff0609: The Worker of `digital-objects` no longer asks for the R2 bucket `digital-objects-storage`. It never
  used the `STORAGE` binding, and a deployment failed if the bucket did not exist. `STORAGE` is also
  gone from the `Env` type. If your own Worker uses such a bucket for snapshots, declare the binding
  in your own `Env`. Existing buckets and their contents stay.
- 57e1923: **Deploy the Worker that hosts `NS` before the Workers that call it through `NSClient`.** With an
  earlier `NS`, an `update()` or `updateMany()` that sets a field to `undefined` now throws a
  `ServerError` with status 501 that says to update the NS Worker. By then the `NS` has stored the
  rest of the update, and in a batch the other updates too. Until now the call reported success and
  the field kept its value. An `ai-database` migration that removes or renames a field over such an
  `NS` therefore fails, where it used to set the field to `null`. Run it again after the update of the
  NS Worker, and it finishes, `renameField` too: the records that it reached before then have the value
  under both names, and the second run removes the old one. Do not write to the new field in between,
  because the second run copies the old value over it.

  Over such an `NS`, `replayWAL()` through `NSClient` also stops with that error at an entry that
  removes a field, and the entries after it are not replayed. Run it again after the update, and it
  finishes. When `ai-database` undoes a creation that failed, it cannot remove a field that the
  creation added to an existing record. The error then says `Could not undo` and names the record, and
  the field becomes `null`.

  **Update every process that replays a WAL before those that append to it.** An earlier version
  ignores the names of the removed fields, and leaves the fields as they were.

  `NSClient.update()` and `updateMany()` now remove a field that is set to `undefined`, as `NS` and
  the memory provider do. `appendWAL()` keeps the names of such fields too, in `remove`, so
  `replayWAL()` removes them. Entries that are already in the log have lost those names.

- 5625e7f: Update the Worker that hosts `NS`. Until then the errors below stay.

  `search()` and `exportPage()` with a `query` now accept a query of any length on `NS`. A Durable
  Object refuses a `LIKE` pattern of more than 50 bytes, so a query of more than 48 bytes failed, over
  HTTP with status 500, as soon as there was a record. Letters with marks count as two bytes, and
  Chinese, Japanese and Korean characters as three.

  `NS` now finds what the memory provider finds. It ignored case only for the letters A to Z, so
  `ÉCOLE` did not find `École`. **Such searches can return more than before.** `%`, `_` and `\` still
  have no special meaning.

  `NS` reads no more rows than before. A search in many records with other characters than ASCII that
  finds few of them takes longer, because `NS` compares those itself and not in SQL.

- 51a7103: Update the Worker that hosts `NS`. Until then the failures below stay.

  **One thing with more than 1,000 nested levels no longer breaks the queries of its noun.** SQLite
  cannot read such JSON, so `list()`, `search()`, `find()` and `exportPage()` with a `where`, and
  `list()` with an `orderBy`, failed for every thing of the noun. `NS` now checks and sorts such things
  itself and gives the same answer as the memory provider. This includes things that are stored
  already. A sorted `list()` with an `offset` reads its rows twice, to look for such things.

  **Data can have as many levels as fit into a record.** From about 6,000 levels on, `NS` stored a
  record, but failed with status 500 for every answer over HTTP that held it, so it could not be backed
  up either. Such records can be read again. The exception is data that JavaScript cannot write as JSON
  without a stack overflow, such as thousands of levels in an object with a key like `'1'`. `NS`
  refuses it with a `ValidationError`, over HTTP with status 400, and stores nothing.

  `restoreSnapshot()`, `replayWAL()` and `importJSONL()` name the record in the error if the provider
  refuses it. A snapshot from one kind of storage can hold a record that is too large for another. The
  restore stops there, as before. Snapshots are stored without indentation, which makes them smaller.

  - A `where` can have any number of fields. More than 48 text or number fields failed until now.
  - A `where` or an `orderBy` can name a field of any length. A name of tens of thousands of
    characters failed.
  - `listActions()` accepts a list of more than 100 statuses, which can only be repeats.
  - Data that is too large for one record throws a `ValidationError` that says so, over HTTP with
    status 400 instead of 500. As before, nothing is stored, and a batch stores nothing at all. A
    Durable Object documents 8 MB for a row, and local development stops at about 2 MB.

- 044f464: Use one Action status list, exported from `digital-objects/action-status`: `pending`, `active`, `completed`, `failed`, `cancelled` and the new `refused`. An exhaustive `switch` over the status needs a case for `refused`.

  `normalizeActionStatus` reads the words used before, such as `in_progress`, `running` and `approved`, and api.sb's. It keeps an approval apart from execution, and throws on a word it does not know. Stored rows are read and filtered this way without a migration.

  The Actions API in `ai-database/worker` still accepts `in_progress` and returns `active`. `GET /actions?status=` in `digital-objects` answers 400 for an unknown status instead of an empty list.

- 4002b59: `orderBy` gives the same order in the memory provider, in `NS` and in ai-database: numbers, with
  `true` and `false` as 1 and 0, then text by code point, then things without the field or with
  `null` in it. `order: 'desc'` is the reverse.

  - `NS` gave things without the field first, and last with `desc`. Update the NS Worker to change
    this for its clients. If you read page by page with `orderBy` during the update, start again.
  - The memory provider had no fixed order for a field that mixes numbers and text.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- c8f9fc1: A thing cannot be stored with an empty id. `create()` and `put()` of the memory provider, `NS` and
  `DigitalObjectsService`, `POST /things`, and the import helpers throw a `ValidationError` (400 over
  HTTP). Before, `create()` stored it.

  Leave out the id of `create()` to get a new one. A thing that is already stored under an empty id
  can still be read, updated and deleted. An old snapshot, JSONL file or WAL that holds one stops with
  this error when it is imported, so give that thing an id first.

- 59fcb3b: `related(id, verb, direction, { limit })` returns up to `limit` things, at most 1,000. Before, it
  followed only the first 100 edges, so it never returned more than 100.

  `NSClient.related()` and `NSClient.edges()` take the same options and send the limit to NS. The HTTP
  routes `/related/:id` and `/edges/:id` read it from `limit`. Update the NS Worker before the
  client: an older one ignores the limit and returns up to 100. `DigitalObjectsService.related()`
  takes the options too.

- 5107379: - `restoreSnapshot()`, `replayWAL()` and `importJSONL()` report the real cause, with the record, also
  if the provider fails with a timeout or another `DOMException`, or with a frozen error. You
  normally get the original error with a new message. If its message cannot change, you get a copy of
  the same type, and the original is its `cause`.
  - `importJSONL()` names the line that is not valid JSON, and no longer quotes its content. It skips
    empty lines, and counts them.
  - `appendWAL()` and `NSClient` throw a `ValidationError` for data that is nested too deeply to be
    written as JSON, instead of a `RangeError`. As before, nothing is stored or sent.
- e9da03f: `DigitalObjectsService` has `getNoun()`, `getVerb()`, `listNouns()`, `listVerbs()` and
  `deleteAction()`. Helpers that take a provider, such as `createDBProviderAdapter()`,
  `exportJSONL()`, `createSnapshot()` and `createDigitalObjectsAdapter()` in `ai-workflows`, call them
  and failed over RPC. `DigitalObjectsAPI` lists them too, so a client of your own that implements
  that type must add them.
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

- ccb9d2f: `search()` applies `orderBy`, `order` and `offset`, which it ignored, and takes a new option `noun`.
  All are applied before the limit, on the memory provider, `NS`, `NSClient` and
  `DigitalObjectsService`.

  `search()` of the ai-database adapter uses `noun`. Before, it filtered by type after the limit, so
  matches of other types could leave too few results, or none. Update the NS Worker before the
  client: an older one ignores these options, so results can again be too few and in another order.

  `NS` answers an `orderBy` that is no field name with status 400 instead of 500, for lists and
  searches.

- a752638: `search()` applies `where`, before the limit. The memory provider, `NS`, `NSClient`,
  `DigitalObjectsService` and the ai-database adapter ignored it and returned every match of the
  query. It has the same rules as in `list()`: values are compared with their types, and an invalid
  field name is refused.

  `GET /search` reads it from `where.<field>` parameters. Update the NS Worker before the
  client: an older one ignores them. The client then filters the answer itself, so nothing wrong is
  returned, but there can be fewer things than the limit allows.

- 7cd5b8d: **A Durable Object without SQLite now refuses what is too large before it answers.** This concerns
  classes that were created with `new_classes`, where a value has at most 128 KiB and a key 2 KiB. Such
  an object does not check a write within a transaction itself. State machines, tasks and everything
  else that uses `putAll()` throw `The stored entry
"…" would be too large, so nothing was changed`.

  In such an object, each write of a state machine, and each call of `putAll()`, costs
  one more delete operation. In one with SQLite it costs nothing. The check uses the key `"\u007f"`, one
  control character. Do not store anything under that key.

  If you call `putEntries()` yourself, pass the storage as the third argument to get this check.

- 6484890: `createSnapshot()` with `timestamp: true` throws a `DigitalObjectsError` with the code
  `SNAPSHOT_NOT_STORED` if the bucket refuses 10 keys in a row.
- 044ec6a: `NS` stores the `frame`, `source` and `canonical` of a verb. Before, `getVerb()` lost them when the
  object restarted, and `listVerbs()` never had them.

  **Update the NS Worker first, then define your verbs again** if they have a frame, a source or the
  canonical flag: what an earlier version did not store cannot be recovered. Existing objects get
  three new columns when they start. You need no migration in your Wrangler configuration, and an
  earlier version can still use the object, but does not keep these fields.

  - The `/verbs` route accepts these fields, and `reverseAt` and `reverseIn`. It refuses wrong values.
    An NS of an earlier version drops them without an error.
  - Snapshots, `exportJSONL()` and the WAL keep the whole verb. Before, a restore lost these fields
    and `reverseIn`.
  - `defineVerb()` uses the `reverseAt` that you give. Before, it always derived one.
  - `NS` leaves out the absent fields of nouns and verbs. Before, it gave `null`, and a restore through
    `NSClient` was then refused. Backups that hold `null` can be restored now.

- 48ac640: `unrelate()` with an empty id no longer misses its relation when another action is deleted
  meanwhile, and it no longer keeps every action in memory. With an empty id, `unrelate()` and the
  `hasRelation()` of the ai-database adapter read all actions with `exportPage()`, so update the NS
  Worker before a client that calls either through `NSClient`. An older Worker answers with an error.

  A provider of your own without `exportPage()` gets an error in two cases that lost records without a
  warning before: when records move while `unrelate()` with an empty id reads them, and when an export
  or a snapshot reads from a provider that gives only one record per page.

- 73342ed: **Log deleted actions, or a replay brings them back.** The WAL had no entry for them, so
  `deleteAction()` and `unrelate()` since the last snapshot were undone. Append one of the new entries
  after each: `deleteAction` with the ID and the content of the action, or `unrelate` with the subject,
  verb and object.

  **Update every Worker that replays the WAL before one logs the new entries.** Earlier versions skip
  them without an error, and the deleted actions come back.

  - `replayWAL()` stops at an entry of a type that it does not know, with the code
    `UNKNOWN_WAL_ENTRY`. Before, it skipped the entry and counted it as replayed.
  - Restored actions have new IDs. If a replay cannot tell which action was deleted, it leaves it and
    reports the entry in a `ReplayGapError`. To avoid this, give `perform` entries an `id`, and make a
    new snapshot after you restore, before you write.

- 6b84503: - `replayWAL()` no longer brings an action back if its `deleteAction` entry comes before its
  `perform` entry.
  - A replay that deletes many of many equal relations reads them once, not once for each deletion.
  - Snapshots that one process makes in one millisecond get different timestamps. With
    `timestamp: true`, this also holds for several processes.
  - `replayWAL()` and `compactWAL()` refuse a bare timestamp that two stored snapshots with different
    contents have. Pass the result of `createSnapshot()` instead: it always names the right one.
- ba3156f: **The WAL could lose entries.** Two entries with the same millisecond had the same key, so the second
  replaced the first. An entry from a clock that was behind could be skipped by a replay, or deleted by
  `compactWAL()` before a snapshot held it. Update every Worker that appends, replays or compacts:
  one that is not updated can still lose entries in these ways. Then make a new snapshot.

  - Each entry has its own key, and entries sort in the order in which they were written, also across
    writers, restarts and clock changes. Entries of earlier versions are read with them.
  - Appends that one process starts in the same millisecond are replayed in the order of the calls,
    whichever reply of R2 comes first.
  - `appendWAL()` lists the WAL before it writes, so it usually costs two R2 Class A operations instead
    of one. A writer whose clock is behind needs one more list for each 1,000 later entries.
  - `createSnapshot()` records which entries it covers. **`compactWAL()` deletes only those.** Without a
    snapshot from this version it deletes nothing and returns 0. Before, `compactWAL(r2, namespace)`
    deleted everything, also what no snapshot held.
  - `replayWAL()` and `compactWAL()` accept the snapshot itself instead of its timestamp. They refuse
    one of another namespace.
  - **Add `id: action.id` to your `perform` entries.** An action performed around the start of a
    snapshot can be in both the snapshot and the replayed WAL. Without the ID it is performed twice.
  - `replayWAL()` no longer stops at an update of a missing thing. It replays the rest, and throws a
    `ReplayGapError` at the end if no later entry deletes or replaces that thing.
  - After it deletes the last entry, `compactWAL()` leaves one small `_compacted.json` object. Keep it.
  - `appendWAL()` refuses a timestamp with more than 13 digits, such as one in microseconds.
  - A dated snapshot no longer replaces another one of the same millisecond.
  - A bucket of your own needs `list()` for `appendWAL()` and `createSnapshot()`.

### Patch Changes

- cc04d88: Make batch operations work on real Durable Objects. `createMany`, `updateMany`,
  `deleteMany` and `performMany` on `NS`, and the `/batch/*` routes, always failed
  there because Workers refuse SQL `BEGIN TRANSACTION`. They now run in
  `storage.transactionSync()`, so a batch is stored in full or not at all.
- f2f48bf: Define applicable obligations, interchangeable agents and exact books. Run scoped orders from a SQLite journal with independent receipts, role handoffs, frozen terms, reconciliation and autonomy measures. Connect the workflow database provider, reject unsafe integer evidence and keep previous digests out of new journal entries.
- Updated dependencies [43fe789]
- Updated dependencies [62b7fd8]
- Updated dependencies [f9a5c0c]
- Updated dependencies [1db5b80]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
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
