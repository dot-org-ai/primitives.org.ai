# Tool interface — `digital-tools` (design-it-twice synthesis)

**Status:** designed (chosen shape). Build tracked under follow-on beads (see end).
**Date:** 2026-06-01
**Session:** 1 of 3 hardening the agentic-execution cluster. Siblings: `digital-workers` (the Worker port — `docs/design/2026-06-01-digital-workers-worker-port-interface.md`), `autonomous-agents`+`human-in-the-loop` (the autonomy/oversight spectrum).

## Problem

`digital-tools` owns the **Tool**: *a callable Verb — registers a Verb in the SVO ontology and attaches a handler with auth and optional pricing requirements* (CONTEXT.md). It is where the economic substrate meets execution. The current surface has grown **four parallel entry shapes** (`defineTool` / `toolBuilder` / `verb-registration` / `registry`), a broker bridge (`wrapTool`), the `FunctionRef` union, `track-record`, and a Workers RPC service — the package root exports ~40 names. Four design tensions need resolving:

1. **Authoring vs registration vs wrapping** — four entry shapes; what is the minimal core, what is sugar?
2. **Auth Broker** as an injected port (not hard-wired).
3. **Payment Broker** — negotiating a rail by intersecting an Identity's funding instruments with a Tool's `accepts`.
4. **Oversight taxonomy** — `ToolFamily` + `OversightPattern` attaching to a Tool and handing off to the human-oversight surface.

## The four designs (what each contributed)

Four sub-agents each designed the interface under a different constraint:

- **A — Minimal surface (deep module):** `tool()` + `dispatch()` + `resolve()`; Tool is declarative data, brokers in one `Ports` bag at dispatch. *Contributed:* the Tool-as-data principle and "wrapping is the inside of dispatch."
- **B — Ports & adapters (hexagonal):** Tool declares `requires`; a `ToolRuntime` is composed from five mockable ports (Auth/Payment/Ontology/Oversight/Registry), with `defaultRuntime()` as the batteries-included antidote. *Contributed:* every behavior is an injected, testable port; named-port testability.
- **C — Ergonomic chain (progressive disclosure):** `tool(verb).auth().price().family().watch().handle()`. *Contributed:* the call-site clarity bar, and `Code/Generative/Agentic/Human` as presets on one spine.
- **D — Verb-as-capability (object-capability):** `grant()` + `space().via(brokers).bind().invoke(identity, verb, args) → Action`. *Contributed:* dispatch-by-Verb as the literal center (matches the frozen Worker→Verb→Tool seam), and **`invoke → Action`** as the dispatch primitive.

**All four independently converged on seven decisions** (the strong signal): (1) the Tool is declarative data and names no broker; (2) adopt `id.org.ai`'s payment shapes directly, retiring the local `PaymentRequired`/`PaymentRail`; (3) `tier = max(family.sensitivityImplication)`, derived; (4) oversight handoff is an injected sink — never import `human-in-the-loop`; (5) verb-registration folds into register as an internal idempotent side-effect (ADR-0002 preserved inside); (6) `wrapTool` stops being a separate verb; (7) collapse the four entry shapes.

## Recommended shape — a lean two-surface module

The frozen seam (*"a Worker dispatches Tools via shared Verb identity"* and *"a Worker invoking a Tool produces an Action"*) makes **D's `invoke → Action`** the correct dispatch primitive. We take that, assemble brokers with **B's testability**, present **C's sugar**, and push to **A's minimal surface** — then go one step leaner using this repo's established **ambient-context injection** (`ai-functions`: `configure()` → `withContext()` → call-level options).

The result is **two audiences, two surfaces**, ~6 public names total.

### Surface 1 — Authoring (package root). Pure data; what 95% import.

