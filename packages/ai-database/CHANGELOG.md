# ai-database

## 2.7.0

### Minor Changes

- c1e64cd: A `DurablePromise` with the priority `batch` does its work when an `ExecutionQueue` or a `ClickHouseDurableProvider` is the scheduler. It stayed pending forever. The work now starts when the batch window ends, when the batch is full, or when you call `flush()`. `flush()` also includes promises made just before, which the store still saves. The window and a full batch do not wait for those, so a store that never answers does not hold back the others.

  - **`flush()` returns when the work is done**, so it can take longer than before. This also holds for `close()` of `ClickHouseDurableProvider`, and for the flush at the end of the process. On SIGINT or SIGTERM an `ExecutionQueue` waits for the work without a time limit, and a second signal ends the process at once.
  - **`close()` and the end of the process also wait for a batch that runs already.** `flush()` does not, so that work can call it. If the work of a batch calls `close()`, it starts the remaining work and returns without waiting for any, because its own batch is one of those it would wait for. Without AsyncLocalStorage `close()` cannot tell who calls, and never waits for batches that run already.
  - **Work that waits for another batch promise** can wait forever once such work takes all places. Name the other promise in `dependsOn` instead.
  - **A scheduler of your own** must call the new `promise.run()` when the promise is due. If its `flush()` should include promises that the store still saves, give it the optional `willEnqueue()`.
  - With `ClickHouseDurableProvider` as the store, a promise is in the batch of that provider, not of the one that was made last. The row of its action keeps all its columns when the batch is recorded, and a `cancel()` at that moment is not overwritten.
  - **Breaking: `registerProvider()` refuses a `BatchProvider` with `supportsBatch: true`.** The queue sent its requests without their arguments and never read the results, so these promises stayed pending. Do not register it, and the queue does the work of each promise itself, without the discount of a batch. One with `supportsBatch: false` is still accepted.

- b022c6e: `generateCascade()` gives new entities a longer ID, such as `customer-customer-` and 32 characters instead of 16. Two different entities could get the same short ID. Then the second was not stored, or replaced the first in ClickHouse, and its children belonged to the other one. With names that differ only in a number, this happened after about 42,000 entities in one case.

  Stored rows keep their ID. If you run a cascade of an older version again, it finds its rows and does not store them twice, unless you deleted the entity above them: that one is stored again under a long ID, and so are all entities below it. For this it looks for the root under its short ID before it writes, which is one read for each cascade. If the root is found, it also looks for the entities below.

  While old and new versions run at the same time, as in a rolling deployment, the same cascade can be stored twice: once by each.

  If you go back to an older version, a repeated run of a cascade that this version stored stores its entities again, under short IDs.

- e77c6bb: A cascade goes on into the record that a reference to one of several types means, such as `->Company|Person`. It took the first type, so a `Company` with the same id got new records and its data went to the model, although nobody referred to it. A record of another type without such a namesake was left out. `cascadeTypes` now also counts for the type of these records.

  So a cascade can make more model calls and new records than before, because it goes on into records that it left out. `maxDepth`, `cascadeTypes` and `maxGenerated` limit it.

- 8bb1c60: `generateCascade()` no longer records its relations again when a cascade runs a second time in Postgres, ClickHouse or Durable Objects. Their actions got a random ID, and now get one made from the verb and both entities. The roles are not part of it, so the first `initiator` stays.

  Relations that an older version stored are found and not stored again. For this, one more query runs for each parent and kind of child, but only if both have a short ID of an older version. Repeats that are already stored stay, so delete them yourself if you count relations.

  `commitBatch()` of ClickHouse skips an action that is stored with the same `id`, verb and subject, and does not count it in `actionsInserted`. That of Postgres looks at the `id` alone. **Breaking:** so a second `commitBatch()` in ClickHouse with the same action and a new `status` is ignored. It added a row. This is one read for up to 200 actions with an `id`, or fewer if their texts are long. Two calls at the same time can still store an action twice. An action whose `id`, verb and subject together are longer than about 200,000 bytes is stored without this check, so a repeat of it is stored again. If you write an adapter with `recordAction()` but no `commitBatch()`, it now gets the `id` of a relation: store it, and throw an error with "already exists" if you have it.

- f17743c: `ClickHouseDurableProvider` works as the `provider` of a `DurablePromise`, also through `withContext()`. It failed with a `TypeError`, and nothing was saved. `createPromise()` now saves too: it returned a promise without a store. The provider has the new methods `cancelAction()` and `retryAction()`, and it sets `startedAt` and `completedAt` when the status changes.

  **Breaking for TypeScript:** the type of `provider` is now `DurableActionStore`, which says what a store of your own needs. `MemoryProvider` has it. `getCurrentContext()?.provider` has this type too, so to call other methods of a `MemoryProvider` on it, keep your own reference.

