# business-as-code — control-spine interface (design-it-twice synthesis)

**Status:** proposed (synthesis of 4 stances). **ONE open decision** — the canonical-vocabulary *home* — pending grilling + coordination with the `digital-objects` session.
**Date:** 2026-06-02
**Method:** `design-an-interface` (4 divergent ownership/layering stances) → compare → synthesize. Informed by ADR-0013 (autonomy/escalation seam), ADR-0014 (SVO substrate owned by `digital-objects`; Audit = the Action ledger), and the done `./finance` substrate.

## Book-grounded realignment (2026-06-02) — THESIS.md is the binding spec

The business-as-code **book** (`projects/books/business-as-code`, `THESIS.md`) is the canonical **~80% first-principles spec** — written as *how the package should function*. The primitives packages make it real and sharpen the imperfect 20%. The package anchors on it; the control-spine synthesis below is now the **Goals/OKR/Oversight/Reward/Audit facet** of the whole-package model:

- **Authoring** — `Business({ ...SaaS, name, ... })`: one pure factory over a plain JSON-serializable **artifact graph** (data-first; *"the map is the territory"*). Composition = **spread of imported templates** (`business-as-code/templates`: SaaS/API/Marketplace/Agency/ServicesAsSoftware; `/defaults`) + customer/GTM preset fragments (the B2D/B2A axis — *not* a model enum). **Enums banned** (string-literal unions). **Fork is the primitive** (`Business({ ...acme, locale })`); `merge` for acquisitions; a typed fork-checklist blocks start until external deps populated.
- **Runtime** — `hydrate(artifact, { tools, policies, secrets })` → **`$ : $Context`**, a `Proxy()` over an **RPC interface to runtime + data** (local or remote — composes the `/worker`+`/client` subpaths + rpc.do/capnweb). `$` is a double entendre (money + the runtime handle). Facets: data (`$.Customer.create` → `ai-database`), events (`$.on`/`$.every`/`$.send` → `ai-workflows`), work-verbs (the five `notify/ask/approve/decide/do` → the **Worker port**), money (`$.revenue/$.ledger/$.runway` → `finance`), time (`$.asOf`). **Strongly typed where the shape is known** (derived from the `Business({...})` declaration, the `DB<TSchema>` pattern) **and open for arbitrary code where needed** (the Proxy resolves/self-defines undefined access per the book).
- **The cluster IS what `$` delegates to.** The book's **four function types (`Code/Generative/Agentic/Human`) ≡ the Worker-port capability tiers**; a `*Function` declares work + `reward`; the Worker port dispatches to the matching-tier filler; `CascadeExecutor` escalates; `AuthorityBoundary` = halt-until-specific-human. The five verbs ⊂ the seven Worker verbs (`generate`/`is` are the agent/code-only extensions).
- **Goal/OKR/Metric** = schema.org.ai-typed Things (ADR-0014 substrate); business-as-code owns the `okrs()`/`kpis()` factories + governance (below). A KR `metric` that doesn't resolve to a computable runtime fn is a type error.
- **Finance = firmware** (always-on, not opt-in): the Money Spine with full P&L lineage; Connect/Treasury/Issuing (GA) back P&L/ARR/MRR. Refines the §"open decision" below: financial *reporting* is core; only *payouts/rewards* need explicit authorization.
- **Commerce buyer-type rail** (pluggable protocol adapters behind ONE scoped-grant primitive `{ counterparty, maxAmount, expiresAt, revocable }` × `intent|cart`): **B2A** = agent-as-buyer autonomous (x402 / Stripe MPP, on-chain USDC); **B2A2D** = agent-assisted, human-of-record (Stripe ACP+SPT / Visa Intelligent Commerce / Mastercard Agent Pay / Google AP2 cart-mandate).
- **Package surface** (composes over siblings, never reimplements): `Business()`, `okrs()/kpis()`, `$`+facets, the four function-type defs + `AuthorityBoundary`, the business nouns (Customer/Problem/Offer/Pricing/Operation/ServiceBinding/BusinessModel/Goal…), `defaults`, `templates`, `merge`/fork, `finance`.

### The `$` access model (resolved with the author, 2026-06-02)

