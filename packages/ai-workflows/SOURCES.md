# Continuing an acquisition across durable steps

The `ai-workflows/source-turn` subpath reduces one observation into the next reads, a dated wait or a hold. It is independent of hosting, billing, transport and dataset format. A connector can use the same rules inside an ordinary asynchronous iterator or a compiled Program. There is no compiler rewrite in this module.

```ts
import { sourceTurn } from 'ai-workflows/source-turn'

const turn = sourceTurn(
  { kind: 'read', id: 'companies.7' },
  {
    kind: 'page',
    id: 'companies.7',
    next: 'companies.8',
    children: ['teams.95.first', 'teams.96.first'],
    part: 'part.7',
  },
  id => scheduledOrVisited.has(id)
)
```

## What the connector promises

- Pin the recipe and projection. Scope IDs to the acquisition, operation, parent and input position. Two parents can have the same cursor value. Bind the source snapshot if one exists. If a source moves while reading, record the observation interval and reconciliation policy. Traversal alone cannot prove a point-in-time snapshot.
- Supply a required continuation in `next`. Only explicit, validated exhaustion yields `null`. Empty pages can have a successor. Reject partial results and missing metadata. Offset, cursor, token, time-window, recursive fan-out and GraphQL loaders can all resolve their private next request by ID.
- Use `children` for independently discovered branches. Canonicalize link targets and scope identities before reporting them. A repeated link is ordinary discovery. A repeated mandatory continuation holds the branch for investigation. Keep disjoint identities for discovery and mandatory continuations if they have different semantics.
- Supply an immutable staged `part` reference or `null` for no records. Keep record bytes, URLs, credentials, provider IDs and raw cursor tokens in the host's private storage. A reference has no authority.
- A paid start is a separate operation. `pending` replaces a submission with a poll for one job. A poll may wait again. `ready` opens an independent read sequence, which may itself paginate. An existing export can start at `read` without any submission. An uncertain start yields a hold until the host can reconcile the original intent. A transport retry does not authorize another start.

## What the host promises

Run a bounded set of reads in a named durable step. Use an exact membership view that includes admitted, leased, completed and newly scheduled reads in the same batch. The host can prefetch just the candidate IDs. Serialize or transactionally reconcile concurrent admissions. One step can checkpoint many observations, including zero-row progress. Commit the parts, visited entries, new frontier and old claim settlement together or by a fenced pointer swap. Never acknowledge a speculative prefix.

Use the existing durable execution port to wait until the returned instant, or wake on an authenticated event and recheck the same job. Apply current authority, spend, concurrency, deadlines and traversal limits before each attempt. A missing receipt requires reconciliation even when the step is eligible for replay. Separate publication rights from acquisition rights.

Declare acquisition complete only after all roots close, with no pending reads, leases, timers, unresolved jobs or holds, and source-specific coverage checks passing. Verification and edition promotion remain independent operations. No particular scheduling backend, provider capability, automatic retry, authorization or exactly-once external effect is implied by the reducer.