- 9d7131e: **Breaking:** the records that `$context` names go into the prompt, as the README first promised. So data goes to your model provider that did not go there before: all fields of each named record, for the record itself and for those that a cascade generates. Before, only the values in `{…}` of `$instructions` were sent, and a cascade sent the names in `$context` in place of the records. Check which records your `$context` names. To send less, name single fields, such as `'Startup.name'`, or remove `$context`.

  - The prompt marks the records as data, not as instructions.
  - Fields that start with `$` or `_`, references, embeddings and logins in URLs stay out of the records. Of a record, about 8,000 characters are sent, and the prompt says if something was cut.
  - For a reference to one of several types, the record of the stored type is sent, or else one of the first type, or none.
  - There are no more calls of the model or the store. Values of the record itself that neither `$context` nor `{…}` names are not sent.
  - A record that is generated for a `~>` or a required `->` field gets at most its parent, not the records that the `$context` of its parent names. This is the same in a cascade. `generateCascade()` and searches do not read `$context`.

  **Breaking:** the login in a URL, such as `user:password@`, no longer goes to a model where a value comes from a record: with `{field}` in `$instructions`, in the fields of a parent, in `generateCascade()`, and in what is embedded. The stored record keeps it. A prompt that needs the login must have it in the text of `$instructions` itself.

- bc17102: Security: `withContext()` keeps the settings of each call apart, in every runtime with AsyncLocalStorage. They were on one stack for the whole process, so when two calls overlapped, such as two requests to one server or Worker, a `DurablePromise` of one call was saved in the store of the other, with the other's `actor`. `getCurrentContext()` gave the other's settings too, also to code outside every `withContext()`. If your process uses `withContext()` for several customers, check the stored actions for records of another customer.

  - A `DurablePromise` takes the context in which you make it. Its work runs in that context, also after `retry()`. The timer of a batch runs in no call's context.
  - **Breaking: without AsyncLocalStorage, `withContext()` rejects while another one is running**, because the runtime cannot tell them apart. This concerns browsers, and Workers without the flag `nodejs_compat` or `nodejs_als`. Calls one after the other work, and so does a nested call before the first `await` of the outer one. For the rest, give `provider`, `actor` and `priority` to each `DurablePromise`.
  - **Not fixed without AsyncLocalStorage:** In such a runtime two cases still get the wrong settings, without an error. While exactly one `withContext()` runs, code of another call outside every `withContext()` gets its store and settings. So does code that a call which has ended left running. Give `provider`, `actor` and `priority` to each `DurablePromise` there.
  - **Breaking: `setDefaultContext()` inside `withContext()` no longer changes the context of the running call.** It sets the default for code outside `withContext()`, and what a later `withContext()` does not set itself.

- 9b5141c: **Breaking:** `create()` writes no relation and no Edge for an id that has no record, as `update()` does. The id stays in the record, so `await post.tags` finds the record once it exists. This is the same for lists and for `~>`, with every provider.

  - `DatabaseDO` refused such a relation, and the whole `create()` was undone. Now the record is stored.
  - The other providers wrote the relation, which `related()` gave once the record existed. If you need that, create the other record first, or call `relate()` of the provider afterwards.
  - This costs one `get()` for each id that you give in a list of `->` or in a `~>` field. For a union, one of those that look for the type is enough.

- 83ccdd8: `GenerationContext` kept only the last of two records with the same id, of two types. It now keeps both: they count towards `maxContextTokens`, and appear in `getAllGenerated()` and in the context text. `getById(id)` still returns the last one that was added. For the other, use the new `getById(id, type)`.
- 301e07f: **Breaking:** when the `AI` binding of `DatabaseDO` fails or returns no embedding, vectors of the built-in word table no longer stand in for the model. A semantic or hybrid search answers with status 500 if the model cannot embed the query. If it cannot embed a record, the record is stored without an embedding, and the logger gets a warning. A semantic search does not find that record until the model can embed it. A hybrid search finds it only by its words.

  A search or list stops asking the model after three records in a row that it cannot embed, and leaves out such a text for five minutes, unless it changes. The next one goes on with other records. `/embeddings/generate` and `/embeddings/batch` always try all. `/embeddings/warmup` returns in `errors` how many records have no embedding. For `/embeddings/generate` and `/embeddings/batch` it is how many could not be embedded again, which keep a good embedding that they have. `/embeddings/batch` also counts the ids there that do not exist.

  Older versions stored the vectors of the word table under the name of the model. With an `AI` binding, `DatabaseDO` deletes them the first time that you search, list or read the embeddings of a type, together with those of an older text. **The first search or list of a type makes them again, with one model request for every 50 records, one after another. With many records this can take minutes.** Call `/embeddings/warmup` for each type after the update, before users search. If it stops half-way, call it again: it goes on where it stopped. `GET /embeddings` without a type leaves such records out until then.

  `/embeddings` returns the origin of each vector in the new field `source`: `ai`, or `mock` for the word table. Without an `AI` binding, the word table is used as before, unless embeddings of a model remain: then the search answers with status 500.

  If a search or list left out records because they have no embedding of the model, the header `X-Records-Left-Out` of its answer has their number. `GET /embeddings` has it only with an `entity_type`.

  Embeddings are made with fewer requests: up to 50 records with each, and once if two searches need the same ones. `/embeddings/batch/start` sends 10 with each, unless you set `batchSize`.

  When two changes of a record overlap, its embedding is of the newer text, in `DatabaseDO` and in the memory provider. The older change could overwrite or delete it when it ended last, or store one for a record that was deleted meanwhile. `DatabaseDO` also deletes the embedding of a record that has no text any more.

