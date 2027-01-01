> SKETCH — exploration, not a decision.

# A runtime substrate for business-as-code: celld + workerd + Dynamic Workers

Date: 2026-11-15. Prompt: "look at the DO implementation the Deno team built that they got acquired
by Cloudflare for … with workerd and dynamic workers could be a basis for the runtime."
Companion to `2026-11-15-business-as-code-as-framework.md` (the `compile()`/`hydrate()` sketch).
Nothing was installed, downloaded, scaffolded or committed. `docs/adr/LAW.md` does not exist yet.

Marker key: **[P]** read today in a primary source (Cloudflare blog/docs, celld site/README);
**[S]** secondary reporting only; **[V]** a vendor's own claim, not independently confirmed;
**[U]** not verified today. Web pages were read through a summarizing fetcher, so quoted wording is
as relayed, not copied by hand.

## 1. The facts

**The premise is right, with two corrections.**

- **The thing is `celld`** ("self-hosted, distributed Durable Objects"), released by Deno Land Inc. in
  August 2026. Apache-2.0, Rust, one ~58 MB static binary that embeds V8, SQLite and LTX
  (Litestream's replica format). Object storage is its only external dependency. **[P]**
  https://github.com/denoland/celld · https://celld.dev/
- **"Acquired" is the press's word.** The joint post by Ryan Dahl and Kenton Varda (2026-10-09)
  says "The Deno team is joining Cloudflare" and "we're merging workerd and celld". It is tagged
  *Acquisitions*; no terms were disclosed. **[P]** https://blog.cloudflare.com/deno-joins-cloudflare/
- **Correction 1: workerd is the survivor.** Varda: the work "will involve merging code and ideas
  from celld back into workerd"; Dahl and Bert Belder lead making self-hosted workerd "a first-class
  supported way" to run apps. Timeline: "more announcements … in the coming months". No date, no
  compatibility guarantee, only "designed to be fully compatible". **[P]** (same post)
- **Correction 2: celld is not built on workerd.** It is a separate V8 embedding that re-implements
  the Workers API. So celld + workerd are today two runtimes, not two layers of one. **[P]** README.
- Why Cloudflare wanted it: workerd's Durable Objects work "only in a single-instance way, good
  enough for local testing, but unable to scale". **[P]** (same post)
- Deno itself: runtime gets about a year of fixes then stops; Deno Deploy closes in about six
  months; Deno KV's fate is unstated. **[S]** (Deno's own post was not reachable)
  https://theregister.com/devops/2026/10/16/nodejs-creator-ditches-deno-to-work-on-open-source-cloudflare-workers/5303662
- I found no public sign of merge progress in workerd as of today. **[U]**

**What celld implements** (v0.6.3, 2026-10-21, self-described **beta**; 94 open issues; pull requests
disabled, patches by email). **[P]** https://github.com/denoland/celld/releases

| Area | celld status | Source |
|---|---|---|
| DO SQLite storage, alarms, hibernating WebSockets, JS RPC | Supported | README |
| DO facets (own SQLite file + replication stream each) | Supported since v0.6.0 | `/docs/services/durable-object-facets` |
| Dynamic Workers (`load`, `get`, `globalOutbound`, `tails`, `limits.cpuMs/subRequests`) | Supported | `/docs/services/dynamic-workers` |
| Workflows (`step.do/sleep/sleepUntil/waitForEvent`, pause/resume/restart) | Supported; no REST API | `/docs/services/workflows` |
| KV, Queues, D1, R2, cron, static assets | Supported (each is a cell) | celld.dev |
| Containers / Sandbox SDK | Experimental | celld.dev |
| Workers AI, Vectorize, Hyperdrive, Browser Rendering, Email, `tail`/`email` handlers | No | `/docs/cloudflare-compat` |
| Placement | Lease per cell by conditional bucket write; rebalances hibernated cells only | README |
| Durability | Single writer, epoch-fenced; RPO=0 claimed; ~20 s failover; ~90 ms durable write on one node | `/docs/guarantees` **[V]** |

