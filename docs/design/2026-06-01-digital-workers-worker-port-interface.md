# Worker port interface — `digital-workers` (design-it-twice synthesis)

**Date:** 2026-06-01 · **Status:** accepted — frozen Worker-port contract for the agentic-execution-cluster sessions (the 3 breaking-change decisions below ratified 2026-06-01)
**Method:** `design-an-interface` (4 radically different shapes) → compare → synthesize, informed by `aip-52p3`, the `projects/workers` (workers.do/human.do/agent.do) patterns, and the **GitHub** `paperclip` control-plane spec.
**This doc is the frozen seam** the two parallel sessions design against: `autonomous-agents` (the **Agent** filler) and `human-in-the-loop` (the **Person** filler).

## Problem

`digital-workers` owns the **Worker**: the runtime port over a **Person**, **Agent**, or **Role**, carrying an **Identity**, dispatching **Tools**, producing **Actions** (`CONTEXT.md`). Today it's wide+shallow (~150 flat exports), the Worker is a passive data bag, behavior is scattered across free verb functions + an RPC `WorkerInstance` lifecycle + a `$`-`WorkerContext` + a separate `AgentMessageBus`, and the seven verbs (`ask/do/decide/approve/notify/generate/is`) mean three different things at three import paths (the `aip-52p3` problem).

## The four designs (what each contributed)

1. **Minimal / deep** — one method `dispatch(WorkRequest)`; verb is *data*. Max uniformity + mockability; poor discoverability, junk-drawer options, weak per-verb types. → **contributes the deep single-substrate core.**
2. **Max-flexibility** — open registry + composable interceptor pipeline (resolve→auth→payment→escalate→dispatch→audit); new verbs/fillers plug in. Extensible; branded-string runtime-unsafety, steep curve. → **contributes the pluggable pipeline + "add a verb in one place".**
3. **Common-case** — seven ergonomic typed verbs + `$`-workflow surface + an `advanced` namespace. Discoverable, one-line happy path; custom verbs second-class. → **contributes the developer front door.**
4. **SVO-actor** — every call *mints an Action* on a ledger; Identity = capability redeemed at mint; lifecycle = status transitions; the passive record + RPC lifecycle + `$`-context collapse into one model. Principled + uniform audit; ceremony + ledger overhead. → **contributes the substrate semantics + identity-as-capability.**

They are not rivals — they are **three layers of one deep module**.

## Recommended shape: a 3-layer deep module

```
L3  Verb façade (front door)      seven typed verbs + $-workflow surface + advanced escape hatch
        │  thin sugar — no decision logic; the seven verbs live HERE and nowhere else (aip-52p3)
        ▼
L2  Adapter contract (the seam)   graded WorkerAdapter — what Agent/Person fillers implement
        │  resolve target → gate identity → route channel → escalate tier
        ▼
L1  Action-ledger substrate       every dispatch mints an Action; lifecycle = status transitions
        (hidden engine)           coordination = operations on Actions, not a message bus
```

### L3 — the Verb façade (the developer surface)

```ts
type Target = Worker | Agent | Person | Role | Team | WorkerRef | string
export const role: (name: string) => Role        // role('CEO') — late-bound to current filler
export const team: (name: string) => Team
export const anyone: (...t: Target[]) => Team     // first-to-respond
export const everyone: (...t: Target[]) => Team   // fan-out / quorum

export interface Workers {
  ask<T = string>(target: Target, question: string, opts?: AskOptions<T>): WorkerAction<AskResult<T>>
  do<T = unknown>(target: Target, task: string, opts?: DoOptions): WorkerAction<DoResult<T>>
  decide<T = string>(request: string, choices: T[], target: Target, opts?: DecideOptions<T>): WorkerAction<DecideResult<T>>
  approve(request: string | Approvable, target: Target, opts?: ApproveOptions): WorkerAction<ApprovalResult>
  notify(target: Target, message: string, opts?: NotifyOptions): WorkerAction<NotifyResult>
  generate<T = string>(target: Target, prompt: string, opts?: GenerateOptions<T>): WorkerAction<GenerateResult<T>>
  is(target: Target, claim: string, opts?: IsOptions): WorkerAction<IsResult>
  readonly advanced: WorkersAdvanced   // custom verb(), withIdentity(), escalation policy, registry
}
export const workers: Workers
// The $-workflow surface = Pick<Workers, the seven verbs>, each auto-recorded as a durable, replayable step.

// A WorkerAction is a Promise (await → typed result) that is ALSO the durable Action record.
export interface WorkerAction<R> extends Promise<R> {
  readonly id: string; readonly verb: WorkerVerb
  readonly subject: WorkerRef; readonly object: WorkerRef   // resolved filler (Agent or Person — invisible unless inspected)
  readonly tier: CapabilityTier; readonly record: Action
}
```
- Argument order optimizes call-site readability: target-first for `ask/do/notify/generate`; request-first for `approve/decide`.
- `advanced.verb(name, target, input)` is the demoted escape hatch for custom verbs (`review`, `synthesize`) — same ledger machinery, no first-class sugar.