```ts
export function defineTool<I, O>(spec: ToolSpec<I, O>): Tool<I, O>

export interface ToolSpec<I, O> {
  verb: string                                   // semantic identity (the frozen seam) — REQUIRED
  on?: { subject?: Kind; object?: Kind }         // disambiguates multiple Tools per Verb; inferred from input $type when omitted
  name?: string                                  // defaults from verb
  description?: string
  input?: Schema<I>; output?: Schema<O>          // Zod or JSON Schema
  auth?: AuthNeed                                // { scopes: string[]; credential?: 'oauth' | 'apiKey' | 'none' } — declares NEED, names no broker
  price?: PaymentRequired                        // id.org.ai's union DIRECTLY (bare | charge | session) — local shape retired
  family?: ToolFamily | ToolFamily[]             // side-effect taxonomy → tier DERIVED
  watch?: OversightPattern[]                     // standing cross-invocation oversight
  idempotent?: boolean
  handler: (input: I, ctx: ToolContext) => O | Promise<O>
}

export interface Tool<I = unknown, O = unknown> extends Readonly<ToolSpec<I, O>> {
  readonly tier: SensitivityTier                 // always resolved: max(family.sensitivityImplication) ?? 'general'
  toMCP(): MCPTool                               // method, not a free function
}

export interface ToolContext {                   // assembled by run(); handed to the handler
  identity: Identity                             // id.org.ai Identity (post-auth) — the Subject of the Action
  receipt?: PaymentReceipt                       // present when price was satisfied
  parent?: ActionRef                             // provenance: the Action that caused this call
  emit(signal: OversightSignal): void            // handler → oversight sink, fire-and-forget
}

// taxonomies (folded in from startup-builder/packages/catalog)
export type SensitivityTier = 'general' | 'high-stakes' | 'compliance-binary'
export interface ToolFamily { $id: string; sensitivityImplication: SensitivityTier; abuseSurface?: string }
export interface OversightPattern {
  $id: string
  runsAt: 'invocation' | 'pre-invocation' | 'window' | 'pre-release-gate'
  triggersAction: 'version-pin' | 'quarantine' | 'listing-demote' | 'cost-cap-tighten' | 'operator-ticket'
  detectorClass: string
}

// optional sugar presets (the "Four Functions") — kept, NOT headline
export { Code, Generative, Agentic, Human } from './function-sugar.js'
```

### Surface 2 — Dispatch (`digital-tools/runtime` subpath). What the host / Worker platform imports.

```ts
// ambient brokers — host sets ONCE, mirrors ai-functions configure/withContext
export function configure(cfg: RuntimeConfig): void
export function withTools<T>(cfg: RuntimeConfig, fn: () => Promise<T>): Promise<T>
export interface RuntimeConfig {
  auth?: AuthBroker            // id.org.ai
  payment?: PaymentBroker      // id.org.ai
  oversight?: OversightSink    // the human-in-the-loop seam (a port, not an import)
  ontology?: VerbProvider      // digital-objects { defineVerb, getVerb } — for the verb bridge
  identity?: Identity          // ambient Subject; defaults to anonymous
  registry?: ToolRegistry      // defaults to in-memory
}

// explicit registration — only the by-Verb path + toFetch consult the registry.
// Idempotently bridges to ontology.defineVerb() (ADR-0002: kept SEPARATE inside). Never a defineTool side-effect.
export function register(...tools: Tool[]): void

// THE dispatch primitive — both paths, brokers from context.
//   run(tool, input, identity?)  — direct: you hold the Tool
//   run('send', input, identity?) — Worker path: resolve by Verb identity (+ on)
export function run<O = unknown>(
  toolOrVerb: Tool | string,
  input: unknown,
  identity?: Identity,
  opts?: { on?: { subject?: Kind; object?: Kind }; parent?: ActionRef },
): Promise<Action<O>>

// HTTP edge — one fetch handler for ALL registered tools, routes by verb. Replaces wrapTool().
export function toFetch(opts?: { basePath?: string }): (req: Request) => Promise<Response>

// the human-in-the-loop SEAM — no import of human-in-the-loop; a consumer injects something that implements this
export interface OversightSink {
  watch(tool: Tool, patterns: OversightPattern[]): void   // arm standing detectors at register time
  report(signal: OversightSignal): void                    // detector → operator/HITL queue (fire-and-forget)
}

export interface Action<O = unknown> {                      // the produced SVO triple + outcome
  subject: Ref; verb: string; object?: Ref
  outcome:
    | { ok: true;  value: O; receipt?: PaymentReceipt }
    | { ok: false; reason: 'unauthorized' | 'unpaid' | 'quarantined' | 'error'; response?: Response }
}
```

### Usage

```ts
// (a) free tool — author + call, zero runtime ceremony
import { defineTool } from 'digital-tools'
import { run } from 'digital-tools/runtime'
const greet = defineTool({ verb: 'greet', input: GreetSchema, handler: ({ name }) => `hi ${name}` })
const action = await run(greet, { name: 'Ada' })            // in-memory defaults; anonymous identity

// (b) paid + auth-gated — brokers injected ONCE, then invisible
import { configure, register, run, toFetch } from 'digital-tools/runtime'
configure({ auth, payment })                                 // host, out of band
const summarize = defineTool({
  verb: 'summarize', on: { object: 'Document' },
  auth: { scopes: ['docs:read'], credential: 'oauth' },
  price: { amount: '0.05', asset: 'USDC' },                  // bare PaymentRequired
  handler: (doc, ctx) => llmSummarize(doc, ctx.identity),
})
register(summarize)
const a = await run('summarize', { doc }, workerIdentity)    // Worker path: resolve by Verb → gate → settle → handler → Action
if (!a.outcome.ok) return a.outcome.response                 // pre-baked 401/402 from id.org.ai brokers
export default { fetch: toFetch() }                          // HTTP edge for all registered tools

// (c) family + standing oversight, handing off to HITL
configure({ auth, payment, oversight: operatorQueue })       // operatorQueue implements OversightSink
const refund = defineTool({
  verb: 'refund', on: { object: 'Order' },
  auth: { scopes: ['payments:write'] },
  family: 'payments',                                        // ⇒ tier auto = 'compliance-binary'
  watch: [Patterns.refundSpike, Patterns.abuseDetection],    // armed at register() via OversightSink.watch
  handler: (r, ctx) => {
    const out = ledger.refund(r)
    if (out.flagged) ctx.emit({ pattern: 'refund-spike', subject: ctx.identity })  // → OversightSink.report
    return out
  },
})
register(refund)                                             // arms the standing detectors
```

