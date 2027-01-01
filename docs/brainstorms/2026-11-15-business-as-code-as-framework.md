> SKETCH — exploration, not a decision.

# business-as-code as a framework ("Next, where the app is a business")

Date: 2026-11-15. Prompt: "explore how business-as-code could be more of a framework like Next."
Binding spec: the book's `THESIS.md` (`/Users/nathanclevenger/projects/books/business-as-code/THESIS.md`).
Everything below is a proposal; nothing was scaffolded, installed or committed.

A library is something you call. A framework calls you: it owns the main loop, the layout, the
build and the deploy. So the question is which loop `business-as-code` should own.

## 1. Where it is today

**On `main`** (`packages/business-as-code`, v2.5.0, exports `.` and `./finance`, no `bin`, no `/worker`):

- `Business()` (`src/business.ts`) validates `name` and fills defaults, then returns the same
  `BusinessDefinition`. It builds no graph and mints no `$id`/`$type`. It defaults
  `foundedAt: new Date()`, so two calls with the same input differ.
- `$` (`src/dollar.ts`) is a finance calculator (`$.margin`, `$.ltv`, `$.runway`) plus a `console.log`.
- `Workflow()` (`src/workflow.ts`) is a static `{ trigger, actions[] }` record. The event-driven
  `Workflow($ => $.on.Customer.created(...))` lives in `ai-workflows`.
- `src/entities/*` is about 11k lines of Noun definitions; `src/finance/*` is the economic substrate
  (types, `Pricing`, `ProofPredicate`, `FinanceProvider`/`Merchant` ports, no adapters).
- `business-as-code/defaults` (THESIS commitment 5) does not exist.

**Off `main`:**

- `wip/observation-meter-qa`: `src/meter/*`. `compilePlan`/`compileBasis` turn a `Pricing`-bound
  `Meter` into ClickHouse materialized-view DDL. This is the first real compiler in the package.
- Same branch, `docs/design/2026-06-02-business-as-code-control-spine-interface.md`: `Business()`
  returns `$`; code and JSON are two faces of one artifact (`$.toJSON()` ⟷ `Business(json)`); three
  ways to get `$` (define, connect, ambient); templates are overlay diffs on a base org. It names
  the extraction source: `explore.startups.studio/app/_lib/business-as-code/` (compose and
  specialize) and `app/_lib/runtime/` (the durable event `$`).
- `chore/ai-evaluate-dedup-sandbox-id` (PR #26): `src/offer.ts` (canonical `Offer`, the
  `access | effort | usage | output | outcome` ladder) and `services-as-software/src/v4`
  (`Service()` → four-layer `Deliverable`, `invoke()`, `match`/`derive`; ADR 0011 there).

**What the book asks for:** `Business({...SaaS, ...})` is the authoring view; the stored form is a
JSON-serializable, content-addressable artifact graph; `$` is what the graph becomes when it runs
("resolves relationships, injects secrets, binds tools, opens event streams, attaches budgets",
ch. 3 "Data First, Runtime Second"). Four function kinds, inherited defaults, goals as rewards,
earned autonomy, fork as the unit of growth.

**The delta:** the book already describes a framework's contract (author → graph → hydrated
runtime). The package has the nouns and none of the three verbs: no compile, no hydrate, no host.

**What consumers do instead** (none imports `business-as-code` or its siblings):

| Consumer | What it has | Boilerplate a framework would absorb |
|---|---|---|
| `startup-builder` | 344 `entities/*.md` with `$id/$type/$context` frontmatter; `pnpm catalog:gen` compiles them to Zod (`packages/catalog-codegen`) | Per-worker `*-singleton.ts` adapter wiring copied between `sites/api-sb` and `sites/api-services`; a port / `-memory` / `-vendor` / `-tests` package family per concern; repeated wrangler bindings; hand-written OpenAPI and about 80 hand-registered routes |
| `ax` | Each `packages/api.*` vertical is exactly `definition.ts` + `seed.ts` + `classify.ts` + `source.ts`; the `agent-experience` kernel serves every face from the Definition | `source.ts` is identical bar names; `definition.ts` and `classify.ts` share one skeleton |
| `api-startups` | 1048 notes, one per startup, steps tagged `code/generative/agentic/human` | `Platform/API Startup Abstraction.md` already specifies "one definition file → REST, MCP, SDK, site, agents.json, pricing, metering" |

