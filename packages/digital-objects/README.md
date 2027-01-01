# digital-objects

![Stability: Experimental](https://img.shields.io/badge/stability-experimental-red)

Unified storage primitive for AI primitives - a linguistically-aware entity and graph system.

> **Documentation:** For comprehensive guides and examples, see the [Digital Objects documentation](https://primitives.org.ai/digital-objects).

## Overview

`digital-objects` provides a coherent model for defining and managing entities (nouns/things) and relationships (verbs/actions). It automatically derives linguistic forms (pluralization, verb conjugation) and unifies events, graph edges, and audit trails into a single "action" concept.

## SQLite Durable Object owner

`digital-objects/durable-worker` exports `DurableOwner` for Workers with SQLite
DOs and `nodejs_compat`. The portable wire types and validators live in
`digital-objects/durable-contract`. Existing memory, service and NS exports
keep their 1.x behavior. Allocate a fresh DO namespace for this implementation.
It cannot recover receipts from a legacy memory store or infer unlink history
from previously deleted actions.

Only bind owners to trusted application and reconciliation Workers. Override
`authorize(route, operation)` to consult a separate authority on every request.
The default denies access. Resolve the physical ID, generation and epoch there.
Derive the actor and session at the gateway. Each physical owner accepts one
route, stores records by type and ID and orders **its own** commits by sequence.
Use one writer for a strict namespace order.

`mutate(route, command)` atomically saves the new record, explicit link deltas,
immutable version, action step and receipt. Use a unique action invocation ID
and idempotency key. Retry the exact same command for a lost response. A new
session for the same authenticated actor recovers the original receipt.
`expected` checks the prior record sequence, including tombstones, with
`'0'` for an absent record. `expectedHead` additionally guards against changes
to any record owned by the same writer. A retry returns its original receipt
before either comparison. `get` returns the latest record version. Use `links`
for live edges and `history` for replay. The version journal retains tombstones.

Owners that enable `maxBatchSize` also support `getMany(route, keys)`. Verify
read permission and routing for every `{ type, id }` at the gateway. One read
grant covers up to `maxBatchSize` keys, at most 64, and returns `{ committed, rows }` at one owner head.
Rows preserve order, duplicates, tombstones and `null` for missing records.
Responses above 1 MiB of UTF-8 JSON fail with `batch_too_large`. Guard a
dependent write with `expectedHead: committed` and retry the whole decision
after a head conflict.

History and delivery stop at the largest requested prefix fitting 2 MiB of
serialized UTF-8 rows, including array punctuation. Continue from the last
returned sequence up to the pinned head, even after a short page. Empty
results before that head mean incomplete history. A single over-budget row
raises `journal_page_budget` without advancing delivery. Keep it fenced while
investigating. The bound applies before loading version bodies into JavaScript.

Implement `deliver` for alarm-driven batch sending. After six alarm retries,
wake a pending owner through an external `sweep`. Independently compare
`inspect().committed` with actual sink bytes, including absent suffixes. Replay
missing intervals from `history`. Only trusted reconcilers should advance
`audit` or `publish` with a verified contiguous head. `ack` asserts both.
Backlog credit returns through the lower of these two cursors. The default cap
is 10,000 changes. No acknowledgement deletes history.

Use `sendJournal(stream, route, batch)` from `digital-objects/durable-pipeline`
in `deliver`. It writes one canonical string column called `payload`. Use
`auditJournal(pin, files, prior)` in a separate reconciler with decompressed
private JSON lines for one route in the interval `(prior, pin]`. An absent
`prior` starts at sequence zero. A missing suffix returns `complete: false`.
Malformed, conflicting and out-of-range records throw. See the
[delivery and reconciliation example](../../docs/adr/0013-durable-primitives.md).

### CDC compatibility

The writer emits **journal schema 1**. The schema selects the rules for one
entry. An owner's generation and sequence identify a position. The event name
and the JSON inside `data` belong to the application. Changing a Thing's fields
inside that document does not require a new journal schema.

```ts
import { decodeJournal, auditJournal } from 'digital-objects/durable-pipeline'

// Choose the framing from trusted configuration. Input is decompressed text.
const archive = decodeJournal(rawNDJSON, 'raw')
const delivered = decodeJournal(streamNDJSON, 'payload')
const coverage = auditJournal(pin, privateStreamFiles, prior)
```

- `raw` accepts one canonical journal entry per line. `payload` accepts a
  single-column JSON object or an array of those objects per line. Each
  `payload` holds the canonical entry string. Both accept LF and CRLF.
- Decoding validates the entire file before returning any entries. It preserves
  arrival order and retries. A decoder cannot establish completeness or
  authorize reads. Use the audit with independent heads for that interval.
  The file limit is 16 MiB and 32,768 copies. The audit applies these limits
  across at most 8,192 inputs.
- `readVersion(value)` from `digital-objects/durable-contract` verifies a
  parsed entry. Preserve the original canonical bytes for long-term replay.
  Missing or malformed schema tags are invalid. An unknown positive schema
  or a sealed-segment notice raises `unknown_sink_schema`. Keep the bytes
  and stop advancement. Never skip the row or substitute a default version.
- SQLite history verifies each page against its starting position and the
  stored sequence, route and digest. A gap or broken link stops the entire
  page before delivery. An independent head is still needed to detect a
  missing tail or a rolled-back owner.

The [v1 fixture](https://github.com/dot-org-ai/primitives.org.ai/blob/main/packages/digital-objects/test/fixtures/cdc-v1.json) was generated once with the original
writer from `264d0cf`, also preserved in [`55fa1ae`](https://github.com/dot-org-ai/primitives.org.ai/blob/55fa1ae1d901bc6857460a9d2c7270d97883dd6f/packages/digital-objects/src/durable-contract.ts).
Its four linked rows cover creation, reservation,
unlinking and deletion. The UInt64 maximum is a separate sample. The file
also pins the original head and a legacy ClickHouse projection. Preserve these
values across releases. Add new vectors alongside them.

Before enabling another writer, follow the
[compatibility checks](../../verification/README.md#journal-compatibility).

Before changing routes, drain and permanently `fence` the old writer at a
verified head. Quarantine restorations until a new generation is externally
granted. Automatic relocation and production migration remain disabled.

Run `pnpm --filter digital-objects build` and `pnpm --filter digital-objects
test:owner` to exercise SQLite transactions and alarms in local workerd.

### Exporting receipt evidence before a fence

Use a trusted, authenticated service binding. The gateway must check the
operator's scoped write and operations permissions and resolve the current
physical route through the independent registry. Keep the binding private.
Every `receiptPage(route, pin, after, limit)` call repeats the owner's read
grant. A revoked or permanently fenced route cannot export. The call performs
no migration, mutation, acknowledgement or delivery.

For a recovery copy, pause writes, drain the sink and confirm matching
committed, delivered, audited and published heads against independent evidence.
Persist that exact head for each owner. Later writes do not change an export
pinned to an earlier position on the same route. A generation change requires
a fresh export. Collect the original evidence **before** the route changes.

```ts
import { ZERO, verifyReceiptPage, type Head, type Route } from 'digital-objects/durable-contract'
import type { DurableOwner } from 'digital-objects/durable-worker'

async function* exportEvidence(stub: DurableObjectStub<DurableOwner>, route: Route, pin: Head) {
  let prior: Head = { ...route, seq: '0', digest: ZERO }
  for (;;) {
    const page = await stub.receiptPage(route, pin, prior.seq, 100)
    const rows = page.receipts.length
      ? await stub.history(route, prior.seq, page.receipts.length)
      : []
    verifyReceiptPage(page, pin, prior, rows)
    yield { page, rows }
    if (page.next === null) return
    prior = page.receipts.at(-1)!
  }
}
```

The cursor is an exclusive decimal UInt64. A page admits 1–1,000 requested
receipts and at most 2 MiB of combined version, receipt and key fields before
materialization. A short page can have a continuation. Stop on a missing
position, `receipt_page_budget`, `invalid_receipt_evidence`, a changed
authority or any verification failure. Accept the copy only after reaching
the terminal pin. On interruption resume with the same pin and the last
verified sequence and digest. A response retry at that pin is read-only.

The verifier checks the ordered version chain, scope and route, action,
step, result, sequence and version digest. Each page carries
`sha256(canonical({pin, after, next, receipts}))`. This checksum is unkeyed.
An independent trusted copy of the final head authenticates the journal.
The version digest does **not** bind the original idempotency key or full
command. Compare each receipt to its independently retained original.
For an original authenticated command, omit only `session` and compute
`sha256(canonical(intent))` including the actor to check `inputHash`. Early
preview receipts used the whole original command including its original
session. Export preserves their exact hash.

Keep the export private, encrypt it and authenticate its manifest separately.
Business keys and order references can be sensitive. Never use a credential
as a business identifier. Exclude tokens and binding configuration. Journal
rows include private content and session metadata. The evidence API exposes
no command import or mechanism to create, unfreeze or reroute a writer.

### Effects outside the owner

A receipt proves what the owner committed. It cannot prove that a card was charged. If a process
stops between the charge and its receipt, a plain retry may charge twice.
`digital-objects/durable-effects` records the intent and a budget reservation before the call, and
one outcome after it.

```ts
import { createEffectRunner } from 'digital-objects/durable-effects'

const effects = createEffectRunner({
  owner, // a DurableOwner with maxBatchSize of at least 2, or its stub
  route,
  actor,
  session,
  replaces: null, // the previous route, after a move
  authorize: (effect) => grants.check(effect), // 'granted', 'denied' or 'waiting'
  provider: (operation, version) => providers[`${operation}@${version}`],
})

await effects.setLimit('cards/2026-12', { currency: 'USD', amount: '10000' })
const effect = await effects.run({
  key: 'order-7/charge',
  operation: 'Card.charge',
  version: 'v1',
  input: { order: 'order-7' },
  reserve: { budget: 'cards/2026-12', currency: 'USD', amount: '250' },
})
```

`run` starts the Action or recovers it, so repeat it after any error. Give the key a business
meaning and keep it for retries. A workflow step does not replace this, because a step whose result
was never stored runs again.

| The same key with | Result |
| --- | --- |
| The same arguments, from any session, process, batch or release | The one Action, under the version that accepted it |
| Other arguments, or another actor | `idempotency_conflict` |

A new key is a new Action, even with equal arguments.

The provider declares `idempotentForMs`, which is how long it deduplicates a repeated key. Within
that time an unanswered call is repeated with the same provider key, after checking the grant again.
After it, or with 0, the call is never repeated. The effect stays `active` with the reason
`awaiting-evidence` until `lookup` finds a receipt or `reconcile` supplies evidence:

```ts
await effects.reconcile('order-7/charge', { outcome: 'absent', source: 'statement:2026-12-22' })
```

Statuses are those of `digital-objects/action-status`. Only a provider receipt or `reconcile` gives
`completed`. A reply without a usable receipt, or one that costs more than was reserved, also awaits
evidence. A `waiting` grant leaves the effect `pending`. A denied grant makes a pending effect
`refused` and releases its reservation. If the provider may already have acted, denial stops further
calls and the effect awaits evidence. The one exception is a caller that is denied while another
one starts the effect: it gets the effect as it is, and the next retry checks the grant again.

If a receipt arrives after an effect was recorded as `failed`, `run` throws `outcome_conflict` and
keeps the receipt in `conflict`. The budget is not adjusted. A person has to resolve it.

The host has these duties:

- Throw `EffectRejected` only if the provider states that the key has no effect and never will.
  Every other error is treated as ambiguous.
- Authenticate reconciliation evidence, and who may call `reconcile` and `setLimit`.
- Never pass on commands for the types `Effect`, `EffectBudget` and `EffectCarry` from a caller.
- Keep a provider for each version until its Actions have ended.
- Name the period in the budget ID. A new period is a new budget.

**Moving to a new route.** Copy the other records first, drain the old owner, then call
`carryEffects(from, to)`. It copies every key and budget, fences the old owner permanently and only
then lets the new one act. Pass the old route as `replaces`. Until the move completes, the new
runner throws `effects_not_carried`. Repeat the call after any failure. Tenant and environment
cannot change.

**Checking the result.** `auditEffects(pin, rows, statement, prior)` replays the whole journal and
compares it with the provider's own statement. It rejects a completion without a receipt, without
evidence, or without its own statement line, and any reservation that does not balance. `unmatched`
lists charges that have no completed effect yet.

### Reservations and SQLite upgrade

Reserve against integer `remaining` and `next` fields. An accepted sale records the
print in its receipt, claims the order and advances the lowest safe next print
for that type and ID. These changes share the journal transaction. Removing a
`reservedBy` link, deleting a record or restoring data at the same key cannot
release either claim. Replenish inventory with a next value at least as high as
all prior post-sale values. Keep an original sale key and command for retries.
A manual import of `reservedBy` requires safe post-sale counters and enough new
print numbers for all newly claimed orders. Copy complete claim history when
restoring a generation. A snapshot can omit sales whose links were removed.

For prior SQLite owners, the first authorized mutation after the upgrade
backfills `owner_print_floors` and missing order IDs from immutable history.
Each attempt scans at most 64 positions and processes at most 1 MiB of version
and receipt bodies, except that a larger first record is processed alone.
The progress row in `owner_claim_migration` commits with the claims. Retry the
same command on `reservation_migration_pending` until the final page completes.
No business write takes effect while progress is incomplete. Historical reads
stay available. Completed owners check one migration row on the first write of
a new wake and perform indexed lookups thereafter.

Stop on `reservation_history_gap`. Compare the journal with the externally
acknowledged head and restore the full verified prefix before reopening writes.
Malformed imported counters or contradictory historical sales quarantine that
record with a floor of -1. Reconcile against the original receipts under an
external fence. Never clear that floor, truncate history or roll back to a
writer that does not maintain the claims. Keep affected writes disabled during
application rollback until a compatible owner is in place.

## Core Concepts

### Nouns and Things

**Nouns** define entity types. **Things** are instances of nouns.

```typescript
import { createMemoryProvider } from 'digital-objects'

const provider = createMemoryProvider()

// Define a noun (entity type)
const postNoun = await provider.defineNoun({
  name: 'Post',
  description: 'A blog post',
  schema: {
    title: 'string',
    body: 'markdown',
    publishedAt: 'datetime?',
  },
})

// Linguistic forms are auto-derived:
// postNoun.singular = 'post'
// postNoun.plural = 'posts'
// postNoun.slug = 'post'

// Create a thing (entity instance)
const post = await provider.create('Post', {
  title: 'Hello World',
  body: '# Welcome\n\nThis is my first post.',
})
```

`Noun()` also records each noun in a registry shared by the whole process. To give nouns to one `$` only, build them with `defineNoun` and extend it:

```typescript
import { $ } from 'business-as-code'
import { defineNoun, nouns } from 'digital-objects'

const crm = $.extend(nouns([defineNoun('Contact', { name: 'string!', qualify: 'Qualified' })]))
crm.nouns.get('Contact')?.plural // 'contacts'
```

### Verbs and Actions

**Verbs** define action types. **Actions** represent events, graph edges, and audit records - unified.

```typescript
// Define a verb
const publishVerb = await provider.defineVerb({
  name: 'publish',
  inverse: 'unpublish',
})

// Conjugations are auto-derived:
// publishVerb.action = 'publish'     (imperative)
// publishVerb.act = 'publishes'      (3rd person)
// publishVerb.activity = 'publishing' (gerund)
// publishVerb.event = 'published'     (past participle)
// publishVerb.reverseBy = 'publishedBy'
// publishVerb.reverseAt = 'publishedAt'

// Perform an action (creates an event + edge)
const action = await provider.perform(
  'publish',      // verb
  author.id,      // subject (who/from)
  post.id,        // object (what/to)
  { featured: true } // metadata
)
```

### Actions as Graph Edges

Actions form a directed graph. Use `related()` and `edges()` for traversal:

```typescript
// Get all things this author has published
const publishedPosts = await provider.related(author.id, 'publish', 'out')

// Get who published this post
const publishers = await provider.related(post.id, 'publish', 'in')

// Get all relationships (both directions)
const allRelated = await provider.related(post.id, undefined, 'both')

// Get edge details (the actions themselves)
const publishActions = await provider.edges(author.id, 'publish', 'out')
```

## DO() Definitions

`DO()` describes the records of a Durable Object. `bind()` returns the definition with its records in one storage. Keep that result and use it, because all Durable Objects of an isolate share a definition in a module:

```typescript
import { DurableObject } from 'cloudflare:workers'
import { DO, type DOStorage } from 'digital-objects'

const Startup = DO({ $type: 'Startup', name: 'Name of the startup' })

const toStorage = ({ kv }: DurableObjectStorage): DOStorage => ({
  get: <T>(key: string) => kv.get<T>(key) ?? null,
  put: (key, value) => kv.put(key, value),
  delete: (key) => kv.delete(key),
  list: (options) => new Map(kv.list(options)),
})

export class StartupObject extends DurableObject {
  startups: typeof Startup

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // One adapter for each instance of the class
    this.startups = Startup.bind(toStorage(ctx.storage))
    // Only needed for async migrations
    ctx.blockConcurrencyWhile(() => this.startups.ready())
  }

  add(id: string, name: string) {
    return this.startups.create(id, { name })
  }
}
```

`Startup.create()` also works after `bind()`, but only until a second object binds `Startup`. It throws then. Until then it also works after that object restarts, unless its `$bound` was lost: after `deleteAll()`, or if the constructor failed for another reason. The definition itself then throws. What `bind()` returns always works.

- `bind()` returns a copy, so assignments such as `Startup.$version = 5` after it do not reach that copy.
- An extension of what `bind()` returns, such as `startups({ … })`, has no storage until you bind it too. Until then it keeps its records in memory.
- A subclass of `DigitalObjectDefinition` with `#private` fields does not work with `bind()`, because the copy does not have them.
- Tests that bind one definition of a module to a new storage each time must use what `bind()` returns.

## Linguistic Derivation

The package automatically derives linguistic forms from base words.

### Noun Derivation

```typescript
import { deriveNoun, pluralize, singularize } from 'digital-objects'

deriveNoun('Post')      // { singular: 'post', plural: 'posts', slug: 'post' }
deriveNoun('BlogPost')  // { singular: 'blog post', plural: 'blog posts', slug: 'blog-post' }
deriveNoun('Person')    // { singular: 'person', plural: 'people', slug: 'person' }

pluralize('category')   // 'categories'
pluralize('child')      // 'children'
singularize('posts')    // 'post'
```

### Verb Derivation

```typescript
import { deriveVerb } from 'digital-objects'

deriveVerb('create')
// {
//   action: 'create',
//   act: 'creates',
//   activity: 'creating',
//   event: 'created',
//   reverseBy: 'createdBy',
//   reverseAt: 'createdAt'
// }

deriveVerb('write')
// {
//   action: 'write',
//   act: 'writes',
//   activity: 'writing',
//   event: 'written',        (irregular)
//   reverseBy: 'writtenBy',
//   reverseAt: 'writtenAt'
// }
```

## Providers

**Several customers in one process:** give each Noun its store, `Noun('Deal', { title: 'string' }, { provider })`, and make the Nouns for each customer. `setProvider()` and `setProviderFactory()` set one store for the whole process, so with them a call can write to the store of another customer. `setEntityRegistry()` and `subscribeToEvents()` are for the whole process too: hooks get the entities that were registered last, and each subscriber gets the events of every customer.

### MemoryProvider

In-memory implementation for testing and development:

```typescript
import { createMemoryProvider, MemoryProvider } from 'digital-objects'

// Factory function
const provider = createMemoryProvider()

// Or instantiate directly
const provider = new MemoryProvider()

// Clean up
await provider.close()
```

### NS (Namespace Durable Object)

SQLite-backed implementation for Cloudflare Workers. Each namespace is one
Durable Object, named by the namespace itself.

Callers never choose the namespace. A Worker that serves one namespace reads it
from the `NS_NAMESPACE` variable:

```jsonc
// wrangler.jsonc
{
  "main": "src/worker.ts",
  "durable_objects": { "bindings": [{ "name": "NS", "class_name": "NS" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["NS"] }],
  "vars": { "NS_NAMESPACE": "shop" }
}
```

```typescript
// src/worker.ts
export { NS, default } from 'digital-objects/ns'
```

This handler does not authenticate anyone. Whoever can send it a request can read
and change that namespace, so set `workers_dev` to `false`, add no public route
and call it over a service binding, or put an authenticating proxy in front.

A host with several tenants authenticates each caller and supplies a grant.
`authorize` runs on every request, so revoked access stops at once:

```typescript
import { fetchNamespace, type Env } from 'digital-objects/ns'
export { NS } from 'digital-objects/ns'

export default {
  async fetch(request: Request, env: Env) {
    const session = await authenticate(request)
    if (!session) return new Response('Unauthorized', { status: 401 })
    return fetchNamespace(request, env, {
      namespace: session.namespace, // from the verified session, never from request input
      authorize: () => sessions.isActive(session.id),
    })
  },
}
```

The namespace is the whole boundary. Tenants that are granted the same name share
its data, so give each tenant, environment and branch its own.

| Response | Cause |
|----------|-------|
| `500 NAMESPACE_NOT_CONFIGURED` | `NS_NAMESPACE` or the grant's namespace is missing or malformed |
| `403 NAMESPACE_DENIED` | `authorize` did not return `true`, or `?ns=` names another namespace |
| `400 INVALID_NAMESPACE` | `?ns=` is not 1-64 letters, digits, hyphens or underscores |

`DigitalObjectsWorker` in `digital-objects/worker` follows the same rules over RPC.
`open()` serves `NS_NAMESPACE` and refuses any other name. A host with several
tenants constructs `new DigitalObjectsService({ namespace, authorize })`. This
service keeps its data in memory.

#### Upgrading

Earlier versions opened whichever namespace the caller put in `?ns=`, or `default`
when it sent none. Object names have not changed, so no data moves. Keep the same
Worker name, binding and migrations, then:

- **One namespace.** Set `NS_NAMESPACE` to the name you already use. If callers
  never sent `ns`, that is `default`.
- **Several namespaces.** Replace the default handler with a host like the one
  above. Grant each caller the name its data is stored under.

Until you do one of these, every request fails with `NAMESPACE_NOT_CONFIGURED`.
`NSClient` now omits `ns` when you give it no `namespace`, and the server uses the
granted one. Upgrade clients that rely on the old default, because they still send
`ns=default`. A client that names a namespace must name the granted one.

A Worker that selects the object itself with `env.NS.idFromName(name)` is
unaffected by the upgrade. Check that `name` does not come from the request.

#### HTTP API

```typescript
// POST /nouns        - Define a noun
// GET  /nouns/:name  - Get a noun
// GET  /nouns        - List nouns
// POST /verbs        - Define a verb
// POST /things       - Create a thing
// GET  /things/:id   - Get a thing
// PATCH /things/:id  - Update a thing
// PUT /things/:id    - Create a thing or replace all of it
// DELETE /things/:id - Delete a thing
// POST /actions      - Perform an action
// GET  /related/:id  - Get related things
// GET  /export/things and /export/actions - A page of an export, after ?after=
```

### NS Client

HTTP client for accessing NS from other services:

```typescript
import { createNSClient } from 'digital-objects'

const client = createNSClient({
  baseUrl: 'https://ns.example.com',
  // Send the credentials that your host authenticates
  fetch: (input, init) => {
    const headers = new Headers(init?.headers)
    headers.set('authorization', `Bearer ${token}`)
    return fetch(input, { ...init, headers })
  },
})

const post = await client.create('Post', { title: 'Hello' })
```

`namespace` is optional. It states which namespace the client expects, and the
server refuses the request with a 403 if the caller was granted another.

## R2 Persistence

Backup, restore, and export functionality using Cloudflare R2.

### Snapshots

```typescript
import { createSnapshot, restoreSnapshot } from 'digital-objects'

// Create a full snapshot
const result = await createSnapshot(provider, r2, 'my-namespace', {
  timestamp: true, // Include timestamp in filename
})
// result.key = 'snapshots/my-namespace/1234567890.json'

// Restore from snapshot
await restoreSnapshot(provider, r2, 'my-namespace')
// or specify a snapshot key:
await restoreSnapshot(provider, r2, 'my-namespace', 'snapshots/my-namespace/1234567890.json')
```

A provider can refuse a record that another one accepted, for example because it is too large for a
row of a Durable Object. The restore then stops, and the error names the record. The same holds for
`replayWAL()` and `importJSONL()`.

A backup from a newer version can hold records of a type that this version does not know.
`restoreSnapshot()`, `importJSONL()` and `importFromR2()` skip them, and say how many there were:

```typescript
const { skipped, newerVersion } = await restoreSnapshot(provider, r2, 'my-namespace')
// skipped = { later: 2 }, or undefined if nothing was skipped
// newerVersion = 2, or undefined. If it is set, something new in the snapshot can be lost

// Or refuse such a backup before anything is written
await importJSONL(provider, jsonl, { strict: true })
await restoreSnapshot(provider, r2, 'my-namespace', undefined, { strict: true })
```

With `strict`, both check the whole backup before they write anything. They refuse a type that this
version does not know, and a record without a field that it needs, such as a thing without a noun. An
import also refuses a line that is not valid. A snapshot is also refused if a newer version made it. An
import holds the lines of a stream in memory, and stops reading at the first bad one. The provider can
still refuse a record later, for example because it is too large, or with `NSClient` because its data is
no object, such as a text or a list. Then the records before it stay.
`replayWAL()` always stops at an entry of an unknown type.

### Write-Ahead Log (WAL)

```typescript
import { appendWAL, replayWAL, compactWAL } from 'digital-objects'

// Append operation to WAL
await appendWAL(r2, 'my-namespace', {
  type: 'create',
  noun: 'Post',
  id: post.id,
  data: post.data,
  timestamp: Date.now(),
})

// A field that is undefined in an update is removed, also when the entry is replayed
await appendWAL(r2, 'my-namespace', {
  type: 'update',
  id: post.id,
  data: { subtitle: undefined },
  timestamp: Date.now(),
})

// Replay the WAL entries that the snapshot does not cover
const replayed = await replayWAL(provider, r2, 'my-namespace', snapshot)

// Delete the WAL entries that it covers
const deleted = await compactWAL(r2, 'my-namespace', snapshot)
```

Await each append before the next write to the same records. This matters most for an action that is
deleted soon: if its `perform` entry is written only after its `deleteAction` entry, and a snapshot
starts between the two, a replay on top of that snapshot brings the action back without an error.

### JSONL Export/Import

```typescript
import { exportJSONL, exportLines, importJSONL, exportToR2, importFromR2 } from 'digital-objects'

// Export to string
const jsonl = await exportJSONL(provider)

// Import from string
const stats = await importJSONL(provider, jsonl)
// stats = { nouns: 5, verbs: 3, things: 100, actions: 250 }

// Export line by line, without holding everything in memory
await importJSONL(otherProvider, exportLines(provider))

// Export directly to R2
await exportToR2(provider, r2, 'exports/backup.jsonl')

// Import directly from R2
await importFromR2(provider, r2, 'exports/backup.jsonl')
```

Exports and snapshots hold every noun, verb, thing and action that stays from start to end. They
are not a moment in time: what is written meanwhile may be missing. See
[R2 Persistence](https://primitives.org.ai/digital-objects/r2-persistence#what-an-export-holds).

## ai-database Adapter

Use digital-objects as a storage backend for ai-database:

```typescript
import { createMemoryProvider, createDBProviderAdapter } from 'digital-objects'

const doProvider = createMemoryProvider()
const dbProvider = createDBProviderAdapter(doProvider)

// Now use ai-database's interface
const user = await dbProvider.create('User', undefined, {
  name: 'Alice',
  email: 'alice@example.com',
})
// Returns: { $id: 'uuid', $type: 'User', name: 'Alice', email: '...' }

// Get by ID
const found = await dbProvider.get('User', user.$id)

// List with filters
const admins = await dbProvider.list('User', {
  where: { role: 'admin' },
  orderBy: 'name',
  limit: 10,
})

// Create relationships
await dbProvider.relate('User', user.$id, 'author', 'Post', post.$id)

// Query relationships: the type is that of `user`, and the result has every type
const userPosts = await dbProvider.related('User', user.$id, 'author')
```

Without a `limit`, `list()`, `search()` and `related()` return every record. `list()` and `search()`
then read from a stable position, so if a record is deleted during the read, no other is skipped.
`related()`, a call with `orderBy`, and a provider without `exportPage()` read page by page from an
offset: there a deletion during the read can skip another record. A call with a `limit` of at most
1,000 is one read. A provider of your own can have a lower limit per call, but not below 100: the
adapter takes a shorter page for the last one.

`search()` with `fields` reads every record of the type that meets `where`, and looks in those fields.

A `search()` with an `orderBy` on `NS` sorts in memory, and holds up to 2 × (`offset` + `limit`)
records while it reads. With large records, keep the offset small, or export without an order.

## Type Definitions

### Noun

```typescript
interface Noun {
  name: string        // 'Post'
  singular: string    // 'post'
  plural: string      // 'posts'
  slug: string        // 'post' (URL-safe)
  description?: string
  schema?: Record<string, FieldDefinition>
  createdAt: Date
}
```

### Verb

```typescript
interface Verb {
  name: string        // 'create'
  action: string      // 'create' (imperative)
  act: string         // 'creates' (3rd person)
  activity: string    // 'creating' (gerund)
  event: string       // 'created' (past participle)
  reverseBy?: string  // 'createdBy'
  reverseAt?: string  // 'createdAt'
  inverse?: string    // 'delete'
  description?: string
  createdAt: Date
}
```

### Thing

```typescript
interface Thing<T = Record<string, unknown>> {
  id: string
  noun: string        // References noun.name
  data: T
  createdAt: Date
  updatedAt: Date
}
```

### Action

```typescript
interface Action<T = Record<string, unknown>> {
  id: string
  verb: string        // References verb.name
  subject?: string    // Thing ID (actor/from)
  object?: string     // Thing ID (target/to)
  data?: T            // Payload/metadata
  status: ActionStatus
  createdAt: Date
  completedAt?: Date
  reason?: string     // Why it is pending, or why it ended
  approval?: 'approved'
}

type ActionStatus = 'pending' | 'active' | 'completed' | 'failed' | 'cancelled' | 'refused'
```

This is the only Action status list. `digital-objects/action-status` exports it, with
`normalizeActionStatus` to read the words used before it. The mapping is in
[ADR 0016](../../docs/adr/0016-action-status-and-business-primitives.md).

### Field Types

```typescript
type FieldDefinition =
  | 'string' | 'number' | 'boolean' | 'date' | 'datetime' | 'json' | 'markdown' | 'url'
  | `${string}.${string}`      // Relation: 'Author.posts'
  | `[${string}.${string}]`    // Array relation: '[Tag.posts]'
  | `${PrimitiveType}?`        // Optional field
```

## Schema Validation

Digital Objects provides runtime schema validation with clear, actionable error messages.

### Enable Validation

Validation is opt-in. Pass `{ validate: true }` to `create()` or `update()`:

```typescript
// Define a noun with schema
await provider.defineNoun({
  name: 'User',
  schema: {
    email: { type: 'string', required: true },
    age: 'number',
    bio: 'string?', // Optional
  },
})

// Validation enabled - will throw on errors
await provider.create('User', { name: 'Alice' }, undefined, { validate: true })
// Error: Validation failed (1 error):
//   - Missing required field 'email'
```

### Pre-flight Validation

Use `validateOnly()` to check data before attempting operations:

```typescript
import { validateOnly } from 'digital-objects'

const schema = {
  email: { type: 'string', required: true },
  age: 'number',
}

const result = validateOnly({ age: '25' }, schema)

if (!result.valid) {
  console.log('Errors:', result.errors)
  // [
  //   {
  //     field: 'email',
  //     message: "Missing required field 'email'",
  //     code: 'REQUIRED_FIELD',
  //     expected: 'string',
  //     received: 'undefined'
  //   },
  //   {
  //     field: 'age',
  //     message: "Field 'age' has wrong type: expected number, got string",
  //     code: 'TYPE_MISMATCH',
  //     expected: 'number',
  //     received: 'string',
  //     suggestion: 'Convert to number: 25'
  //   }
  // ]
}
```

### Error Codes

| Code | Description |
|------|-------------|
| `REQUIRED_FIELD` | A required field is missing or null |
| `TYPE_MISMATCH` | Value has wrong type for the field |
| `INVALID_FORMAT` | Value format doesn't match expected pattern |
| `UNKNOWN_FIELD` | Field not defined in schema (future feature) |

### Suggestions

Validation errors include helpful suggestions when possible:

```typescript
// String that looks like a number
{ age: '25' }
// suggestion: "Convert to number: 25"

// Number when string expected
{ name: 42 }
// suggestion: 'Convert to string: "42"'

// String boolean
{ active: 'true' }
// suggestion: "Convert to boolean: true"

// Wrong type for array
{ tags: 'single-tag' }
// suggestion: "Wrap value in an array: [value]"

// Wrong type for date
{ createdAt: 1705312800000 }
// suggestion: "Provide a valid ISO 8601 date string"
```

## Installation

```bash
npm install digital-objects
```

## License

MIT