## The intelligent defaults (the heart of the lean)

- **Brokers resolve from context, then to safe stubs.** No config → in-memory registry, no-op oversight, anonymous identity, no payment. A *free* tool runs with zero setup. A tool that **declares** `auth`/`price` and finds **no broker** in context **fails closed** (throws a config error) — it never silently runs unguarded. The *declaration on the Tool* is load-bearing; the broker is ambient. You cannot accidentally dispatch a paid tool for free.
- **`tier` is always derived** — `max(family.sensitivityImplication)`, or `'general'` if no `family`. Never hand-set.
- **`on`/frame inferred** from the input schema's `$type` when omitted; `name`/`description` default from `verb`.
- **`identity` defaults** to the ambient identity (a Worker sets it once in its scope), then anonymous — so `run('send', msg)` works inside a Worker scope.
- **`register` is opt-in.** The direct `run(tool, …)` path needs nothing registered; only the by-Verb path and `toFetch()` consult the registry.

## How it resolves the four tensions

1. **Authoring vs registration vs wrapping.** Collapsed to **two verbs**: `defineTool` (author, pure data) and `run` (dispatch, both paths). `register` is the only other authoring-adjacent call, and it folds in the verb-registration bridge. `toolBuilder`, `defineAndRegister`, `createToolExecutor`, and `wrapTool` are removed (deprecated shims for one minor — see migration). Wrapping is no longer a separate `(req)=>Response` function; it is the *inside* of `run`/`toFetch`.
2. **Auth Broker as injected port.** A Tool declares only `auth: AuthNeed` (a value). The `AuthBroker` is injected once via `configure({ auth })`, never into the Tool — so the same Tool gates differently per deployment. `run` uses the **sync `auth.check`** hot path (identity already in hand); `toFetch` uses **async `auth.gate`** at the edge and returns the broker's pre-baked denial `Response`. Local `AuthRequirement` narrows to `AuthNeed` and maps to id.org.ai's `AuthRequirement` internally.
3. **Payment Broker.** `price` **is** id.org.ai's `PaymentRequired` union (`bare | charge | session`); the local `{$type, currency, accepts:('x402'|'mpp')[]}` shape and the local `PaymentRail` are **retired** in favor of `{protocol, method, network?, asset?}`. This closes **aip-gdpr** and **aip-nk5y**. `run`/`toFetch` hand `(req?, identity, required)` to `PaymentBroker.settle`/`session`; the broker performs the `Identity.paymentInstruments × accepts` rail intersection. The Tool never negotiates a rail — it declares `accepts` and forwards. Receipt lands on `ctx.receipt`; rejection yields `outcome: { ok:false, reason:'unpaid', response }` (pre-baked 402).
4. **Oversight taxonomy.** `family` and `watch` are pure data on the Tool. `tier = max(family.sensitivityImplication)` is derived once and frozen on `Tool.tier`, and gates which attenuations are mandatory (e.g. `compliance-binary` requires auth). Per-invocation handoff is `ctx.emit(signal)` → `OversightSink.report`; standing cross-invocation `OversightPattern`s (drift / abuse / cost / refund-spike / bias) are armed at `register()` via `OversightSink.watch`. `digital-tools` never imports `human-in-the-loop`; the HITL queue is *whatever the host injects as `oversight`*.

## Naming / decisions this design forces