- 74b937a: If a `~>` field found two records with the same id, of two types, only the first got an Edge record. Now both do. The same went for two relations whose names and ids give the same text when joined, such as those to `x` and to `x-Tool`. The later Edge gets an id that names the type of its target and starts with `_`, such as `_Job-needs-1-j-Tool-x`. Do not take ids of Edges apart: read `from`, `name`, `to`, `fromId` and `toId`.

  Edge records that exist keep their ids, and no data has to be changed. A missing Edge is written when the record that has the field is created again.

- fa5116a: `setLogger()`, `getLogger()`, `createConsoleLogger()` and `noopLogger` are exported, with the types `Logger` and `LogLevel`. The documentation told you to import them, but the package did not have them.

  **Warnings and errors now go to the console by default**, as in `ai-functions` and `ai-workflows`. Nobody saw them before. `info` and `debug` stay silent. To log nothing, call `setLogger(null)`. It now also silences a failed event handler, failed embeddings settings, a subscription that the worker refuses and a handler that is dropped, which went to the console directly.

  **An error is printed with its message.** Some providers repeat your input in it, such as the text to embed, and then that text is in the console. If the errors of your provider can contain data, set a logger of your own that leaves out the message.

  The warning that a provider does not support embeddings settings appears once per process, not for each `DB()`.

  Warnings about records without an embedding name the type and the error, and no longer the ID of a record. This also holds for `DatabaseDO`.

- 52a49f2: A `~>` relation whose Edge id is longer than 512 characters keeps the Edge that an earlier version stored under that id, for example if you delete a record and create it again. It got a second Edge. This costs one more `get()`, and only for such a long id.
- dae4bd5: If a listener of `Relation.created` throws a `ValidationError`, the memory provider has stored the relation by then. The undo of the failed `create()` or transaction now removes that relation if one of its records is new and has a generated id, and otherwise names it after `Could not undo:`. It stayed without a word before.
- 60eea1f: `MemoryProvider` and `ClickHouseProvider` can hold two records with the same id, of two types. Their relations no longer get mixed up:

  - `create()` with an id of your own left out a relation if the same relation to a record of another type with that id existed. It now writes it.
  - With ClickHouse, `related()` returned the records of every type with the id, and also what a record of another type with the same id as the first was related to. `unrelate()` removed all of those relations. Both now go by type.
  - With ClickHouse, `delete()` also removed the relations of a record of another type with the same id. It now removes only those that name the type of the deleted record. An action from `recordAction()` that names the id without a type stays until the last record with that id is deleted.
  - With ClickHouse, `vectorSearch()` also scored a record by the vector of another type with the same id, and could return it twice. If you insert into `embeddings` yourself, `type` must be the type of the record. Rows with another type, or an empty one, were found until now and no longer are.

  If a relation names a type that has no record with the id, as can happen with a union such as `~>Skill|Tool`, the record of the other type still counts, unless both types have the id. With ClickHouse, a relation that names such a type stays when you delete the record that it means while a third type has the id, and then leads to that one. In a provider of your own that can hold such records, implement `hasRelation()`. No stored data has to be changed.

- 7072592: **Behavior change:** if you pass the id of an existing record to a `~>` field with a union, such as `~>Skill|Tool`, `create()` now looks up which of the types has it. The record, its relation and its Edge then name that type. Until now they named the first type, or none.

  - If several types have the id, the first in the union counts. To choose another, pass it as `<field>$matchedType`, or as `<field>$matchedTypes` for a list.
  - If none has it, the type stays open in the record, and a read looks for it. There is no relation and no Edge then.
  - This costs up to one `get()` per type for each id. A field with one type costs nothing more.
  - `update()`, `upsert()`, `set()` and `seed()` now do the same if you change such a field, with `->` as well as `~>`. Until now the types of the ids before stayed in the record, so that a read of the new ids gave `null` or left them out. An id that was there before keeps its type if a record has both. This costs one more `get()` for the record in `update()`, and only if you give such a field.
  - A type that you pass to `update()` counts, unless it is the stored one and the id is another, as in a changed copy: `{ ...job, main: 'saw' }`. Then that type is the first to be looked in, and stays if no type has the id. It is the same for each id of a list.
  - A list from `resolve()` now has `<field>$matchedTypes` for a union, in place of a `<field>$matchedType` that only fitted its last match. Pass it on to `create()`. A record that one hint created and a later one found is no longer in the list twice.

  Relations that were stored with the wrong type are still found and removed. They are not corrected, so with ClickHouse such a relation can still change its target when a record of the first type gets the same id. To correct one, call `unrelate()` and `relate()` with the right type.

  If an earlier `update()` left the wrong types in a record, a list with another number of types than ids now reads correctly. For a single field, or a list of the same length, give the ids to `update()` once more. A read cannot tell such a type from one that you named on purpose.

  The Edge of a `~>` relation between long ids gets a hash as its id if it would be longer than 512 characters. The types of a long list are looked up 20 ids at a time.