### L2 — the graded adapter contract (THE SEAM the two sessions build against)

Borrowed from paperclip's `agent-run/v1`: a **graded** contract — minimum "callable", then status-reporting, then fully-instrumented — advertised via a `capabilities` descriptor so the port degrades gracefully. **Symmetric for Agent and Person**; the only divergence is `executionKind`.

```ts
export interface WorkerAdapter {
  readonly identity: Identity                 // DID + scopes + payment instruments (capability token)
  readonly tier: CapabilityTier               // code | generative | agentic | human
  readonly executionKind: 'run-backed' | 'ownership-only'
  //   run-backed   = Agent: heartbeat/run-tracked; in_progress is execution-strict
  //   ownership-only = Person: routes-and-blocks (notify→channel, wait for response)
  readonly capabilities: AdapterCapabilities  // { resumableSession, statusUpdates, tokenUsage, logStreaming }

  supports(verb: WorkerVerb): boolean

  /** The ONE required method. Port hands a fully-resolved, already-gated Action; adapter performs + reports. */
  perform(action: ActionRequest, hooks: AdapterHooks): Promise<ActionResult>

  /** Optional (ownership-only / long-running): atomic claim + cancel. */
  claim?(action: ActionRef): Promise<void>
  cancel?(action: ActionRef): Promise<void>
}

export interface AdapterHooks {            // the adapter pushes lifecycle up through these
  status(s: ActionStatus): void
  progress(pct: number, note?: string): void
  log(line: string): void
  usage(u: { tokens?: number; costUsd?: number }): void
  escalate(reason: string, toTier?: CapabilityTier): void
}
export interface ActionRequest {
  verb: WorkerVerb; payload: string; schema?: Schema<unknown>; choices?: unknown[]
  frame: Frame; identity: Identity; via?: ContactChannel[]; deadline?: number
}
export interface ActionResult<Out = unknown> {
  output: Out; status: 'resolved' | 'rejected' | 'failed'
  costUsd?: number; tokens?: number; runtimeStatePatch?: unknown
}
export function registerWorker(ref: WorkerRef | Role | Team, adapter: WorkerAdapter): Subscription
```

### L1 — the Action-ledger substrate (the hidden engine)

```ts
// ── Canonical SVO types are OWNED BY digital-objects (ADR-0014) — imported, NOT redefined here:
import type { Action, Frame, Verb, ActionStatus, WorkerRef, ThingRef, ToolRef, ActionRef } from 'digital-objects'
//   exact Frame role-set is digital-objects' call (aip-p1jz 15-role 5W+H Frame); Action + status from aip-mui7;
//   ActionStatus aligns to the frozen human-in-the-loop request-lifecycle FSM (ADR-0013/0014):
//   pending → claimed → in_progress → completed | released | timeout | escalated | cancelled.

// WorkerVerb = the seven coordination verbs — a NAMED SUBSET of the open digital-objects `Verb`.
export type WorkerVerb = Extract<Verb, 'ask' | 'do' | 'decide' | 'approve' | 'notify' | 'generate' | 'is'>

// A Worker dispatch MINTS a digital-objects Action: the Worker fills the `subject` role; an invoked Tool
// fills `instrument` (Payment Broker gates there); `verb` is a WorkerVerb; the Identity-capability
// redemption (scope + rail) rides on the Action as proof. The runtime ActionStatus/redemption/history
// fields are a coordinated ask to the digital-objects session (ADR-0014 §Coordination).
```