`ax` is already a small framework of the kind proposed here: one declaration, a kernel, zero
per-vertical runtime code. `startup-builder` already has the compile step. Both are hand-rolled.

## 2. The framework mapping

Next facts checked against current docs (16.4): `middleware` is now `proxy`; the Adapter API
(`adapterPath`) is stable since 16.2; CLI is `dev`, `build`, `start`, `typegen`, `info`, `upgrade`.

| Next concept | business-as-code analogue | Exists today? |
|---|---|---|
| File path = URL (`app/`) | File path = `$` address: `functions/qualifyLead.ts` → `$.qualifyLead`, `nouns/Customer.mdx` → `$.Customer` | No. `startup-builder` `entities/` and `ax` `definition.ts` are the precedents |
| Nested `layout` | The overlay chain: base org → template (`...SaaS`) → this business → fork (`...acme`) | In explore (`BusinessDefinitionDiff`); not in the package |
| Server/client boundary | The function kind (`Code / Generative / Agentic / Human`) plus autonomy `mode`: who executes, at what cost, under what oversight | Types exist in several places (`services-as-software` v4 `FunctionKind`, `digital-tools`); no single home |
| `next build` → `.next/` | `build` → the artifact graph (JSON, `$id/$type`, content-addressed) plus derived surfaces: `agents.json`, OpenAPI, pricing, Meter DDL | Partly: `meter/compilePlan`, v4 `derive`, `catalog:gen` |
| `next typegen`, typed routes | A generated `$Context<TDefinition>`; a key result whose `metric` resolves to nothing is a compile error | Designed in the control-spine doc; not built |
| `next dev` | Local `$`: in-memory data, in-process workflows, finance in dry-run, human steps routed to the terminal | Pieces: HITL `lifecycle-store-memory`, explore `runtime/store-memory.ts` |
| Adapters (`adapterPath`) | Two kinds: deploy targets (Cloudflare via the `/worker` subpaths, a managed host, local) and provider ports (`FinanceProvider`, database, HITL channels) | Ports exist; no adapter contract |
| `proxy.ts` | Authority and oversight: a policy that runs before an action completes (`AuthorityBoundary`, budgets, `packages/authority`) | Types only |
| `error.tsx` | `escalateTo`, cascade degradation (book ch. 10) | In `human-in-the-loop` and `ai-functions` resilience |
| `next.config.ts` | `business.ts` itself. A second config file would be a second source of truth | — |
| Incremental adoption | Each function's `digital` score 0 → 1; every directory optional; a bare `Business({...})` stays valid | Concept only |
| `create-next-app` | `fork`. The book's unit of creation is a diff over an existing business, not a blank scaffold | No |

**Where the analogy breaks:**

- **Finance is not middleware.** It is always on and cannot be removed. Its Next equivalent is the
  router: part of the framework, not a file you write.
- **A business is not request/response.** It is long-running, event-driven and stateful. The
  per-route render lifecycle, caching and revalidation have no honest counterpart.
- **Deploy is not "upload an immutable build".** A live business has customers, prices in Stripe
  and autonomy grants. Changing it is a diff against live state with irreversible side effects.
  That is Terraform/SST (`plan` → `apply`, drift detection), not `next deploy`.
- **Spread does not compose with directories.** `{...SaaS}` and `{...acme}` are how the book
  inherits and forks. You cannot spread a folder.

**Nearer analogies, each for one part:** Rails for commitment 5 (defaults, the 80% you do not
write); Astro content collections for typed frontmatter Nouns; Terraform/SST for deploy; Next for
the dev loop, file conventions, typegen and the adapter contract.

## 3. A concrete project layout