`Business(definition)` **returns `$`** (double entendre: the business *and* the money/runtime handle). A business has **two equivalent representations** — **TypeScript code** (authored, git-versioned source) **OR JSON data** (the stored/running artifact graph, loaded from a database). `Business()` accepts either, and they are inter-convertible: `$.toJSON()` ⟷ `Business(json)`. So "the map is the territory" holds across *both* code and data — a running business persisted as DB rows is the same artifact as its source — with **no separate `hydrate` step**. Three ways to obtain `$`, all typed `$Context`:

1. **Define** — `const acme = Business({ ...SaaS, name })` → `$Context<TDefinition>` (declared Nouns/goals/functions strongly typed; open + self-defining elsewhere). Runs locally in dev; deploys as-is.
2. **Connect** (to a running cloud business) — `const $ = $Context({ domain, apiKey })`, a `Proxy()` RPC-bound to the remote runtime.
3. **Ambient** (inside a running business runtime) — `$` is on **globalThis** and importable (`import { $ } from 'business-as-code'`), and is **always the 2nd arg** of every event handler / function callback: `$.on.Customer.created((customer, $) => …)`.

**Auth resolution** (layered, mirroring the monorepo env → `configure()` → `withContext()` → call-option hierarchy): explicit `apiKey` → env (`ORG_AI_TOKEN`/`DO_API_KEY`) → `~/.org.ai` | `~/.do` | `~/.studio` JWT file → injected (Worker binding / `outboundFetch`). A deployed Worker needs no key (binding-injected).

### Grounded in explore.startups.studio — G4/G5 are a real, implemented seam (2026-06-02)

explore defines **G1 → G2 → G3**; the author's **G4/G5 renumber an existing, implemented seam** below the G3 cascade (the numbering is new; the code exists — the package's job is to **formalize/extract** it):
- **G1** economy-as-is (NAICS/O\*NET/APQC standards Nouns + locked triples) · **G2** derived economy Nouns (CompanyType/JobType/Department + Software/Action tail) · **G3** the startup cascade `ICP → Problem → Startup` (= startups.studio; three Theses: Service-as-Software / Agent / Headless-SaaS).
- **G4 = business-as-code** ≙ explore `app/_lib/business-as-code/`: turns a G3 Startup into a runnable business as a **`BusinessDefinitionDiff` — an inheritance diff over a shared `STUDIO_DEFAULT_ORG` base org**, specialized deterministically (no-LLM) by **(Thesis × Template × Spine × Buyer-Chain)**: vision/departments/teams/positions/processes/workflows/foundingOKR + the four **Function kinds (Code/Generative/Agentic/Human)** dispatched 1:1 by an `ExecutorRegistry`. Enforces a **truthfulness invariant**: every Position is agent-filled unless founder-IC or a regulated-domain human approval gate — no fabricated headcount.
- **G5 = customer/runtime data** ≙ explore `app/_lib/runtime/` + `startup-id/`: durable identity = a **Startup Id** (UUIDv7, minted at concept→live; "relabel, not re-key"); the durable **Action/Event** plane (`$.<Noun>.<verbPast>` paths, `ActionStore` resume), `ns`-namespaced and keyed to the Startup Id; **tenancy** `shared | tenant | custom`; per-business `offers` + the `FinanceProvider`/Merchant money port → `business-as-code/finance`.

**Code OR JSON-data — confirmed:** explore authors as typed TS (`Business()/okrs()/Workflow()`), computes a JSON `BusinessDefinitionDiff`, persists it as a Zod-validated Facet row, and resolves+runs it by Startup Id. Same definition, two inter-convertible faces.

**The two-`$` to merge (the primary extraction):** today the primitives `$` (`src/dollar.ts`) is only a **finance-calc helper** (`$.margin/$.ltv/$.runway`) and `Workflow()` is a static definition factory. The **durable event-runtime `$`** the book promises (`$.on`/`$.do`/`$.try`/`$.send`, Action/Event, resume) is **implemented in explore's `app/_lib/runtime/`**, not primitives. The headline `$Context` is the **union** of both facets; explore's runtime is the extraction source.

**Real worked example (replaces `acme`): Ledger Loop** (`ledgerloop.svcs.st`) — Service-as-Software × per-outcome-metered × Accounting (regulated) × B2B: *"reconciliation delivered as an outcome — books closed in 24h, attested"* (vs BlackLine/FloQast). The **B2A** case = a real generated **headless identity-verification API agents call as a tool** (vs Stripe Identity/Onfido). Both are real startups.studio cascade outputs.

### Naming conventions (resolved 2026-06-02)

