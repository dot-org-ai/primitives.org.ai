---
"ai-workflows": patch
"digital-objects": minor
---

- Workflows: storing an artifact under a key that exists replaces it on every database provider,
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