```
acme/
  business.ts          # REQUIRED, and sufficient on its own. export default Business({...})
  functions/           # optional. one file = one named function; the export's shape picks the kind
    computePrice.ts    #   arrow fn                           → CodeFunction
    qualifyLead.ts     #   { goal, tools, returns, reward }   → AgenticFunction
    approveRefund.ts   #   { assignee, question, options, sla } → HumanFunction
  workflows/
    onboarding.ts      # Workflow($ => $.on.Customer.created(...))
  offers/
    pro.ts             # Offer({ itemOffered, basis: 'access', priceSpecification })
  nouns/
    Customer.mdx       # mdxld frontmatter: $type, fields
  goals.ts             # okrs([...])
  business.lock.json   # the built artifact graph (committed? see questions)
  .business/           # derived surfaces + generated $ types (ignored)
```

Hello world, the whole business:

```ts
// business.ts
import { Business } from 'business-as-code'
import { SaaS } from 'business-as-code/defaults'

export default Business({
  ...SaaS,
  name: 'Acme',
  mission: 'Move freight without the phone calls',
  pricing: (plan, seats) => plan.basePrice + plan.perSeat * seats,
})
```

```ts
// functions/qualifyLead.ts — file name is the function name; no registration
import { $ } from 'business-as-code'
export default {
  goal: 'Decide whether this lead meets our ICP and is ready to buy.',
  context: { icp: $.customer.icp },
  tools: [$.Company.enrich],
  returns: { qualified: 'boolean', score: 'number', reasoning: 'string' },
  reward: (lead) => (lead.closedWon ? 1 : 0),
}
```

```ts
// workflows/onboarding.ts
import { Workflow } from 'ai-workflows'
export default Workflow(($) => {
  $.on.Customer.created(async (customer, $) => {
    await $.send('Email.sent', { to: customer.email, body: await $.draftWelcome(customer) })
  })
})
```

What each command does:

- **`dev`** loads `business.ts`, folds in the convention directories, compiles the graph in memory
  and hydrates a local `$` (memory stores, in-process events, finance in dry-run, human steps as
  terminal prompts). It watches files, exposes `$` in a REPL and lets you fire events by hand
  (`dev --emit Customer.created`). No money moves and no real person is paged.
- **`build`** is pure and uses no LLM. It resolves the spread chain, normalizes to the artifact
  graph and validates it: every function declares a kind; every key-result metric resolves; reward
  lineage reaches Profit or Growth; an `outcome` offer sits within its assurance ceiling. It writes
  the graph, the `$` types and the derived surfaces. Same input, byte-identical output.
- **`deploy`** is `plan` then `apply`. `plan` diffs the built graph against the live one and prints
  what changes: a price that affects N customers, a new autonomy grant, a new spend limit. Changes
  that cross an `AuthorityBoundary` wait for the named human. `apply` hands the diff to the adapter.

## 4. Three framework shapes

**A. File-convention-first (Next proper).** The directories are the API; `business.ts` shrinks to
metadata.
- For: an agent or founder always knows where a thing goes; one function per file gives small
  diffs and cheap reload; it matches what `ax` and `startup-builder` already do.
- Against: nothing works without the CLI; inheritance and fork have no directory form; it
  contradicts the book's "Single-File Company" unless everything compiles back to one object.

**B. Object-first, with adapters (Vite/Hono style).** `Business({...})` is the whole contract and
returns `$`. The CLI is a thin runner over functions the package exports (`compile`, `hydrate`).
Directories are an optional loader that produces the same object.
- For: it is the book verbatim; fork is spread; code ⟷ JSON round-trips; it works in a script, a
  test or a Worker with no CLI.
- Against: less of a "framework feel"; a real business file gets long; fewer guard rails.

**C. Plan/apply (SST/Pulumi).** `business.ts` is desired state; the tool reconciles it with the
live business.
- For: the only honest model for deploy; drift detection is "the map is the territory" enforced.
- Against: says nothing about the dev loop; frames the business as infrastructure, not a program.