- More about providers of your own that return another `$id` than they were given, when a `create()` fails and is undone:

  - An id that contains the given one, such as `t_<id>`, now counts as another id for changes and relations too. The undo leaves and names them, as it already did with the record itself.
  - If your provider returns a record that the same `create()` made before, the undo removes it with that one, and does not name it. It was named although it was gone.
  - One case stays open. If your provider makes a record under the given id and also returns it to another caller, as an upsert by name can, a failing first call deletes the record that the other one relies on.

- 1b77478: `db.on('Post.created', handler)` works. It took any name, but called the handler only for `draft` and `resolve`. All other names now go to the events of the store, as with `events.on()`.

  **Breaking:** such handlers of `db.on()` in your code never ran, and now they do. With the memory store, a write waits for them, and fails if one throws.

  **Breaking:** `db.on()` and `events.on()` throw a `CapabilityNotSupportedError` if the store has no events, such as Postgres, ClickHouse and `DOSqliteAdapter`. The handler never ran there, without a message. If `provider` is a function, the store comes later, and this is an error in the log. A name that is not a pattern of events, such as `Post created` or `create`, throws a `ValidationError`. Before, the documentation of `db.on()` named `create`, `update` and `delete`: use `*.created`, `*.updated` and `*.deleted`.

  A handler that you remove before the store is there no longer runs. Names of types and events can have digits, such as `Post2.created`. `setProvider()` warns if handlers were added before it, because they hear the default store.

- 7da42f1: **Breaking:** `db.set()` replaces the record, as its documentation says. It kept the fields that you left out. `$id`, `$type`, `createdAt` and `updatedAt` stay. A store that cannot remove a field gets `null` for it. To keep the other fields, use `db.Lead.update()` or `db.Lead.upsert()`.
- 56d5bf4: `deferUntil` of a `DurablePromise` delays the work until that time. It was only saved, and the work began at once. A promise with the priority `batch` joins the batch at that time, so an earlier `flush()` does not wait for it. `cancel()` ends the wait. A date that is not valid throws.

  The wait is a timer in memory. If the process ends before, the work is not done, and the action stays `pending`. In Workers the timer ends with the request or the Durable Object, so use an alarm or a Workflow for a long wait there.

- dc62038: **Breaking:** `list()` and `search()` of `DOSqliteAdapter` refuse a `limit` or `offset` that is no number, such as `'1'` or `null`, as the other providers do. The routes of `DatabaseDO` still take a number as text.
- 0cad164: A `DurablePromise` with a store does its work again. With `createMemoryProvider()` as `provider` it always failed with "Entity not found" before the work began, because the store kept the action under a different ID than `actionId`. Now `getAction(promise.actionId)`, `dependsOn`, `cancel()` and `retry()` find it. A store of your own gets this ID as the second argument of `createAction()`. If it gives another ID, the work is done too, but `actionId` does not find the action.

  Work that you cancel before it begins does not begin, and an action that you cancel stays `cancelled` when its work ends later. If the store gives its own ID, you can also cancel before it has answered. `retry()` of a cancelled promise with a store says that it was cancelled.

  Calls of `cancel()` that overlap share one cancel. The second one failed, and then the work ran although the promise was cancelled. If the store cannot record a cancel, each such call throws and the work runs once. Calls of `retry()` that overlap share one retry.

- 05c8505: **Breaking:** `DatabaseDO` no longer compares embeddings of different models.

  - After `POST /config/embeddings` changed the model, semantic and hybrid searches by meaning leave out the embeddings of the earlier model, and the logger gets a warning. The header `X-Records-Left-Out` has their number. `GET /embeddings?entity_type=` still returns them, each with its `model`, and does not count them in the header. Before, searches compared them with those of the new model, or the search failed when their lengths differ. The embedding of a record is made again when the record is updated or its embedding is requested. `POST /embeddings/warmup` makes all of a type again. A search does not, because that can be many requests to the model.
  - The model that you set stays after a restart of the object. It went back to the default. If you set another model with an older version, set it again: until then, searches leave out its embeddings.
  - When the `AI` binding is gone but the records of a search have embeddings of a model, the search answers with status 500 and says so. It gave scores without a meaning. Add the binding again, or replace the embeddings with those of the word table with `POST /embeddings/generate`. Until then, `POST /embeddings/warmup` counts those records in `errors`.

  In the memory provider, a record whose text was removed no longer keeps the embedding of the old text. This also deletes an embedding that you stored with `setArtifact()` if its `metadata` has a `text`.