Gaps that matter for us, all **[P]** from celld's own docs (https://celld.dev/docs/...):

- **"Not safe for hostile multi-tenant use."** A fleet runs **one application**; celld trusts the
  application code. A loaded worker is a separate isolate in the **same process**; no claim about V8
  escapes. (`/docs/security`, `/docs/limitations`)
- **A facet cannot set an alarm** (`setAlarm()` throws); the root object must hold the schedule.
  Facet WebSockets do not hibernate. Facets nest to depth 4.
- **"An RPC stub cannot cross an isolate boundary"**; facet stubs are not awaitable or pipelined.
- A loaded worker gets no bindings except its `WorkerCode.env`; 256 live Dynamic Workers per process.
- Most compatibility flags are accepted and ignored; Node compat is partial; unknown wrangler keys
  stop the deploy. Peer traffic is plaintext; the bucket credential is root.
- Needs a bucket with conditional writes (S3, R2, GCS, Azure, Tigris). Without them two nodes can
  own one cell, silently. Upgrades have twice needed a fully stopped fleet.

**The Cloudflare side today.**

- **workerd**: Apache-2.0; README warns it "is not a hardened sandbox". **[P]**
  https://github.com/cloudflare/workerd (the fetch of this page looked partly garbled; re-check).
- **Dynamic Workers**: Workers Paid only. 1,000 unique workers/month included, then **$0.002 per
  unique worker per day**; requests and CPU at Workers Standard rates. "Unique" = id + code;
  `load()` counts once per call, so use `get()` with a stable id. Concurrency: **4** Dynamic Workers
  per Worker request, **10** per Durable Object. Beta/GA status is not stated on the pages read
  (celld's docs call the API "open beta upstream"). **[P]**
  https://developers.cloudflare.com/dynamic-workers/pricing/ · `/platform/limits/`
- **Facets**: `ctx.facets.get/abort/delete`; the documented pattern is a supervisor DO that loads
  code, starts the facet, forwards requests, and keeps "metadata, billing counters, or
  access-control state" in its own database, which facet code cannot read. **[P]**
  https://developers.cloudflare.com/dynamic-workers/usage/durable-object-facets/
- **Dynamic Workflows** (`@cloudflare/dynamic-workflows`): a Workflow whose steps live in a Dynamic
  Worker; the engine reloads the tenant's worker by id after hibernation. **[P]**
  https://developers.cloudflare.com/dynamic-workers/usage/dynamic-workflows/
  Whether this package runs on celld is **[U]**.

## 2. What the repo already has

- **`ai-evaluate` 3.0** (`packages/ai-evaluate`, `MIGRATION.md`) is the same shape in miniature:
  one host worker (`src/host-worker.ts`) with a `loader` binding; `SandboxHost`, a SQLite DO per
  `sandboxId` that owns facets (`src/worker.ts`, `src/facets.ts`); `OutboundGateway`, a host
  entrypoint bound as the loaded worker's `globalOutbound` with the policy in `props`
  (`src/outbound.ts`); content-addressed specs (`workerCodeId(spec)`); `ai-evaluate/node` runs the
  same bytes in Miniflare 5. It has already paid for three workerd lessons: a loaded worker's class
  or entrypoint cannot cross RPC; a facet stub cannot be serialized; a `'cached'` isolate keeps the
  `env` of whoever loaded it first.
- Local limits it documents: Miniflare 5 is alpha (Node >= 22); no CPU-limit enforcement; facet
  storage is in memory.
- **`ai-workflows`**: xstate runtime with a `StateMachineStorage` port and a `DurableObjectAdapter`
  (ADR 0011); `DurableExecutionAdapter` with `waitForEvent`, CF Workflows as default (ADR 0004).
  The pull sketch needs one seam, `StepExecutor`, whose pull form parks on `waitForEvent`.
- **`/worker` subpaths** on 13 packages (WorkerEntrypoint RPC classes). `business-as-code` has none.
- **`business-as-code`**: nouns and finance types (`AuthorityBoundary`, `Budget`, `FinanceProvider`
  port); no compile, hydrate or host. The framework sketch names the blocker: `digital-tools`,
  `services-as-software` and `human-in-the-loop` depend on it, so a host inside it cannot import them.
- **THESIS.md**: stored, the business is "a data-first artifact graph"; hydrated, "a runtime view
  that executes"; a change "takes effect immediately, everywhere". The runtime tracks key results,
  promotes and demotes autonomy from track record, and "the book does not require" the package.
- ADR 0003/0007 already assume per-tenant DO SQLite with `tenantRef` in the shard key.

## 3. Architecture sketch

**Rule: the contract is the Workers API as workerd implements it, not celld.** Everything below
uses only DO SQLite, alarms, facets, Worker Loader, `globalOutbound`, `ctx.exports` and Workflows.

```
 request / webhook / cron / pull-submit
              |
     +--------v---------+   host worker (first-party, deployed once)
     |  router (Worker) |   exports: BusinessHost, OutboundGateway, DynamicWorkflow
     +--------+---------+
              | idFromName(tenantRef)
     +--------v-----------------------------------------------+
     | BusinessHost  (one SQLite DO per business = the "$")    |
     |  own DB: artifact graph (by content id), event log,     |
     |          ledger, budgets, autonomy grants, xstate       |
     |          snapshots, alarm schedule, pull work orders    |
     |                                                         |
     |  LOADER.get(graphHash, () => bundle)  -> loaded worker  |
     |    env  = { $: capability stub of THIS host, tenant }   |
     |    globalOutbound = OutboundGateway({ props: policy })  |
     |    limits = { cpuMs, subRequests } from the budget      |
     |                                                         |
     |  facets: one per stateful authored thing (an Agent, a   |
     |          Workflow class) -> its own SQLite, cannot read |
     |          the ledger                                     |
     +----+---------------------------+------------------------+
          | waits > minutes           | hot or huge aggregates
     Workflows (ADR 0004) or          separate DO per instance
     alarm + xstate snapshot          (opt-in, idFromName)
```

- **Tenant = one `BusinessHost` DO.** It is single-threaded, so the ledger and the authority check
  are serialized for free. Noun instances are **rows** in its SQLite (via `ai-database`), not a DO
  each. A DO per instance is an opt-in for aggregates that outgrow one object. Facets are for
  authored code that needs private state, not for data.
- **Code = one bundle per compiled graph**, id = the graph's content hash, stored in the host's DB
  and loaded with `get()`. One bundle per business version keeps the unique-worker bill at one per
  tenant per day and stays under the 10-concurrent limit. Shared defaults (`...SaaS`) can be one
  worker for all tenants only if tenant identity travels in `props`, never `env` (the
  `'cached'`-isolate lesson).
- **Finance and authority are non-bypassable by construction**: loaded code holds no binding except
  the `$` stub, so every write, spend, send and human page is an RPC into the host, which checks
  budget and `AuthorityBoundary` before acting and logs after. Raw network goes through the gateway
  (allowlist, metering) or is `null`. This is the framework sketch's "finance is the router".
- **Workflows**: the xstate actor's snapshot lives in the host DB (`DurableObjectAdapter`); timers
  are the **root's** alarm (works on Cloudflare and celld; facets cannot set alarms on celld). A
  pull step is `waitForEvent('submit:<orderId>')`: the order is a row, the DO hibernates, `submit`
  wakes it and runs the gate. Push steps call `ai-functions` from the host or a loaded step.
- **`hydrate(graph, adapters)`** becomes: instantiate `BusinessHost`, store the graph, load the
  bundle. "Takes effect immediately" = `facets.abort` + `get(newHash)`.

```ts
// business-as-code/worker (subpath on the existing package; imports ai-evaluate + ai-workflows only)
export { OutboundGateway } from 'ai-evaluate/worker'

export class BusinessHost extends DurableObject<Env> {
  async deploy(graph: BusinessGraph, bundle: WorkerCode) {
    const id = workerCodeId(bundle) // ai-evaluate: content address
    this.ctx.storage.sql.exec('INSERT OR REPLACE INTO artifact VALUES (?, ?, ?)', id, graph, bundle)
  }

  async invoke(fn: string, input: unknown, caller: Principal) {
    const { id, bundle, policy } = this.current()
    this.authority.check(caller, fn) // AuthorityBoundary + autonomy mode, before any code runs
    const worker = this.env.loader.get(id, () => ({
      ...bundle,
      env: { $: this.ctx.exports.Dollar({ props: { tenant: this.ctx.id.name, caller } }) },
      globalOutbound: this.ctx.exports.OutboundGateway({ props: policy.outbound }),
      limits: this.budget.limitsFor(fn),
    }))
    const out = await worker.getEntrypoint('Functions').call(fn, input)
    this.ledger.record(fn, caller, out.cost) // same transaction scope as the state change
    return out.value
  }

  async alarm() { await this.machines.fireDueTimers() } // xstate + pull-order timeouts
}
```

**Reuse of `ai-evaluate`, not a copy.** Take as-is: `OutboundGateway`, `workerCodeId`, the bundler,
`createFacetHost`, validation, and the Miniflare 5 local host. `BusinessHost` is `SandboxHost` plus
a ledger and a graph. Two things `ai-evaluate` would need to grow (both additive): let
`ai-evaluate/node`'s local runtime host a caller-supplied main module and DO classes (today it
hosts only `host-worker.ts`), and persistent local DO storage. The package cycle does not arise:
`ai-evaluate` and `ai-workflows` sit below `business-as-code`; tools, humans and services arrive as
loaded code or as injected stubs, never as imports.