## 5. Recommendation

**Build B as the contract, add A as a loader over it, and use C only for `deploy`.**
`business.ts` is always the root and always enough. Convention directories are sugar that fold into
the same `Business()` object before compile. Deploy is a reviewed diff.

Order matters more than shape: **compiler first, runtime second, CLI third, deploy last.** Every
other piece consumes the artifact graph, and the graph is the part the book is firmest about.

**Conflicts with THESIS.md, stated plainly:**

- *Single-File Company* (ch. 3) vs a project layout. Resolved here by making directories a loader,
  not by overriding the book. If the owner wants directories to be primary, the book should change.
- *"The book does not require [the package]"*. A framework raises lock-in. Keeping the artifact
  graph as plain JSON with `$id/$type` is what keeps this sentence true.
- *Commitment 2, "the change takes effect immediately, everywhere"* vs a `plan` gate. I read the
  gate as commitment 8 (autonomy is earned) applied to the business's own source. The owner may
  read it differently.
- *Enums banned*: the function kind is inferred from shape or declared as a string literal. Kept.

**What has to be true of the package first:**

1. **A cycle must be designed out.** `digital-tools`, `services-as-software` and
   `human-in-the-loop` all depend on `business-as-code` (for `./finance`). A host inside
   `business-as-code` that imports them is a workspace cycle. Options: the host takes them by
   injection (`hydrate(graph, { tools, humans, services })`); or the finance substrate moves to a
   Layer 0 home, which `CLAUDE.md` already anticipates; or the host lives in a package above them.
   The compiler has no such problem and can live in the package today.
2. `Business()` must be deterministic and round-trip through JSON (drop the `new Date()` default).
3. The two `$`s merge: the calculator in `dollar.ts` becomes one facet of the runtime `$`.
4. PR #26 (`Offer`) and the `meter` branch land, and the control-spine doc's one open decision (the
   home of Goal/OKR/Metric) is made. The compiler validates against those types.
5. One canonical definition of the four function kinds.
6. `./defaults` ships at least one template. See the first question below.

**First three steps** (all inside the existing package; no new npm package):

1. `compile(definition) → BusinessGraph`: pure, deterministic, with the validations in §3. Test it
   against one dogfood business and against an `ax` `definition.ts` ported by hand.
2. `hydrate(graph, adapters) → $` with in-memory adapters, proven by running the book's chapter 1
   handler end to end. This extracts explore's runtime *engine* only.
3. A `bin` on the existing `business-as-code` package (`dev`, `build`) plus the loader for
   `functions/` and `workflows/` only. Port one `ax` vertical onto it and write the adapter
   contract from what that port needed. `deploy` waits for this.

**Risks:**

- Extraction pressure on explore. The standing policy is engine only, never cascade content, and
  never force explore to take an external dependency early. Step 2 touches that line.
- Three consumers have already built this locally. The framework earns its place only if at least
  one of them moves onto it; otherwise it is a fourth implementation.
- `dev` must make it impossible to move real money or page a real person by accident. That safety
  rail is a feature to design, not a default to assume.

**Questions only the owner can answer:**

1. Are the defaults (base org, named agents, the SaaS template) open source, or part of the moat?
   Without them the hello world is not 10 lines.
2. CLI home and name: a `bin` on `business-as-code` (no new package), or a new package such as a
   `create-*` scaffold (needs your approval and a name). Is `fork` the scaffold instead?
3. Which fix for the cycle: injection, finance to Layer 0, or a host package above the neighbours?
4. Is the built graph committed and reviewed in pull requests (the book says "reviewable in a pull
   request"), or is it build output?
5. Where is the open/managed line, as with Next and Vercel? Is self-hosted Cloudflare a first-class
   adapter, or is the managed platform the reference target?
6. Does the single file stay canonical with directories as sugar, or should the book adopt a layout?
7. A business ships an App, API and Site (`digital-products`). Does this framework orchestrate a
   Next app as the Site, rather than sit beside it?
8. Which dogfood business goes first?