- 72fd2de: `DatabaseDO` no longer keeps the embedding of the old text when a record is restored with `/events/rebuild` or filled in with a default of a new schema. The record was still found by its old text. A restored record that still has an embedding is embedded again at once, as after an update. A deleted one has none after the restore, and the next search makes it. After a schema change, the next search or list embeds the changed records, which are calls to the model. An unchanged text keeps its embedding.

  Embeddings that are wrong already are not found by this. `POST /embeddings/generate` makes all of a type again.

- 77bd56d: `DatabaseDO` deletes the embedding of the old text when the model cannot embed the new one, also if both texts have the same short hash, such as `0O` and `10`. The record was still found by its old text.
- c393505: A deleted record no longer leaves its embedding behind, and a later record with the same ID does not get it. This was so after a delete in Postgres and ClickHouse, after a cascade delete in `DatabaseDO`, and after a migration that deletes records. In memory, a record that a `deleted` handler created again lost its embedding.

  `POST /schema/migrate` of `DatabaseDO` now also deletes the embeddings of the texts that the SQL changed. The next search or list makes them again, with calls to the model. If the SQL also writes a new embedding, set its `updated_at`, or it is deleted. A migration reads every record that has an embedding twice.

  Embeddings that older versions left behind stay until you delete them:

  - `DatabaseDO`: the next migration deletes them all, also one that only runs `SELECT 1`. A new record with the ID deletes that one.
  - Postgres: `DELETE FROM aidb.embeddings e WHERE NOT EXISTS (SELECT 1 FROM aidb.things t WHERE t.ns = e.ns AND t.id = e.thing_id)`
  - ClickHouse: `DELETE FROM aidb.embeddings WHERE (ns, type, thing_id) NOT IN (SELECT ns, type, id FROM aidb.things)`

  **Breaking:** in Postgres and ClickHouse, a delete now needs rights on the table `embeddings`, if there is one: `SELECT` and `DELETE` in Postgres, `ALTER DELETE` and `ALTER UPDATE` in ClickHouse. Without them it throws, and the record stays.

  Vectors in a Vectorize index are still yours to delete: the adapter only reads them.

- 8cb97aa: **Breaking:** `create()` of `DB()` throws if you give an empty text as the id of a single `->` field, as it does for `~>`, for a union and in a list. It stored the text, and reading the field gave nothing. Leave the field out instead. `update()`, `upsert()`, `db.set()` and `seed()` refuse an empty id in the same way, also in a list, unless the record has one already. To empty a field, pass `null`.

  **Breaking:** `list()` of `Noun`, `Verb` and `Edge` throws for an `orderBy` that cannot be the name of a field, such as an empty text, as it does for your own types. It ignored an empty one.

- 227c7ae: The console loggers of `ai-database`, `ai-workflows` and `digital-workers` print only the name, message, stack, code, status, cause and inner errors of an error, as the one of `ai-functions` does. They printed every field, and an HTTP client puts the headers of the request there. The same applies to the errors that `ai-database` prints without a logger. A logger that you pass still gets the whole error.

  A thrown value that is not an `Error` is logged as an `Error` with that value as its `cause`.

- e78c1c4: The default console loggers also print an error inside the data of a log, such as `{ error }`, without its other fields. An HTTP client puts the headers of the request there, and such an error was printed whole. Data that has such an error, or is more than 10 levels deep or 10,000 values large, is cut: at most 99 items of a list with more than 100, 1,000 fields of each object, 10 levels and 10,000 values are printed. The upper levels come first, so an error beside a long list is always there. A logger that you pass still gets everything.

  These loggers no longer throw for a value that cannot be read, such as a proxy that throws.

- 5d5fb72: `create()` of `createEntityOperations()` treats the ids that you give it for a `->` or `~>` field like those that it finds or makes itself. It writes the relation, for `~>` also the `Edge`, and for a union it stores the type of each id. It stored only the ids, so `related()` did not find them, and a read had to look in each type of the union.

  **Breaking:** it throws if such an id is an empty text, or if a list of ids has an item that is not a text. It stored them. Leave the field out instead.