## 4. Managed vs self-hosted

| | Cloudflare (managed) | Local dev (Miniflare 5 / workerd) | Self-hosted prod (celld today) |
|---|---|---|---|
| Works today? | Yes | Yes; `ai-evaluate` 3.0 proves loader + facets + gateway | Plausible, **unproven with our host** |
| Multi-tenant, untrusted code | Yes (Cloudflare's sandbox) | n/a | **No**: one trusted app per fleet |
| CPU limits enforced | Yes | No | Yes (v0.5.1+) **[V]** |
| Scale-out / failover | Global | Single process | Fleet + bucket, ~20 s failover **[V]** |
| Model inference, vectors | Workers AI, Vectorize | n/a | None; call out over HTTP |
| Cost shape | Per request/CPU + unique-worker fee | Free | Flat nodes + bucket |

- **"Same runtime, `dev` locally and `deploy` to Cloudflare" is achievable today.** That is exactly
  what `ai-evaluate` 3.0 does, on an alpha Miniflare.
- **"Same runtime on-prem" is one spike away from an answer, not a yes.** celld claims the API, but
  the three constructs we lean on hardest (`ctx.exports` loopback stub as `globalOutbound`, a facet
  class from a loaded worker, a capability stub in a loaded worker's `env`) are exactly where its
  docs list restrictions.
- **Self-hosted is single-business by nature.** That fits "a company runs its own business on its
  own machines". It does not fit "someone else hosts many businesses on celld". The managed
  multi-tenant product stays on Cloudflare until merged workerd says otherwise.

## 5. Risks

1. **celld is a transitional codebase.** Beta, three months old, format-breaking upgrades, and its
   owners have announced it will be folded into something else. Depending on celld specifics is
   building on a branch that will be deleted. Depending on the API surface is safe.
2. **Two implementations of one API will drift** until the merge. Ignored compatibility flags are
   the sharpest case: behavior pinned by a flag on Cloudflare may silently differ on celld.
3. **Sandbox strength differs by host.** Non-bypassable finance holds against buggy or
   over-eager code everywhere. Against *hostile* code it holds only on Cloudflare.
4. **Young APIs under our base** (Dynamic Workers, facets, alpha Miniflare 5): expect churn like
   the `ai-evaluate` 2→3 migration.
5. **One DO per business is a ceiling**: single thread, per-object storage limit, 10 concurrent
   Dynamic Workers. Fine for most businesses; needs the opt-in split for big ones. Limits **[U]**.
6. **Cost model**: per-function workers or `load()` per call multiply the unique-worker fee
   (50 functions × 10k tenants ≈ $30k/month vs ≈ $600 bundled). celld's "$4.15 per resident
   cell-month" comparison is its own marketing and assumes always-resident objects **[V]**.
7. **Lock-in** is to the Workers model, now with two open implementations. Lower; not zero.

**Alternatives, one line each** (not re-researched today, **[U]**):

- *Plain Cloudflare DOs + Workflows, no loader*: simplest, but every business is a deploy; no
  per-tenant code at runtime, which is the whole point.
- *Deno Deploy / Deno KV*: being shut down. Out.
- *Temporal*: strong durable execution, self-hostable; no sandbox or per-tenant code loading. A
  possible `DurableExecutionAdapter`, not a host.
- *Restate*: durable handlers + virtual objects, close to the DO model; no sandboxed dynamic code.
- *Rivet actors*: open-source DO-like actors; a different API, so `ai-evaluate` would not carry over.
- *Vercel WDK*: already ADR 0004's alternate; per-step billing ruled it out as default.

## 6. Recommendation

**Build the runtime as a Workers-API host (`BusinessHost` DO + Worker Loader + gateway), with
Cloudflare as the reference deploy and Miniflare 5 as `dev`, by extending `ai-evaluate` 3.0. Treat
celld as a conformance target, not a dependency.** Promise self-hosting only when the spike passes
or merged workerd ships, whichever is first. Use nothing celld-specific, ever.

**First three steps** (a spike; no new npm package; nothing published):

1. **`BusinessHost` on Miniflare 5.** In `packages/business-as-code` tests only: a DO that stores
   one hand-written graph, loads one content-addressed bundle, exposes a `$` capability stub,
   refuses a spend over budget, records a ledger row, and parks one pull step on an alarm. Pass
   criteria: loaded code cannot write the ledger or reach the network except through the host.
2. **Run the identical bundle on `celld dev`, then a two-node fleet.** Record every divergence as a
   conformance list (the three constructs in §4 first; then alarms, hibernation, flags). Kill a
   node mid-workflow and check the ledger. This is the answer to the owner's question. It needs the
   58 MB binary, so it waits for a yes.
3. **Deploy the same bundle to Cloudflare** and measure: unique-worker billing per tenant, the
   10-concurrent limit under a fan-out, wake latency. Then write the adapter contract for
   `hydrate()` from what the three hosts actually needed, and raise it as an ADR.

**Questions only the owner can answer:**

1. Is self-hosting a product requirement (which buyer: regulated, enterprise, sovereign?) or an
   exit-path story? It decides how much of step 2 is worth doing now.
2. Will the managed platform run code that tenants or their agents wrote, i.e. hostile by default?
   If yes, self-hosted multi-tenant is off the table until workerd says otherwise.
3. Where does the host live: a `./worker` subpath on `business-as-code` (open), or the platform
   repo (managed moat, as with Next/Vercel)? The `$` capability surface is the open/closed line.
4. One DO per business as the default tenancy, with per-instance DOs as opt-in: agreed?
5. Long waits: keep ADR 0004 (CF Workflows) as default, or move pull-step waits to root alarm +
   xstate snapshot, which behaves the same on all three hosts and has no engine dependency?
6. Is building on alpha Miniflare 5 plus young Dynamic Workers/facets APIs acceptable for the
   package the book points at?
7. May the spike download and run the celld binary locally, and against which bucket (R2)?