- **PascalCase** — Nouns, Names, Types, **Metrics**, and string-literal-union ("enum") values: `GrossMargin`, `ClosesAttested`, `Sales`, `Sally`, `ServicesAsSoftware`. **No kebab-case.**
- **camelCase** — verbs, actions, events, fields, function names: `reconcile`, `qualify`, `created`, `reconciled`, `signOff`.
- **Event/Action paths = `Noun.eventPast`**: `Statement.reconciled`, `Customer.created`.
- **No `verb` in the public surface.** The **immutable Event ledger** (ClickHouse) is queried by its **event path**, symmetric with subscription: `$.on.Statement.reconciled(…)` (live) ⟷ `$.Statement.reconciled` (historical / audit / **metric source**). `verb` stays internal to the SVO substrate. **Action vs Event** (`aip-mui7` split): an `Action` is the *mutable* in-progress work record (lifecycle/cancellable); an `Event` is the *immutable* fact it emits on transition. **Metrics + audit query the immutable Events ledger; Actions are mutable state, never the measurement source.**

### Org composition + named agents — the franchise prototype, baked in

- One **base franchise-prototype org** (`STUDIO_DEFAULT_ORG`, per explore): standard **departments** (Sales/Product/Tech/Marketing/Support/Finance/…), each **led by a named agent** — **Sally** (Sales), **Priya** (Product), **Tom** (Tech), **Mark** (Marketing), **Susan** (Support), … — plus the ~80% **commodity processes** (APQC's 13 categories, per the book). Named agents are `Agent({…})` archetypes from **`agents.do`** = Worker-port fillers (ADR-0013); humans from `humans.do`.
- Each **Thesis template** (`ServicesAsSoftware`/`SaaS`/`Agent`/`Headless`/`Marketplace`/`Agency`) is an **overlay diff** on the base; `Business({ ...template, name })` inherits the **full cast + structures by default**; you declare only the ~20% override (a deeper diff, deep-merged) — the `BusinessDefinitionDiff` pattern explore proves.
- Compose/override explicitly via `org: { <Dept>: dept({ lead, processes, workflows, goals }) }`; processes are step lists of the four **Function kinds** (`fn.code` / `fn.generative` / `fn.agentic` / `fn.human`); workflows are `Workflow($ => $.on.<Noun>.<event>(…))`. All navigable on `$`: `$.Tech.Tom`, `` $.Sales.Sally.do`qualify …` ``, `$.org` (the whole structure as data).
- **Truthfulness invariant** (from explore): every Position is agent-filled unless a founder-IC or a regulated-domain human approval gate — no fabricated headcount.
- **Fork**: named agents are shared `agents.do` archetypes **re-instantiated per-business** (per-business identity + `TrackRecord`); secrets/keys don't clone (the typed fork-checklist).

### Work fields + the `$` surface (resolved 2026-06-02)

- A **work field is `Step | Step[]`** — a single deterministic function is a one-step Code process; an array is an orchestrated process. Named top-level by its camelCase verb (`reconcile`, `qualify`), book-style — *not* nested in `org: { Dept: { processes } }`.
- **Every step is a *deferred descriptor*** (`$` is a recording proxy — property access records the path, doesn't execute, the AIPromise pattern); the runtime runs steps in order, **piping output → input**.
- **The step's *shape* picks the Function kind** (no `fn.code(...)` wrapper):
  - `$.Ledger.sync` (point-free recorded method ref — **cleanest**) / `() => $.Ledger.sync({ since })` (thunk, for args) / `(input, $) => …` (transform/chain) → **Code** (deterministic; calls tools/data on `$`). Avoid the called-looking `$.Ledger.sync()` form (reads eager). Tradeoff: point-free is harder to type than thunks; fall back to thunks where pipe types don't line up.
  - `` Tom`…` `` (tagged template to a named worker) → **Agentic**; `` Controller`…` `` → **Human**. `({ tools, reward, sla })` adds precision on the same ergonomic.
  - `'fetch the statements'` (bare string) → **inferred** (runtime classifies + generates; vibe-coding placeholder).
  - `Workflow($ => $.on.Noun.event(…))` → event-driven.
- **`$` is the RPC-backed context-proxy** exposing: **normalized PascalCase `Noun.verb()` facets — the default** (`$.Ledger.sync()`, `$.Bank`, `$.Revenue`, `$.Customer`, `$.Sales.Sally`; vendor-portable per the book's software-defined finance stack); **raw provider proxies as the open escape hatch** (`$.Stripe.accounts.update()`); plus business data + the cast. Default examples use the normalized facets — never leak a vendor's internals into the franchise prototype.
- **`$` is ambient**: `import { $ } from 'business-as-code'` + `globalThis` inside the runtime. It's a **context-proxy** (stable import, dynamic per-business binding via AsyncLocalStorage), so `() => $.Ledger.sync()` resolves to the executing business — **`$ =>` is not required**. The explicit `($) =>` / `(input, $) =>` param is the *same* `$`, optional, for test-injection or step-chaining.

### digital-products, north-star, and the dogfood corpus (2026-06-02)

- **digital-products = the catalog of product abstractions a business offers** — composable PascalCase factories: `App`, `API`, `Site`, `Data`/`Dataset`, `Directory`, `Service`, `Agent`, `Marketplace`, `Domain`. **Every business has `App` + `API` + `Site` by default** (presence/infra); `product`/`products` declares which abstraction(s) it *offers* (the Offer↔Operation binding). **Now co-equal critical-path** — it's the product substance; digital-products + business-as-code co-evolve via the examples.
  - **`Domain` is a product** (builder.domains: ~100 base domains → issue subdomains / sell any-TLD / BYO + Cloudflare custom-hostname for SaaS); the `domain` field sources from it.
  - **`Agent` (product) wraps an `autonomous-agents` `Agent` (worker) as a sellable digital employee** (Priya.do) — the cast↔catalog seam; agents are both labor and inventory. Naming overlap to resolve (product Agent vs worker Agent = same entity, two roles).
- **North-star = the vision/purpose *statement*, not a designated metric.** The qualitative `vision` (optionally `mission`/`values`) is the north star (direction); OKRs + metric-packs are its measurable proxies laddering under it. No `northStar:` metric field.
- **Dogfood corpus (replaces Ledger Loop as the driver — the user's own featured businesses; must actually run):** **headless.ly** (Headless SaaS for AI; `API`; B2A) · **Agentic.Services** (catalog of AI services; `Directory`+`Marketplace`) · **Priya.do** (PM agent as a digital employee for hire; `Agent`) · **apis.directory** (agent-first API directory; `Directory`; B2A) · **patent.click** (patents on demand; `Service`). Each sharpens digital-products + business-as-code together. Ledger Loop stays a generic illustration only.
- **Method: examples-first.** We do NOT have enough to nail the whole interface top-down; the corpus is the forcing function (each example is a book example + a package test/eval fixture + runnable on startups.studio). Write example → surface ambiguities → resolve high-frequency ones into a thin co-evolving `_interface.ts` skeleton → next example re-tests. Interface emerges from the corpus.

## Problem

`business-as-code` is the **economic + governance substrate** — the twin of `digital-objects`' SVO substrate (ADR-0014). `./finance` (Money/Cost/Pricing/OutcomeContract/SLA/Refund/Authority/Ledger/Merchant) is **done; not in scope.** The **control spine** (Goals → OKR → KPI/Metric → Initiative + **Oversight/Reward/Audit** + Process) is sprawling and un-designed, and `Goal`/`OKR`/`KPI`/`Metric` is minted in **six** packages — with `toOrgGoal`/`fromOrgGoal`/`toOrgOKR` converters *already* papering over the drift. `Oversight`/`Reward`/`Audit` are not first-class yet.

## The four stances

1. **Bare types in `@org.ai/types` (true L0)** — canonical Goal/OKR/KPI/Metric are bare structural Things at L0; business-as-code adds Oversight/Reward/Audit on top. Cleanest DAG (all arrows down); org.ai becomes a re-export. *Cost:* L0 becomes domain-load-bearing; structure/governance split.
2. **Canonical in `business-as-code/spine` + accepted inversion** — one home; lower layers import **type-only** via the `./finance` inversion precedent (`Ref = string`). *Cost:* more inversion surface (L3/L4 → L5), erased at build but real.
3. **Control-loop-first** — the headline is a runnable `ControlLoop` (sense → govern → incentivize → record → adapt); the nouns are its parameters, Oversight/Reward/Audit its stages. *Cost:* taxes the static/trivial case; imposes a temporal model.
4. **SVO-native (lean on `digital-objects`)** — a Goal/OKR/Metric *is* a Thing; **Audit IS the Action ledger**; Oversight is a Verb-policy; Reward is an Action (instrument = a finance OutcomeContract). business-as-code mints ~zero new state. Truest reading of ADR-0014. *Cost:* couples business-as-code's public API to the in-flight `aip-p1jz`/`aip-mui7` churn; governance state (policy versioning, budgets/limits) has no first-class home.

## What all four agree on (strong signal — treat as decided)

- **One canonical definition; DELETE the `toOrg*` converters.**
- **Cluster mints become typed faces** — `WorkerGoals`/`WorkerOKR`/`WorkerKPI` (digital-workers), ADR-0013's Goal/Metric spine, autonomous-agents' goals, services-as-software — all collapse to typed views/adapters over the one spine.
- **Metric is the measurable atom; KPI = Metric + target band; a KeyResult is anchored to a Metric** (never a free string). Normalize everything quantitative onto `Metric`.
- **Audit = the `digital-objects` Action ledger** — a governance-typed *query/projection* over Actions, **not a new store** (direct consequence of ADR-0014; finance `LedgerEntry.actionRef` and Audit are two projections of one Action stream).
- **Reward ties to `./finance`** (OutcomeContract / Gainshare / ProofPredicate); it never re-mints economics.
- **Oversight ties to ADR-0013** (escalation seam) **+ ADR-0014** (Tool `SensitivityTier`).
- No cycle (all four argue acyclicity).

## Recommended shape — a 3-layer deep module (same pattern as the Worker port + the Action substrate)

```
L3  ControlLoop (opt-in)      runnable governance loop: sense → govern → incentivize → record → adapt
        │  bare nouns usable standalone — the loop is sugar, never forced (stance 3's own caveat)
        ▼
L2  Governance (business-as-code's real contribution)
        Oversight = a Verb-policy / pure decision over a ProposedAction (ADR-0013 escalate + ADR-0014 tier)
        Reward    = an Action; instrument = a ./finance OutcomeContract/Gainshare; release = a ProofPredicate
        Audit     = a governance-typed query over the Action ledger (NOT a new store)
        ▼
L1  Canonical vocabulary (low + stable)   Goal · OKR · KeyResult · KPI(=Metric+target) · Metric · Initiative
        + schema.org.ai $types · cluster faces are typed adapters over THIS
        [HOME = the one open decision, below]
```

This is the *same* shape the Worker port and the Action-substrate decision converged on: **one canonical substrate (low), governance + typed faces on top, an ergonomic loop as opt-in.**

## The one open decision — where the canonical L1 vocabulary lives (needs grilling + `digital-objects` coordination)

| Home | From stance | Win | Cost |
|---|---|---|---|
| **A. `@org.ai/types`** (true L0, bare structs) | 1 | lightest, most stable, decoupled from runtime churn; cleanest down-only DAG | a second structural home beside `digital-objects` |
| **B. `digital-objects` Nouns/Things** | 4 | max ADR-0014 consistency (Goal *is* a Thing, Audit *is* Actions); one substrate | couples business-as-code's public API to in-flight `aip-p1jz`/`aip-mui7`; requires the runtime |
| **C. `business-as-code/spine`** | 2 | one home, type-only upward imports | multiplies the inversion |

**Lean:** the bare payload *type* in **A** (`@org.ai/types` — stable, dependency-free) **and** registered as a `digital-objects` **Noun** so instances persist/operate as Things and their history *is* the Action ledger (**B**'s SVO operation without coupling the *type* to the churn). Governance (L2) + the loop (L3) stay in `business-as-code`.

⚠️ **This is cross-session and must be grilled, not picked unilaterally.** There's an apparent overlap to reconcile first: both `@org.ai/types` *and* `digital-objects` currently expose `Thing`/`Noun`/`Verb`. That boundary is the `digital-objects` session's call (ADR-0012 / `aip-p1jz`). **The business-as-code session and the digital-objects track share this one seam** (mirrors the Audit = Actions seam) — resolve it together before freezing L1.

## Constraints respected
CONTEXT.md vocabulary; **no new npm packages**; ADR-0002 (Oversight keys policies by `Verb.name` = the digital-objects registry, NOT the ai-functions function registry — kept disjoint); don't redesign `./finance`; `aip-1k4b` (org.ai Role→JobRole); `aip-yqu0` (schema.org.ai business types — satisfied by the L1 `$type` home). Adopting B/the lean adds `digital-objects` as a direct dep (already in the closure via `digital-workers`).