- b32e79f: These options now work. They were accepted and had no effect:

  - `orderBy` and `order` of `list()` for `Noun`, `Verb` and `Edge`, `limit` and `offset` for `Edge`, and `offset` without `limit` for all three. `limit: 0` gives an empty list, and a `limit` or `offset` that is negative or not a whole number throws, as for other types.
  - `where`, `orderBy`, `order`, `limit`, `offset` and `fields` of `search()` for `Noun`, `Verb` and `Edge`, and `suppressErrors` and `onError` for `Edge`. `minScore` throws there, except 0, because these searches give no scores.
  - `orderBy`, `order`, `limit` and `offset` of `forEach()` of every type, such as `db.Lead.forEach(callback, { limit: 10 })`.
  - `enabled: false` in the `embeddings` of the memory provider. It is now the same as `false` for the type.

  **Breaking:** these calls throw instead of ignoring an option:

  - `search()` for `Noun`, `Verb` and `Edge`, for a `minScore` other than 0, for a `limit` that is negative or not a whole number, and for an `orderBy` that is empty or not a valid name.
  - `forEach()` of a list, such as `db.Lead.list().forEach()`, takes no `where`, `orderBy`, `order`, `limit` or `offset`: it called your function for every entity. Use `db.Lead.list({ where })` or `db.Lead.forEach({ where }, …)`.
  - `analyticsQuery()` of ClickHouse with parameters: put them in the SQL.

  The types no longer have options which did nothing: `fields` of `SemanticSearchOptions` in `semantic.ts`, `dbSystem` and `dbName` of `withDatabaseTelemetry()`, and `rowCount` of `recordDBQuery()`.

- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

- 5428dc7: `maxGenerated` limits how many records one `create()` may generate for references, not counting the record itself: `DB(schema, { maxGenerated: 100 })`, or in the options of one `create()`. There is still no limit unless you set it.

  If the required `->` references alone need more, `create()` rejects before the first model call. Otherwise it counts searches, lists and the cascade as it goes, rejects before the call that would go over, and undoes what it stored. The calls until then are paid for. It also applies to `resolve()` of a draft.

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

- bbc78c4: `search()` of `PostgresProvider` also ignores case outside of A to Z in a database with the locale `C` or `POSIX`: `É` finds `é`. It uses the collation `und-x-icu` there, for queries with such letters only. If the database has no ICU, or an encoding other than UTF-8, the search is as before. The first query with such a letter asks the database once what it can do.
- c08769b: **Breaking:** `related(type, id, relation)` of `createDBProviderAdapter()` works as on every other provider of ai-database: `type` is the type of the record with this `id`, and the result has every record that it has the relation to, of any type. It took `type` as the type of the results and also followed a relation backwards, so a relation list of a `DB()` on `createDigitalObjectsProvider()` was empty unless both types were the same. Pass the type of the source, and filter by `$type` if you need one type only.

  `unrelate()` of the memory provider of ai-database also deletes a relation if you name the wrong type of a union, as the other providers do. `hasRelation()` already found such a relation.

- 9014757: The relations of a record follow its ids. If `update()` or `upsert()` changes the ids of a `->` or `~>` field, `related()` of the provider finds the new records and not those from before, and `db.Edge` has the Edges of `~>` accordingly. They kept what `create()` had written. This holds for `DB()`, `db.set()`, `seed()` and `createEntityOperations()`. If a write fails, those before it are taken back, or the error names what could not be.

  - Only what the update changes in the field counts. A relation from `relate()` stays, unless the field had its target before and does not now.
  - An id without a record gets no relation, and gets none later either, when the record is created. Leave the id out and give it once more, or call `relate()`.
  - `DB()` still writes no relation for a single `->`, because that would cost each creation at least two more calls to the store. One that exists follows. `createEntityOperations()` writes it, but no longer for an id without a record, which some stores refuse.
  - An update that gives such a field reads the record first. If the ids change, it also reads the relations, each new target and, for `~>`, the Edges. `create()` of `createEntityOperations()` reads the target of each single `->` once more. Other updates cost nothing more.
  - What an update by an earlier version left behind stays, because the record no longer has those ids. Call `unrelate()` of the provider for it. A relation that an earlier version never stored stays missing while its id does not change. Call `relate()` for it.
  - Two updates of one record at the same time can both start from the same ids, and so can an update and an event handler that updates the same field. The record has the ids of the later one, but the relation and the Edge of the other can stay as well. The fields of the record use the ids, so they are right. `related()` and `db.Edge` can show what was left.

