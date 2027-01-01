# 0013. Compose operations around a durable owner

**Status** Proposed, with an opt-in implementation in this repository.

## Context

A site, API, agent and Studio can all expose the same operation. A saved
reference might carry a dataset release, an approval might cover a specific
input, and a public page might display a redacted view. They need a common
answer to three questions. Who could act, which change committed, and which
version is a reader seeing?

This proposal keeps those answers in reusable primitives. The host authenticates
callers, resolves routes, selects releases, grants operations and supplies
adapters. Product catalogs, billing policy, credentials, deployment and UI
remain host concerns. No domain catalog or platform schema is implied.

## Composition

Bind a separate instance for each authenticated scope. A release requests
exact operation versions. Discovery returns only granted IDs and versions.
Invocation checks the current grant again, so a cached listing conveys no
authority. Missing, ambiguous and mismatched bindings fail during assembly.

```ts
import { assemble, type OperationBinding } from 'ai-primitives/assembly'

function forSession(save: OperationBinding, canSave: () => Promise<boolean>) {
  const release = [{ id: 'Bookmark.save', version: '1' }]
  return assemble(release, [save], canSave)
}
```

The injected binding validates input, obtains the actor and tenant from trusted
session state and executes a scoped command. It can also wrap a read or an
external provider. A GitHub, npm or Stripe effect needs its own retry and
reconciliation semantics. A local receipt alone cannot prove an external effect.
[Durable effects](../../packages/digital-objects/README.md#effects-outside-the-owner)
provide them on top of an owner.

## Ownership and reads

Use one [SQLite Durable Object](../../packages/digital-objects/README.md) for
each independent ordering boundary. A scope contains tenant, environment,
namespace, branch and variant. Route resolution adds the logical owner,
physical object, generation and epoch. Supply the authority outside the object.
The default owner denies access. Use a fresh namespace and check the last
independently recorded head when restoring a writer.

A command commits state, link changes, version and receipt together. A retry
of the same invocation and step with the same key and input recovers the
receipt. Ordering and atomicity apply within one owner. Partition independent
writers by the invariants they share. A global writer would serialize unrelated
tenants. Cross-owner work needs a coordinating workflow and explicit recovery.

Bind [ai-database/durable](../../packages/ai-database/README.md#durable-preview-provider)
to a trusted scoped client per instance. Read the owner for fresh point state.
Use a read-only snapshot for a reproducible projection. Supply `asOf` for an
exact commit and `atLeast` for a required receipt. Reject an unavailable cut
and retry after projection. The query service is trusted to supply authentic
pins and prove ancestry beyond a receipt. A higher sequence alone cannot
establish lineage independently.

## Private journal to R2

1. Override `DurableOwner.deliver` with `sendJournal(stream, route, batch)`
   from `digital-objects/durable-pipeline`. Configure one string column named
   `payload` and preserve it through the pipeline into a private
   [R2 JSON sink](https://developers.cloudflare.com/basin-pipelines/sinks/available-sinks/r2/).
   This contains tenant data, actor and session identifiers. Publish a separate
   redacted projection for public consumers.
2. A resolved send advances delivery only. A lost response may produce another
   identical copy. A successful handoff can still leave a gap downstream.
   Keep an independent inventory of expected owners and committed heads, even
   for owners with no sink files. Wake a stalled sender with `sweep`.
3. A reconciler reads and decompresses sink objects, partitions by route and
   selects a bounded interval. It pins both endpoints outside those files.
   `auditJournal(pin, files, prior)` checks the interval `(prior, pin]` or
   starts at zero. It accepts reordering and identical retries, checks the
   hash chain to the pin, and reports the first missing sequence including a
   missing tail. Replay missing history and recheck the entire interval.
   Corruption, conflicts, foreign rows and budget overruns stop advancement.
   Split large intervals at trusted intermediate heads. Each call permits
   16 MiB of decompressed text, 8,192 inputs and 32,768 record copies.
4. Only a trusted reconciler can advance `audit` after a complete result.
   Independently advance `publish` when the matching projection is available.
   Both are required to release backlog credit. Neither deletes the journal.
   Comparing bytes with a supplied head cannot authenticate the head itself.

## Journal compatibility

`digital-objects` owns the journal schema, its canonical encoding and the
reader for raw and Pipelines files. The runtime owns archive access, route
selection, repair and publication. A transport change or a different query
projection can reuse the same journal entries.

Keep v1 as the only writer format. Verify each entry under its original
schema before deriving views. Rewriting an old entry changes its digest and
breaks the next link. Recomputing the suffix would invalidate the independently
retained head and receipts. Retain old readers for as long as their evidence
must be replayable. Deploy compatible readers and rehearse rollback before
changing writers.

## Runtime choices

Cloudflare documents [experimental self-hosted clustering](https://developers.cloudflare.com/changelog/post/2026-12-03-workerd-self-hosted-durable-objects/)
with conditional writes in shared storage. Keep cluster persistence separate
from application journal files. [Cloudflare Everywhere](https://www.cloudflare.com/products/cloudflare-everywhere/)
is a separate deployment offering. The [workerd compatibility table](https://workerd.dev/docs/cloudflare-compat/)
does not promise native Pipelines in standalone workerd.

Use a managed [stream binding or authenticated HTTP ingestion](https://developers.cloudflare.com/basin-pipelines/streams/writing-to-streams/).
For a self-hosted deployment with approved managed egress, supply
`basinStream(streamId, token)`. Otherwise inject a local durable sender with
the same Promise contract. Size batches for the encoded
[stream limits](https://developers.cloudflare.com/basin-pipelines/platform/limits/).
Do not advance delivery if the sender rejects.

The [local checks](../../verification/README.md) exercise a single workerd
process, restart and a test sender backed by local R2. Managed sink readback,
cluster failover and production throughput require separate evidence.
