# The SVO substrate (Action/Frame/Verb) is owned by `digital-objects`; Worker/Tool/Agent/Human are typed faces over it

**Status:** accepted (for the agentic-execution-cluster sessions); the substrate additions it implies for `digital-objects` are a coordinated upstream ask, not imposed (see Coordination)
**Date:** 2026-06-01

## Context

Three interface-design sessions hardened the agentic-execution cluster in parallel:
- `digital-workers` — the Worker port (`docs/design/2026-06-01-digital-workers-worker-port-interface.md`)
- `digital-tools` — the Tool (`docs/design/2026-06-01-digital-tools-tool-interface.md`)
- `autonomous-agents` + `human-in-the-loop` — the autonomy/oversight spectrum (ADR-0013)

Each independently defined an `Action` type: digital-workers `{$id,$type,verb,frame,when,status,result,tier,redemption,history}`; digital-tools `{subject,verb,object,outcome:ok|err}`; ADR-0013 a re-dispatched `Action` + a request-lifecycle FSM + `LifecycleItem`. `CONTEXT.md` names the Action *"the unified record — graph edge, event, audit entry — all in one shape,"* and locates Noun/Verb/Frame/Thing/Action in `digital-objects`. **Three parallel `Action` vocabularies is precisely the drift `CONTEXT.md` exists to prevent** — and it would fragment the single audit ledger the whole cluster is supposed to share.

A second, related collision: `digital-tools` derives a `SensitivityTier` (`general`/`high-stakes`/`compliance-binary`) while the Worker port + ADR-0013 use `CapabilityTier` (`code→generative→agentic→human`). Both are legitimately "tier" but are orthogonal axes.

## Decision

1. **`digital-objects` owns the canonical SVO substrate** — `Action`, `Event`, `Frame` (role taxonomy + literal `when`/`where`), the open `Verb` (with conjugations + Frame), `ActionStatus`, and the ref family (`WorkerRef`/`ThingRef`/`ToolRef`/`ActionRef`/`EventRef`). **Action/Event split (`aip-mui7`):** an `Action` is the *mutable* in-progress work record (lifecycle, cancellable); an `Event` is the *immutable* fact it emits on transition. **Metrics and audit query the immutable `Event` ledger (ClickHouse); `Action` is mutable state, not the measurement source** — this corrects the earlier "Audit = the Action ledger" shorthand. The three cluster sessions **import** these and **do not redefine** them. `digital-tools` and `digital-workers` already depend on `digital-objects`, so siblings share one substrate without importing each other — and this aligns with the in-flight digital-objects Frame/Action work (`aip-p1jz` 15-role 5W+H Frame, `aip-mui7` Action/Event split), whose exact shapes are that session's call, not redefined here.

2. **One `Action`, minted once; each package is a typed face that produces/consumes it:**
   - `digital-workers` — the Worker fills `subject`; `WorkerVerb` (the seven coordination verbs) is a named subset of the open `Verb`; a dispatch mints an `Action`.
   - `digital-tools` — the invoked **Tool fills `instrument`**; `run(…) → Action` returns the canonical `Action`; its `outcome: ok|err` union is a **view** over `status` + `redemption`, not a parallel shape.
   - `autonomous-agents`/`human-in-the-loop` (ADR-0013) — `escalate` re-dispatches the **same** `Action` at the human tier; a human `LifecycleItem` **is** a pending `Action` at tier `human`.

3. **One `ActionStatus`, adopting the frozen `human-in-the-loop` request-lifecycle FSM** (`pending→claimed→in_progress→completed|released|timeout|escalated|cancelled`) — it is shipped and battle-tested, so the substrate aligns to it rather than inventing parallel names (the Worker-port draft's `working/resolved/expired` collapse into `in_progress/completed/timeout`).

4. **Two tier axes stay distinct, with a defined bridge:** `CapabilityTier` (Worker autonomy) ⟂ `SensitivityTier` (Tool side-effect sensitivity). A Tool's `SensitivityTier` gates the **minimum oversight / Worker capability** required to invoke it: `compliance-binary` ⇒ mandatory human `ratify` via ADR-0013's escalate seam; `high-stakes` ⇒ auth + armed oversight.

5. **Cross-package coordination crosses seams only as injected ports producing/consuming the canonical `Action`.** `digital-tools`' `OversightSink.report` / `OversightPattern.triggersAction:'operator-ticket'` route through ADR-0013's **single `escalate` transition** (the only `LifecycleItem` minter) — not a second notification path. Neither package imports the other.

## Coordination (not overstepping the digital-objects session)

`digital-objects` is being evolved in a separate worktree (the SVO-runtime redesign, ADR-0012, `aip-q6tc`/`aip-p1jz`/`aip-mui7`). This ADR commits the *three cluster sessions* to consume that substrate; any runtime fields they need that `digital-objects` does not yet expose (e.g. `ActionStatus`, `redemption`, `history` on the runtime `Action`) are a **follow-on ask to the digital-objects session**, coordinated — not a unilateral addition. The cluster faces degrade gracefully: they reference the substrate types and add face-local view types (`WorkerVerb`, the Tool `outcome` view) without forking `Action`.

## Consequences

- **One audit ledger.** Every Worker dispatch, Tool invocation, and human escalation is the *same* `Action`, queryable as one trail — the cluster's whole point.
- The three design docs become **typed-face specs over one substrate**; their inline `Action`/`Verb` definitions are corrected to imports.
- Grounds the schema.org.ai type epics (`aip-gljm` Worker, `aip-eyvb` Tool, `aip-7ie3` Worker/Agent/Human) to the `digital-objects` `$type`s, not three parallel ones.
- No new packages; the `business-as-code` layering inversion and ADR-0002 (function-registry vs digital-objects-registry separation) are untouched.

## ADRs / beads related
- **ADR-0012** (digital-objects SVO runtime layer) — this consolidates onto it.
- **ADR-0013** (agent/human autonomy spectrum) — its `Action` + request-lifecycle FSM are the canonical ones adopted here.
- **ADR-0002** — function registry vs digital-objects registry stay separate (the Verb bridge is internal to `digital-tools.register`).
- Beads: `aip-p1jz` (Frame), `aip-mui7` (Action/Event), `aip-q6tc` (digital-objects follow-ups), `aip-gljm`/`aip-eyvb`/`aip-7ie3` (schema.org.ai types).