- 1ed9f71: A list alone no longer makes a cycle in the dependency graph, because it can be empty. `reports: ['->User']` in `User`, and `owner: '->Person.deals'` with its list `Person.deals`, were reported as cycles. Only required types that need each other make one, also beside a list.

  - **Breaking:** the type of a `->` list is in `softDependsOn` of `buildDependencyGraph()`. It was in `dependsOn`, and had the record in its `dependedOnBy`. The edge has `isArray: true`, as before.
  - **Breaking:** `detectCycles()` and `hasCycles()` do not report a cycle that needs a list, also with `!`, and `topologicalSort()` does not throw for one.
  - `topologicalSort()` and `getParallelGroups()` still have the type of a list before the record. A type that needs the record itself, or that cannot be created at all, is left out of the result.
  - **Breaking:** the list of a back reference is no dependency. With `owner: '->Person.deals'` in `Deal`, `Person` comes before `Deal`, also for a union such as `'->Person|Company.deals'`. The list `Person.deals` counted as a dependency of `Person` on `Deal`. Its edge has `isBackReference: true`.
  - **Breaking:** with `ignoreOptional`, a type counts as required if any field needs it. Only the first field between two types counted, so with `backup: '->Person?'` before `owner: '->Person'`, `owner` was ignored. The order now has `Person` first, and a cycle of such required fields is reported, as it is without `ignoreOptional`.

- e2f0fc3: `hasSchemaChanged()` returns a SHA-256 as `currentHash` when the schema changed or no version is stored. Pass it to `setSchemaVersion()`: with the 32 bits of `computeSchemaHash()`, a changed schema can look the same, such as after `xaf` is renamed to `xbE`. A database that has the short hash stored sees no change, and gets the long one with its next version. `computeSchemaHash()` returns what it did.

  Compare with `hasSchemaChanged()`. Code that compares `getSchemaVersion().schemaHash` with `computeSchemaHash()` itself sees a change after the next version, because the stored hash is then the long one. If you go back to an older version of this package, it reports a change once for the same reason.

- efe8c41: `setProvider()` warns once in the console when it gets a second store after the first one was used. It sets one store for the whole process, so data of one customer can then go to the store of another. The warning names the safe form: `DB(schema, { provider })`, or `Noun(name, definition, { provider })`.

  - A Durable Object that restarts also causes the warning, because its new store looks like another one.
  - To replace the store on purpose, such as in a test, call `setProvider(null)` first. This is new in `digital-objects`.
  - A second store that is set before the first was used gives no warning, although calls that overlap can mix then too.

- 8a7e1f6: A type that a relation names twice, as in `->Person|Person`, counts once. The schema had two Edges for it. A relation that names only one type is no union, so its field has no `unionTypes`.
- 177c6df: Types only: the classes and bindings fit the types of Cloudflare.

  - `Service<DatabaseService>` has `open()`, and `DurableObjectNamespace<DatabaseDO>` compiles. Before, the first had only `fetch()` and `connect()`, or failed to compile.
  - A `VectorizeIndex` or `Vectorize` binding is a `VectorizeIndexLike`, so `createDOSqliteAdapter({ vectorize: env.INDEX })` needs no cast. For this, `values` of a `VectorizeMatchLike` can also be a `Float32Array` or `Float64Array`.

- 6d1b4d3: Types of `DB()`:

  - `create()` and `upsert()` ask only for required fields with a type, such as `'string'`. Optional fields, relations and described fields can be left out. Without `as const` on the schema, TypeScript does not know which are required, so it asks for none.
  - A reference takes an id or a record, also in `update()`. With `as const` it took only a record. An optional field takes `null`.
  - `create()` returns the record, so `$id` is a `string`. It returns a draft only with `draftOnly: true`. The `$errors` of a cascade and the hints for a search, such as `topicHint`, have types too.
  - `db.Noun`, `db.Verb` and `db.Edge` have types. They can only be read: `create()` on them always threw, and is now a type error for `DB<DatabaseSchema>()` too.

  `db.Noun.get()` and `db.Edge.get()` return `$id` and `$type`, as `list()` does.

  **Breaking** for TypeScript only: the handler of `db.on('Post.created', …)` gets a `DBEvent` and no longer `unknown`, so a cast to another type can need `as unknown as`. The records of `db.Noun`, `db.Verb` and `db.Edge` have only the fields of their types. A cast of what `create()` returns to a `Draft` needs `draftOnly: true` in the call.

- b9291b8: **Breaking:** if you give a record in place of its id, as in `create({ owner: company })` for `owner: '->Person|Company'`, the reference has the type of that record, also in a list and in `update()`, `upsert()` and `db.set()`. Only the id was used, so a `Person` with the same id became the owner.

  - A whole record also wins over `owner$matchedType`.
  - The same goes for an object with `$id` and `$type`. `{ $id: 'c', $type: 'Person' }` stays a `Person` if there is no `Person` with this id, and gets no relation then. Before, it became the existing `Company` `c`.
  - A reference of another record, such as `deal.owner`, keeps its type too, unless you name one in `owner$matchedType`. A copy, as in `{ ...job, owner: other.owner }`, names the old type. Use `await other.owner`, or set `owner$matchedType`.