**Substrate invariants (the engine `dispatch`/`mint` enforces, hidden from L3 callers):**
- **Identity is a capability redeemed at mint.** The Auth Broker redeems scope at scope-gated Frame roles (`recipient`/`instrument`/`destination`); the Payment Broker negotiates a rail (`Identity.instruments × Tool.accepts`) at the `instrument` role. Denial is a typed `MintError`, never an unguarded call. A `Redemption` proof is stamped on every Action.
- **Role resolves to its current filler at mint time** = membership lookup + scope gate (workers.do `Role`-inheritance + paperclip `principal_type: user|agent` + `principal_permission_grants`). Audit records both the slot and the filler.
- **Coordination IS the ledger** (paperclip's strongest opinion): delegate = assign an Action; coordinate = comment on it; hand-off/fan-out = Action operations. **No separate `AgentMessageBus`.** The existing handoff/fan-out helpers survive only as sugar that produces Action records.
- **Single-assignee + four-concern separation** (paperclip): structure (parent) / dependency (blockers) / ownership (one assignee, Agent XOR Human) / execution (live run). `claim` = atomic checkout lock with stale-lock recovery.
- **Capability tiers are match + escalation chain** bound to org structure: a tier that can't proceed doesn't silently fail — Decide → Delegate-down → Escalate-up; carry request-depth + billing-code so cost/why rolls up to the requester.
- **Governance is a live control surface**: newly-created Workers enter `pending_approval` limbo (record exists, cannot dispatch until approved); pause/resume any Worker/Action; **budget exhaustion auto-pauses** (an invariant, not an afterthought).

## Naming decisions this design forces (ratified 2026-06-01)

1. **Collapse the three "Worker" things.** Today: the passive `Worker` data record, the RPC `WorkerInstance` lifecycle, the `$`-`WorkerContext`. Recommendation: one model — `workers` (the L3 façade) · `WorkerAdapter` (the L2 filler contract) · `Action` (the record). The RPC lifecycle (`spawn/send/receive/fanOut/consensus`) and `AgentMessageBus` become ledger operations. **This deprecates published surface — a breaking change to schedule deliberately.**
2. **`Role` collision.** `org.ai`'s `Role` (HR job-description: skills/permissions) vs the SVO `OrgRole` (slot-with-filler). Per open bead `aip-1k4b`: rename `org.ai` `Role → JobRole/Position`, promote SVO `OrgRole → Role` (semver-major). This design assumes that resolution.
3. **Lazy/recorded dispatch.** workers.do's `.map()`-records-not-executes (AIPromise/Cap'n-Proto pipelining). Recommendation: `WorkerAction` is a thenable that *records* the verb chain so fan-out/hand-off compose as one auditable, batched plan rather than eager per-verb awaits. (Aligns with the repo's existing AIPromise pattern.)
4. **Canonical SVO substrate owned by `digital-objects`** (ADR-0014). `Action`/`Frame`/`Verb`/`ActionStatus` are imported, not redefined; `WorkerVerb` (the seven) is a named subset of the open `Verb`; `ActionStatus` adopts the frozen human-in-the-loop request-lifecycle FSM. The Worker fills the `subject` role; an invoked Tool fills `instrument`.

## What the two parallel sessions build against this

- **`autonomous-agents`** implements a `WorkerAdapter` with `executionKind: 'run-backed'`, `tier: 'agentic'`; `perform` routes fast verbs through `ai-functions.generateObject`; borrows `agent.do`'s `registerAction` registry + goals/memory for durable per-Agent state. Stops exporting the seven verbs (aip-52p3).
- **`human-in-the-loop`** implements a `WorkerAdapter` with `executionKind: 'ownership-only'`, `tier: 'human'`; `perform` delivers over a Channel Adapter and drives claim/progress/escalate/resolve as `ActionStatus` transitions; borrows `human.do`'s `TaskType` (`approval/review/decision/input/validation/escalation`) + `SLAConfig.onBreach` + DO-alarm timeouts. Stops exporting the seven verbs. Houses the BuyerIdentity decision.

## Borrow ledger (external → here)

| Borrow | Source | Lands at |
|---|---|---|
| Graded adapter contract (callable→status→instrumented) + `capabilities` descriptor + hooks + `runtimeState` | paperclip `agent-run/v1` (`doc/spec/agent-runs.md`) | L2 `WorkerAdapter` |
| Single-assignee + four-concern separation + checkout lock | paperclip `doc/execution-semantics.md` | L1 lifecycle / `claim` |
| Coordination IS the task ledger (no side-channel bus) | paperclip `doc/SPEC.md §5` | L1 substrate (retire `AgentMessageBus`) |
| principal_type unification (user\|agent) + scope grants + activity_log | paperclip `2026-02-21-humans-and-permissions.md` | L1 Identity/Role resolution + audit |
| Governance control surface (pending_approval, pause/resume, budget hard-stop) | paperclip `doc/SPEC.md §1` | L1 governance invariants |
| Role-inheritance (Agent/Person fill same Role) + tagged-template lazy dispatch | workers.do (`roles/`, root README) | L2 symmetry + L3 lazy `WorkerAction` |
| `human.do` `TaskType`/`DecisionType`/`SLAConfig` + DO-alarm timeouts | workers.do `objects/human/` | human-in-the-loop session |
| `agent.do` `registerAction` registry + goals/memory | workers.do `objects/agent/` | autonomous-agents session |

## Constraints respected
CONTEXT.md vocabulary (Worker/Action/Frame/Role/Identity/Tool/Channel Adapter); ADR-0002 (function registry ≠ digital-objects registry); the seven verbs overlap by-name with `ai-functions` but are coordination primitives (the disambiguation is the point — they live here, aip-52p3); no new npm packages.