- **`Tool` is data; `run` is the verb.** A Tool is not callable; `run(toolOrVerb, …)` is the single dispatch primitive for both the hold-a-reference and resolve-by-Verb paths.
- **Two subpath surfaces:** `digital-tools` (authoring) and `digital-tools/runtime` (dispatch). The existing `./registry`, `./worker`, `./client` subpaths stay; `./worker`'s `ToolService` is re-expressed as a thin shell over `register` + `run`.
- **Adopt id.org.ai shapes wholesale** for payment (retire local `PaymentRail`/`PaymentRequired`). `AuthNeed` is the one local auth shape, mapped internally.
- **Verb tie-break:** when multiple Tools share a Verb, most-specific `on.{subject,object}` kind wins; configurable via `RuntimeConfig`. A mis-tagged `on` routes to the wrong Tool — `on` accuracy is load-bearing for multi-Tool Verbs.
- **Brokers via ambient context, not a constructed runtime** — idiomatic (`ai-functions`), and does **not** reintroduce the global state ADR/`verb-registration.ts` forbade (that banned a load-order-dependent *deferred-registration queue*; `AsyncLocalStorage` context is deterministic, override-able, and registration stays explicit).

## Borrow ledger (external → here)

| Borrow | Source | Lands as |
|---|---|---|
| `ToolFamily` taxonomy (10 neutral families, sensitivityImplication, abuseSurface) | `startup-builder/packages/catalog/src/entities/ToolFamily.ts` | `ToolFamily` + `tier` derivation |
| `OversightPattern` taxonomy (6 cross-invocation patterns) | `startup-builder/.../OversightPattern.ts` | `OversightPattern` + `OversightSink` seam |
| AuthBroker / PaymentBroker / Identity / PaymentRequired / RailQuote | `id.org.ai@^0.3.0` | injected ports + adopted payment shapes |

## Constraints respected

- **Frozen:** Worker dispatches Tools via shared **Verb identity** (`run('verb', …)`); `digital-tools` does **not** import `digital-workers`. **ADR-0002:** function registry and digital-objects registry stay separate (the verb bridge is internal to `register`). **Layering inversion** (`digital-tools` → `business-as-code/finance` for `Money`/`CostModel`) intentional & acyclic — kept. **No new npm packages** — broker shapes stay in `id.org.ai`; the `OversightSink` seam lives here.

## Reconciled / closed beads

- **aip-gdpr** (reconcile local `PaymentRail` with id.org.ai) — *closed by this design*: local `PaymentRail` retired, `price` adopts id.org.ai's `PaymentRequired`/`RailQuote` whose rail is `{protocol, method, network?, asset?}`.
- **aip-nk5y** (widen `PaymentRequired` to `charge | session`) — *closed by this design*: `price: PaymentRequired` is id.org.ai's full discriminated union; `toFetch`/`run` route `session` intent to `PaymentBroker.session()`.
- **aip-eyvb** (Tool types for schema.org.ai) — align the `$type` grounding of `Tool`/`ToolFamily`/`OversightPattern` with this shape (epic in progress).

## Reconciliation with ADR-0014 (substrate convergence)

Cross-session review found three sessions each minting their own `Action`. Resolved by **ADR-0014** (the SVO substrate is owned by `digital-objects`; Worker/Tool/Agent/Human are typed faces over it). Consequences for this design:

- **`run(…) → Action` returns the canonical `digital-objects` `Action`** — not the local `{subject, verb, object?, outcome}` shape. The invoked **Tool fills the `instrument`** Frame role; `subject`/`object` are typed `WorkerRef`/`ThingRef` (the `Ref` placeholder narrows to the ref family); `ToolContext.parent` is the Frame's `cause: ActionRef`. The local `outcome: ok|err` union is kept as a **convenience view** over the canonical `status` + `redemption` (`ok:true`→`completed` + receipt; `unauthorized`/`unpaid`→`rejected` with a failed `redemption`; `quarantined`→`escalated`) — same mechanism, not a parallel shape.
- **Two tier axes (ADR-0014 §4).** `SensitivityTier` (this doc) ⟂ `CapabilityTier` (Worker autonomy, ADR-0013) — keep both names. A Tool's `SensitivityTier` gates the **minimum oversight / Worker capability** to invoke it: `compliance-binary` ⇒ mandatory human `ratify`; `high-stakes` ⇒ auth + armed oversight.
- **`OversightSink` mates with ADR-0013.** `OversightSink.report(signal)` and `OversightPattern.triggersAction:'operator-ticket'` route through ADR-0013's **single `escalate` transition** (the only `LifecycleItem` minter), not a second notification path. `OversightSignal` is shaped to be what that seam consumes. Both stay injected ports; neither package imports the other.

## Migration (break vs keep)

- **Keep (1 minor, `@deprecated`):** `defineTool`'s current options bag (additive — new fields optional); `wrapTool(auth,pay,tool)` → shim to `toFetch`; `registry`/`toMCP`/`listMCPTools` → re-export over the context registry.
- **Break (deprecated → removed next minor):** `toolBuilder` (fluent chain earns nothing over the object literal); `defineAndRegister`/`createToolExecutor` (subsumed by `register` + `run`); local `PaymentRail`/`PaymentRequired` types.