- 2b2f098: The dependency graph and the validation look at every type of a union such as `owner: '->Person|Company'`. They saw only `Person`.

  - **Breaking:** `validateGraph()` reports each unknown type. `->Person|Ghost` was valid.
  - **Breaking:** `parseSchema()` of `ai-database` refuses an unknown type also in a union that starts with the type itself, such as `->Deal|Ghost` in `Deal`. `DB()` did so before.
  - **Breaking:** `buildDependencyGraph()` has an edge with `isUnion: true` to each type of a union. The types are in `softDependsOn`, because a record needs only one of them. The first type was in `dependsOn`, and had the record in its `dependedOnBy`.
  - **Breaking:** `topologicalSort()` and `getParallelGroups()` have every type of a required `->` union before the record, and no longer only the first. A type that needs the record itself, or that cannot be created at all, is left out of the result. `getAllDependencies()` has every type.
  - A union makes a cycle only if no record of any of its types can be created, as in `Deal: { owner: '->Person|Company' }` where both need a `Deal`. Then `detectCycles()` reports it, and `topologicalSort()` throws, as before. If one type is possible, neither happens. Both did so before if the first type led back.

  The cascade of `ai-database` does not use these functions. What it generates, and in which order, is the same.

- 9061b02: Two repairs for handlers that throw in the memory store:

  - If a handler also throws for the deletion that takes a record back, as one for `Post.*` can, the error of `create()` no longer says `Could not undo` about a record that is gone.
  - `delete()` removes the relations of a record before it calls the handlers. Before, they stayed if a handler threw, and a new record with the same id had them.

- 0cbc01e: A union can have a back reference: with `owner: '->Person|Company.deals'`, both `Person` and `Company` have `deals`. It works with `->`, `~>`, `<-` and lists. Before, `await deal.owner` gave the id only, no type had `deals`, and a record that needed a generated owner could not be created. `->Person|Person.deals` keeps its back reference too.

  - `db.Edge` has a record for each type and for each `deals`.
  - **Breaking** for TypeScript: the inferred type of `owner` is `Person | Company`, and for `->Author.posts` it is `Author`. It was `string`, although the value is a record. Code that reads such a field as a text, or `find({ author: 'id' })`, no longer compiles. An id still works in `create()` and `update()`.
  - `getReferencingEntities()` of `@graphdl/core` finds a reference by every type of a union.
  - **Breaking:** `Graph()` refuses a back reference that is not after the last type, as in `->Person.deals|Company`, which gave a back reference with the name `deals|Company`. `DB()` refused it before, and now says which form works.

- c91b49c: Three places knew only the first type of a union, such as `Person|Company`:

  - A record that is generated for a parent of another type now refers to it with `<-Person|Company`. It also stores the type of the parent, in `owner$matchedType` for a field `owner`.
  - A question in natural language tells the model every type. In the context for `setNLQueryGenerator()`, `to` is `'Person|Company'`.
  - `db.Edge` has a record for each type, so `db.Edge.find({ to: 'Company' })` finds the relation. The id of the first stays, such as `Deal:owner`. The others are such as `Deal:owner:Company`. As before, the stored matches of a `~>` field replace those of the schema.

### Patch Changes

- 9e74328: Documentation: `setProvider()` sets one store for the whole process, and the last call wins. If you call it for each request, or in the constructor of a Durable Object as the README of `ai-database` showed, records can go to the store of another customer. Pass the store to `DB(schema, { provider })` or `Noun(name, definition, { provider })` instead. `setProviderFactory()` does not separate customers either, because it gets no context. Nothing changes in what these functions do.
- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- 8ae76e0: A single back reference to a list, such as `parent: '<-Parent.children'`, follows an update of the list. It gave the parent from before, because it read the relations, which an update did not change. A record that has no such list still counts by its relations.

  If the parent stores a list, only the list counts. A relation that you add to it with `provider.relate()` no longer makes it the parent: put the id in the list with `update()`.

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
- Updated dependencies [16bb338]
- Updated dependencies [e78c1c4]
- Updated dependencies [570eaf2]
- Updated dependencies [fd965fb]
- Updated dependencies [073d428]
- Updated dependencies [51fdf3f]
- Updated dependencies [3ff3c7d]
- Updated dependencies [f2f0ba4]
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
- Updated dependencies [1ed9f71]
- Updated dependencies [7056f42]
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
- Updated dependencies [516ac01]
- Updated dependencies [f2a9d3d]
- Updated dependencies [e6ca9d8]
- Updated dependencies [fcd2b11]
- Updated dependencies [a0e3cbd]
- Updated dependencies [ab74d38]
- Updated dependencies [56d805d]
- Updated dependencies [8a7e1f6]
- Updated dependencies [2b2f098]
- Updated dependencies [0cbc01e]
- Updated dependencies [eb479ad]
- Updated dependencies [a5dc17a]
- Updated dependencies [983d8e3]
- Updated dependencies [19128e2]
- Updated dependencies [e8d2db4]
  - ai-functions@2.7.0
  - digital-objects@1.3.0
  - @org.ai/types@2.7.0
  - @graphdl/core@0.6.0

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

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
