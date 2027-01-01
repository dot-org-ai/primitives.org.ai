> SKETCH — exploration, not a decision.

# Cloudflare K2: should `ai-workflows` or `ai-database` account for it?

Date: 2026-11-15. Prompt: the owner pointed at https://developers.cloudflare.com/k2/ and asked whether
either package should account for it. Nothing was installed, committed or changed besides this file.

**Short answer: no change to either package.** K2 is a Kafka-shaped event log, not a database and not
a workflow engine. The one place it could ever slot in (`ai-database`'s analytical fan-out) already
has a port. Revisit when K2 ships message keys and push Worker consumers.

**Revised the same day** after the owner pushed on price and confirmed consumption: see the last
section. The `ai-database` verdict moved; the `ai-workflows` verdict stands with one addition.

Marker key: **[P]** read today in Cloudflare's docs (the full text at
https://developers.cloudflare.com/k2/llms-full.txt, read directly, not summarized);
**[B]** Cloudflare's launch blog, read through a summarizing fetcher; **[U]** not verified.

## 1. What K2 is

K2 is "a durable log": producers append records to a **stream**, K2 keeps them for a retention
period, and consumers read them through **subscriptions**, each of which tracks its own position, so
several independent applications can read the same records and a new one can replay retained
history. **[P]** https://developers.cloudflare.com/k2/ · `/k2/concepts/`

| Fact | Value | Source |
|---|---|---|
| Status | **Public beta**, Workers Paid only; launched 2026-10-01 | [P] `/k2/`; [B] https://blog.cloudflare.com/cloudflare-k2-streams/ |
| Built on | "a partitioned, durable log on top of R2"; it began as the ingestion layer of Pipelines | [B] |
| Record | `content` (bytes) + optional string `headers`; max ~1 MB; server-assigned timestamp | [P] `/k2/features/produce/` |
| Produce | Worker binding `send()` or HTTP `POST /produce`; a batch (max 5 MB) is atomic | [P] same |
| Consume | **HTTP polling only**: `POST /subscriptions/:id/consume` leases a batch for 5 minutes; then `ack`, `nack` or `extend` | [P] `/k2/features/consume/` |
| Delivery | At least once per subscription. **No dedup** on produce or consume. **Batch-level ack only** | [P] `/k2/reference/delivery-guarantees/` |
| Ordering | "does not guarantee the order in which records are processed across workers that share a subscription"; no message keys | [P] same; keys are roadmap [B] |
| Retention | 1 hour to 30 days (default 7); expiry applies whether or not a record was consumed | [P] `/k2/configuration/` |
| Limits | **20 streams per account**; 10 GB per account in beta; 30 MB/s per stream; 100 subscriptions per stream; 128 leases per subscription | [P] `/k2/platform/limits/` |
| Latency | About 1 s produce latency at p99, from batching into R2 segments | [B] |
| Pricing | $0.04/GB produced, $0.04/GB consumed (per subscription), $0.02/GB-month retained. **Not billed during beta**; 30 days' notice | [P] `/k2/platform/pricing/` |
| Roadmap | Message keys and key ordering, push-based Worker consumers, a low-latency "Express" tier, Kafka client compatibility, higher throughput | [B] |
| Open source / self-host | Not stated anywhere I read. Treat as closed and Cloudflare-only | [U] |
| Local dev | No K2 row in the local-bindings table at `/workers/development-testing/bindings-per-env/`; K2's own pages do not mention `wrangler dev` or Miniflare | [U] |
| AI / agents | Nothing. The only nod is "building machine learning features" as one consumer of a fan-out | [P] `/workers/platform/storage-options/` |

The produce side, verbatim from the docs (`/k2/features/produce/`):

```ts
// wrangler.jsonc:  "k2": [{ "binding": "ORDERS", "stream": "<STREAM_ID>" }]
const result = await env.ORDERS.send([
	{
		content: encoder.encode(JSON.stringify(event)),
		headers: { "event-type": "order.created" },
	},
]);
if (!result.success) {
	console.error(`Produce failed: ${result.error.message}`);
}
```

`send()` returns a result and does not throw. Error `10212` has an unknown outcome ("may or may not
have been stored"), so producers that retry create duplicates. **[P]**

**Relation to other Cloudflare primitives.**

- **Queues**: Cloudflare's own rule is "Use Queues when each message is a unit of work that needs to
  be completed, retried, and tracked individually. Use K2 when you produce and consume records in
  bulk". Queues keeps delays, per-message retry and dead-letter queues; K2 has none of them. **[P]**
  `/workers/platform/storage-options/`
- **Pipelines** (now "Basin Pipelines"): complement. Pipelines is recommended for landing data in R2
  or Iceberg; K2 for custom processing or other destinations. **[B]**
- **R2**: K2 is built on it. **[B]**
- **Durable Objects, DO SQLite, facets, D1, KV, Workflows, Vectorize, Hyperdrive, Agents SDK,
  Dynamic Workers**: the K2 docs and blog do not mention any of them. It replaces none. It is listed
  as a separate row, "Event streaming", in the storage chooser. **[P]**

## 2. What the two packages have today

`ai-workflows` (main):

- `DurableExecutionAdapter` (`src/durable-execution.ts`): `run / step / sleep / sleepUntil /
  waitForEvent / schedule`. Kinds: in-process, cloudflare, vercel-wdk (ADR 0004).
- `StateMachineStorage` (`src/state-machine/storage.ts`): snapshot, per-machine append-only event log
  (`appendEvent / getEvents`, monotonic `seq`), timers. Kinds: in-memory, durable-object, postgres
  (ADR 0011).
- `EventBusPort` (`src/state-machine/event-bridge.ts`): `register / remove / send`, defaulting to the
  in-process `on`/`send` bus (`src/send.ts`). ADR 0011 forbids new event primitives.
- `DatabaseProvider.emit` and `EventsAPI.list/replay` (`src/database-context.ts`): event storage is
  delegated to the database.
- On PR #26/#28: `runCascade` with `GeneratePort / AdmitPort / StorePort` (`src/cascade/types.ts`).

`ai-database` (main, plus `feat/aip-jo1o-findorcreate-wiring`):

- `DBProviderPort` with `VectorSearchPort`, `AnalyticsPort`, SVO actions (`src/db-provider-port.ts`);
  the branch adds `FullTextSearchPort` (`tsvector`, `keyLookup`) and `find-or-create.ts`
  (`FindOrCreateBackend`, `createLiveDBFindBackend` over pg + ClickHouse).
- `AnalyticalEmitter` (`src/cascade-write-strategy.ts:365`): a post-commit, fire-and-forget hook. Its
  one implementation is `createPipelinesIcebergEmitter` (`src/pipelines-iceberg-emitter.ts`), which
  already assumes at-least-once and relies on content-hashed ids for dedup.
- `EventBridge` (`src/eventbridge.ts`): typed to a Cloudflare **Queues** binding (`send`,
  `sendBatch`, `delaySeconds`), with DLQ and retry counting.
- `events.on / emit / list / replay` (`src/events.ts`), served from the provider's own store.

## 3. Fit against the ports

| Port | Could K2 sit behind it? | Why |
|---|---|---|
| `DurableExecutionAdapter` | **No** | K2 has no step memoization, sleep, timers or signals. It moves bytes |
| `StateMachineStorage` event log | **No** | Needs read-by-`machineId`, a per-machine `seq`, and retention for the life of the machine. K2 has no keys, no read-by-key, 20 streams per account and a 30-day ceiling |
| Pull work orders (`WorkOrder.leaseExpiresAt`, today's sketch) | **No**, despite the shared word "lease" | Orders are accepted one at a time, through a gate, keyed by `orderId`. K2 acks whole batches and cannot address a record |
| `EventBusPort` / `send` | Only as an outbound tee | In-process delivery must stay synchronous and ordered. As a transport between Workers, Queues fits better (push consumers, per-message retry, delay). K2 inbound means a polling loop on a cron or alarm |
| `runCascade` queue | **No** | It is a unit-of-work queue: each ref is admitted, generated and stored individually. That is Queues' side of Cloudflare's own rule |
| `DBProviderPort`, vector, full-text, findOrCreate backend | **No** | K2 has no query, no key lookup, no index |
| `EventBridge` | **No** | Its contract is Queues semantics (`delaySeconds`, DLQ, attempts). K2 offers none |
| `events.list / replay` | **No** | Replay must reach back past 30 days and filter by event name. The database serves it |
| `AnalyticalEmitter` | **Yes, as a second adapter** | Same shape as the Pipelines emitter: lower rows to JSON bytes, `send()` a batch, swallow failures |

The only real fit is the last row, and it is narrow. K2 earns its place over Pipelines only when
**more than one independent consumer** needs the same cascade write stream (say an Iceberg sink, a
ClickHouse ingester and a re-embedding job) or when a consumer added later must replay recent
history. With one sink, Pipelines is the documented choice and is already wired.

## 4. Verdicts

**`ai-workflows`: just don't design against it. No port, no adapter.** *(Stands after the
follow-up, with one addition: K2 is the cheaper home for an observer tap on the event stream.)*

- K2 duplicates nothing here and replaces nothing. ADR 0004's backends are execution engines; K2 is
  transport.
- The package already has the seam a durable bus would use (`EventBusPort`). If a cross-Worker bus is
  ever wanted, Cloudflare's own guidance points at Queues for it, not K2.
- Layering agrees: `ai-workflows` is Layer 0 and should not learn a vendor's log format.

**`ai-database`: the port already exists; do not adopt now.** *(Revised in the follow-up section:
K2 is the right backend for the first downstream consumer that must confirm it saw every record, and
that needs a reliable-emit mode the current port does not have.)*

- `AnalyticalEmitter` is the port. A K2 emitter would be one new file beside
  `pipelines-iceberg-emitter.ts`, no change to `CascadeWriteStrategy`, no new package.
- Reasons to wait: beta; no billing yet and prices "may change"; no documented local dev, so it
  cannot run under the Miniflare-based tests **[U]**; consumers are HTTP polling only; 20 streams and
  10 GB per account; and nobody has asked for a second consumer of the analytical stream.
- Cost is not the obstacle. At the published rates a 100 GB/month stream with three subscriptions is
  $16.50. **[P]**

**Things in the current design that would make K2 hard later.** I found none that need action:

1. *Idempotent consumers.* K2 never dedups and has unknown-outcome produce errors. The analytical
   path already keys on content-hashed ids. Keep that true for anything new that crosses a transport.
2. *No reliance on per-entity order downstream.* K2 has no keys today. The emitter's rows carry
   `updated_at` and are upserted by id, which tolerates reordering. Do not add a consumer that needs
   "all events for entity X in order" from a shared stream.
3. *Row size.* A record is capped at ~1 MB including headers. A Thing with a very large `data` blob
   would be rejected. Worth a size guard in any emitter, Pipelines included (its limit is **[U]**).
4. *Stream count.* 20 per account rules out a stream per tenant, per cascade or per Noun. Any future
   design would be one or two shared streams with tenant and type in `headers`.

Not a K2 issue, but noticed: `EventBusPort` is injectable only in the state-machine bridge; the
`$.on` / `send` path in `src/send.ts` uses a module-level bus. If any durable transport is wanted
later, that is the place a seam would go. I did not audit whether bus events carry a stable id.

## 5. Bearing on the business-as-code runtime sketch

None. `2026-11-15-business-as-code-runtime-substrate.md` puts the event log, ledger and work orders
in the `BusinessHost` Durable Object's own SQLite, where they are transactional with the state change
and serialized by the object. K2 cannot replace that (about 1 s produce latency, no transactions, no
read-by-key), and three of the sketch's rules argue against leaning on it:

- "The contract is the Workers API as workerd implements it." K2 is a hosted product with no
  documented local or self-hosted form **[U]**, so it would break the dev and on-prem columns.
- Loaded tenant code gets no bindings except the `$` stub. A K2 binding could only live in the host.
- 20 streams per account cannot map to one per business.

The one plausible future use is on the managed platform, outside this repo: the host tees ledger and
audit events into one shared stream, tenant in a header, for warehouse, alerting and billing
consumers. That is a platform decision and needs nothing from the packages here.

## 6. Smallest concrete step

**None now.** If a second consumer of the analytical stream appears, write
`createK2AnalyticalEmitter` in `packages/ai-database/src/` against a structural
`K2StreamBindingLike { send(records: { content: Uint8Array; headers?: Record<string, string> }[]):
Promise<{ success: boolean; error?: { retryable: boolean } }> }`, mirroring
`PipelinesStreamBindingLike`. About a hundred lines and a fake-binding test.

Revisit triggers, any one of which changes the picture:

- **Push-based Worker consumers** ship. K2 then becomes a real candidate for change-data fan-out.
- **Message keys with key ordering** ship. Per-entity and per-tenant ordering on a shared stream
  becomes possible.
- K2 appears in the local-bindings table, or in workerd/celld.
- GA with final pricing.

## 7. Not verified

- Local dev support, open-source status and self-hosting: absent from every page read, not denied.
- The blog post was read through a summarizer; its quotes are as relayed. The promised "technical
  deep dive" on partitions and consistency is not out, so durability internals are unknown.
- Ordering for a single consumer on a subscription: the docs only disclaim order "across workers".
- No K2 changelog entry found (`/changelog/product/k2/` returned 404). GA date unknown.
- The REST API reference (`/api/.../k2`) was not read; offsets and seek do not appear in the guides.
- Record-size limit of Pipelines, for the comparison in §4.

## Cost and confirmed consumption (follow-up)

The owner's reaction to §4: "compare the cost here though … I suspect K2 will be orders of magnitude
cheaper … but unlike Pipelines allow confirmed consumption." Both points are substantially right, and
the first draft under-weighted them. All prices below were read today from the `index.md` form of
each Cloudflare pricing page, directly, not through a summarizer.

### Price sheets

| Product | Rates | Source |
|---|---|---|
| **K2** | $0.04/GB produced; $0.04/GB consumed, **per subscription**; $0.02/GB-month retained. Uncompressed bytes. Rates are published but **not yet billed** and "may change" | https://developers.cloudflare.com/k2/platform/pricing/ |
| **Queues** | $0.40 per million operations, 1M/month included. One operation per 64 KB written, read or deleted, **per message, not per batch**. Normal delivery is 3 operations. Each retry is one more read; a dead-lettered message one more write. Retention up to 14 days | https://developers.cloudflare.com/queues/platform/pricing/ |
| **Pipelines** | Stream ingress free. SQL transforms $0.04/GB after 50 GB ("Any query currently counts as a transform"). Sinks after 50 GB: $0.03/GB as JSON, $0.06/GB as Parquet or Iceberg | https://developers.cloudflare.com/basin-pipelines/platform/pricing/ |
| Catalog (Iceberg) | $9.00 per million catalog operations after 1M; compaction $0.005/GB after 10 GB and $2.00 per million objects after 1M | https://developers.cloudflare.com/basin-catalog/platform/pricing/ |
| SQL over R2 | $0.0025 per GB scanned (compressed), 10 GB included, 10 MB minimum per query | https://developers.cloudflare.com/basin-sql/platform/pricing/ |
| **R2** | $0.015/GB-month; Class A $4.50 per million; Class B $0.36 per million; delete and egress free. Free: 10 GB, 1M Class A, 10M Class B | https://developers.cloudflare.com/r2/pricing/ |
| **Durable Objects** | Requests $0.15 per million after 1M. Duration $12.50 per million GB-s after 400,000. SQLite: rows written $1.00 per million after 50M (**deletes count as writes**); rows read $0.001 per million after 25B; storage $0.20/GB-month after 5 GB | https://developers.cloudflare.com/durable-objects/platform/pricing/ |
| Workers | $0.30 per million requests after 10M | https://developers.cloudflare.com/workers/platform/pricing/ |

The structural difference: **Queues prices messages, K2 prices bytes.** Per million events delivered
to one consumer, with 7-day retention:

| Event size | K2 | Queues | Ratio |
|---|---|---|---|
| 100 bytes | $0.0085 | $1.20 | 141x |
| 1 KB | $0.085 | $1.20 | 14x |
| 2 KB | $0.17 | $1.20 | 7x |
| 14 KB | $1.19 | $1.20 | break-even |
| 64 KB | $5.42 | $1.20 | Queues 4.5x cheaper |

K2 per GB with one consumer = 0.04 + 0.04 + 0.02 x 7/30 = $0.0847. Queues = 3 x $0.40 = $1.20 per
million messages up to 64 KB. With three consumers the break-even moves to about 22 KB.

### Scenarios

Assumptions, the same for every product: 1 GB = 10^9 bytes; event sizes include headers; steady
state, so retained volume = monthly volume x retention days / 30; no retries or redelivery (each
Queues retry adds one read per message; each K2 redelivery re-bills the batch's bytes as consumed);
consumer Worker CPU excluded because it is the same work everywhere; included allowances applied
once. Polling: K2 bills bytes only, so an empty poll costs nothing from K2 as published. The poller
costs a Worker or alarm invocation: one a minute is 43,200 a month (inside the allowance), one a
second is 2.6M ($0.39 as DO alarms). Queues push consumers at the 100-message batch cap need 100M
invocations for 10B events, about $30.

**(a) Workflow event bus, 1 KB events, one consumer, 7-day retention**

| Events/month (GB) | K2 | Queues | Pipelines to R2 JSON | DO SQLite log |
|---|---|---|---|---|
| 1M (1) | 0.04 + 0.04 + 0.005 = **$0.09** | (3M - 1M) x 0.40 = **$0.80** | inside allowances, **$0** | inside allowances, **$0** |
| 100M (100) | 4 + 4 + 0.47 = **$8.47** | 299M x 0.40 = **$119.60** | 50 x 0.04 + 50 x 0.03 + 23 x 0.015 = **$3.85** | (200M - 50M) x 1.00 + 18 x 0.20 = **$154** |
| 10B (10,000) | 400 + 400 + 46.67 = **$847** | 29,999M x 0.40 = **$12,000** | 9,950 x 0.04 + 9,950 x 0.03 + 2,333 x 0.015 = **$732** | 20,000M x 1.00 + 2,333 x 0.20 = **$20,467** |

- The Pipelines column is not a bus: nothing is delivered to code. It is here as the price of landing
  the same bytes. I assumed the transform fee applies to a pass-through query.
- The DO column is one row per event, written then deleted for retention, in batches of 100 per
  request. Packing 100 events into one row cuts row charges a hundredfold (10B: about $670), at the
  cost of building the log yourself. One object is single-threaded with a storage ceiling **[U]**.
- For scale: a hand-built log straight on R2 in 5 MB segments would cost about $45 at 10B (2M
  Class A = $9, 2M Class B = $0.72, 2,333 GB = $35). K2's margin over raw R2 is about 19x.

**(b) The same with three independent consumers**

| Events/month | K2: 3 subscriptions | Queues: 3 queues, producer writes 3 times | DO log, 3 cursors |
|---|---|---|---|
| 1M | 0.04 + 0.12 + 0.005 = **$0.17** | (9M - 1M) x 0.40 = **$3.20** | **$0** |
| 100M | 4 + 12 + 0.47 = **$16.47** | 899M x 0.40 = **$359.60** | **$154** (reads are $0.001 per million rows) |
| 10B | 400 + 1,200 + 46.67 = **$1,647** | 89,999M x 0.40 = **$36,000** | **$20,467** |

How each does fan-out. K2: native; every subscription sees every record, and a consumer added later
can start from `earliest`. Queues: "each queue can only have one active consumer"
(https://developers.cloudflare.com/queues/reference/how-queues-works/), so fan-out is one queue per
consumer and a write to each, and a late consumer sees nothing from before it existed. Pipelines: "A
single stream can be read by multiple pipelines", each paying its own transform and sink fees.

**(c) `ai-database` cascade write stream, 2 KB records, 30-day retention, one analytics sink plus
one consumer that must not miss a record**

| Design | 100M/month (200 GB) | 10B/month (20,000 GB) |
|---|---|---|
| Pipelines to Iceberg, plus **Queues** for the indexer | (150 x 0.04 + 150 x 0.06 + 200 x 0.015 + 1) + 119.60 = **$139** | (798 + 1,197 + 300 + 100) + 12,000 = **$14,395** |
| Pipelines to Iceberg, plus **K2** (one subscription) for the indexer | 19 + (8 + 8 + 4) = **$39** | 2,395 + (800 + 800 + 400) = **$4,395** |
| **K2 only**, two subscriptions; we write the sink consumer | 8 + 16 + 4 = **$28**, plus the destination's own write costs | 800 + 1,600 + 400 = **$2,800**, plus the same |
| Pipelines only; the indexer reads Iceberg with its own watermark | 19 + scan fees (under $1) = **$20** | **$2,445** |

Pipelines line = transform + Iceberg sink + R2 storage (priced uncompressed, so an upper bound) +
compaction at $0.005/GB. Queues cannot hold 30 days (14 is the maximum); that only matters for
replay.

### Is "orders of magnitude cheaper" right?

- **Against Queues: supported, by about one order at our event sizes.** 14x at 1 KB, 7x at 2 KB, 22x
  with three consumers at 1 KB, and two orders only below about 150 bytes. Above about 14 KB per
  event Queues is cheaper. The gap is $111 a month at 100M events and $11,000 at 10B, so it matters
  at volume and not before.
- **Against Pipelines: wrong.** They are the same order. K2 is $0.08/GB to produce and consume once;
  Pipelines is $0.07/GB as JSON or $0.10/GB as Iceberg, with 50 GB of each free.
- Caveat: K2's rates are announced, not charged. K2 stops beating Queues at 1 KB only if produce
  plus consume reaches $1.20/GB, fifteen times the announced rate.

### Confirmed consumption

| | K2 | Queues | Pipelines |
|---|---|---|---|
| Who can consume | Any code, over HTTP | One active consumer per queue (push Worker or HTTP pull) | Only Pipelines' own sinks |
| Position | Per subscription, held by K2 | None; a message exists until acked | None exposed |
| Acknowledgement | `ack` / `nack` / `extend`, **whole batch** | **Per message** ack and retry, delay, dead-letter queue | None for user code. Sinks are "exactly-once" into R2 |
| Replay | Within retention, by a new subscription at `earliest`; no seek in the guides | None after ack | Not from the stream; re-read the files |
| Loss mode | A subscription further behind than retention loses records silently | Unread messages expire at retention | n/a |

Sources: `/k2/reference/delivery-guarantees/`, `/queues/reference/how-queues-works/`,
`/queues/reference/delivery-guarantees/`, `/basin-pipelines/streams/`, `/basin-pipelines/sinks/`.

**The owner is right.** K2 lets arbitrary code confirm what it has processed; Pipelines has no
consumer API at all, so with Pipelines "consumption" is a query over files and the reader must keep
its own watermark. Two qualifications. K2's confirmation is per batch, so one poisoned record holds
back or redelivers its whole batch. And "must not miss" holds only while the consumer's downtime is
shorter than retention (30 days at most today).

### Verdicts, revised

**`ai-database`: changed.** From "the port exists; wait for a second consumer" to: **K2 is the
right backend for the first downstream consumer that must confirm it saw every record** (an
indexer, a re-embedding job, a ClickHouse loader that does not go through Iceberg). It is 3.6x
cheaper than adding a queue beside Pipelines at 100M in (c) and 3.3x at 10B, it replays, and further
consumers cost only their read bytes. What changed my mind: I had priced nothing, and I had treated
"more than one consumer" as the trigger when the real one is "any consumer that needs an ack".

One finding matters more than the adapter. `AnalyticalEmitter` is fire-and-forget after commit and
swallows failures by design. **A confirmed consumer downstream of a lossy emit confirms nothing.**
The K2 path therefore needs a reliable-emit mode that the port lacks today: an outbox row written in
the same transaction as the cascade write (DO SQLite or pg), drained to K2 with retry, deleted on
`success: true`. Duplicates from K2's unknown-outcome error are harmless because ids are content
hashes. This is the one thing worth deciding before anyone builds a "must not miss" consumer on the
current hook, whichever transport it uses.

Not adoptable at volume today: (c) at 100M a month retains 200 GB against a 10 GB beta cap, so it
needs a limit increase before a line of code. Still no new package: one emitter file, one outbox
mode, one small consumer helper (poll, hand over the batch, ack).

**`ai-workflows`: stands, with one addition.** Dispatch stays off K2 for reasons of function, not
price. Workflow events and `runCascade` refs are units of work: they need per-item retry, delay and
dead-lettering, wake-ups faster than a 1 s produce plus a poll, and per-run ordering that K2 cannot
give without keys. The addition: **the observer side of the bus is a K2 shape.** Every `Noun.event`
teed to one stream, read by independent subscriptions (audit, analytics, and the behavior-spec judge
from today's supervision sketch, which wants "every run" and benefits from replay) costs $8.47 per
100M events against $119.60 for a queue, and adding an observer never touches the producer. It slots
behind `EventBusPort.send` or `DatabaseProvider.emit` as a decorator. Nothing to build until
there is an observer.

### What the beta rules out, and which limits are caps

| Limit | Rules out today | Cap or design |
|---|---|---|
| 10 GB per account | (a) at 100M with 7-day retention (23 GB); all of (c); 10B a month even at 1-hour retention (13.9 GB an hour) | Beta cap, raised on request |
| 20 streams per account | A stream per tenant, Noun or cascade | Cap (Pipelines has the same 20) |
| 30-day retention | K2 as system of record or long replay | Cap; "longer retention available by request" |
| HTTP polling consumers | Low-latency wake-ups; needs a cron or alarm poller | Roadmap: push Worker consumers |
| No keys, no order across consumers | Per-entity or per-tenant ordering on a shared stream | Roadmap: message keys |
| About 1 s p99 produce | Request-path or interactive dispatch | Roadmap: "Express" tier |
| Batch-only ack, no dedup, at-least-once, deletion by age whether read or not | Per-record retry and dead-lettering | Design; nothing on the roadmap changes these |

### Could not be priced or verified

- K2's rates are pre-billing and may change; whether empty polls or failed produces will bill is
  not stated.
- Whether the Pipelines transform fee applies to a pass-through pipeline (assumed yes).
- Parquet compression, catalog operation counts and compaction object counts for the Iceberg path;
  storage is priced uncompressed.
- The Durable Object per-object storage ceiling, and duration charges for a DO-based log.
- Destination write costs for the "K2 only" design in (c) (ClickHouse or pg ingest).
