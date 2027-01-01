> SKETCH — exploration, not a decision.

# Process supervision and pull-mode workflows

Sources read: the Basis talk (`projects/sb/research/talks/basis-process-supervision/slides.md` and
`transcript.vtt`), `packages/ai-workflows` on main, the cascade queue-spine on PR #26
(`chore/ai-evaluate-dedup-sandbox-id`), the findOrCreate gate on PR #28
(`feat/aip-jo1o-findorcreate-wiring`), ADR 0004 and ADR 0011 here, `startup-builder`, `sales`, `api.qa`,
and **sb's own ADR-0011** (`projects/sb/docs/adr/0011-step-and-gate-protocol.md`). That last one
matters most: the owner already ruled a pull protocol for sb on 2026-11-12. This sketch is the engine
under that ruling, not a rival to it. Type names below are proposals unless a file is cited.

## 1. What the talk actually says

Mitchell Troyanovsky (Basis), "Process supervision for long-horizon agents", AI Engineer NYC 2026.

**Organisations scale on a signed-off process, not on individual skill.** Slide 4: "A process the firm
*signed off on* … Chosen for our risk tolerance, our work, our clients." Slide 5: "Even the smallest
step *has a process* … The firm's way: the extraction software we chose, used the way we use it" with
"Google it" and "Figure it out on the fly" struck out. "Firms scale on process and trust."

**Coding-agent products leave two gaps** (slide 7, "outsource complexity *to the user*"). A
*competency gap* ("Slop cannon / Not productive / Really good") and a *process gap*: "Each person
decides the process for themselves", where three different paths (one of them "Force a tie") produce
documents that "Look the same". The cure (slides 8, 11): **Simple** ("No agent whisperer required") and
**Reliable** ("Consistent across the universe of situations"), both from being "opinionated".

**Outcome evals cannot cover production** (slide 14): "The evals are the only ones with true ground
truth. I can't prove this one is right. I can test whether the behavior is happening." Three tools
follow.

- **Behavior specs** (slides 17–18). A written opinion kept "Apart from the prompts, skills and
  tools … What we want / Not in its context", with `Applies:` and `Not:` clauses. A model judge reads
  the spec plus the production run and returns `Applies? / Followed? / Evidence`. The example run
  posted a plug entry and the review tool said PASS: "The rec ties. The judge still caught it. **No
  answer key needed.**"
- **Forking** (slide 19). Take the flagged run, go to the "Saved point just before it decides", change
  one thing in the harness, fork ×5, re-judge. Editing the skill and the system prompt each gave
  "Sometimes"; changing the review tool's PASS criterion gave "Yes". "**The fix was the tool, not the
  prompt.**"
- **Simulations** (slide 20). "Render the agent's prompt, skills and tool descriptions into files. A
  coding agent spawns subagents. Each reads the files and pretends to be your production agent."
  "Cheaper, faster than forking. A smoke test while you iterate on the harness."

**Why it matters** (slides 16, 22, 23). Behaviour is the sum of system prompt, skills, tool
descriptions and "Model instincts (written nowhere): Wants the check to pass", so "You can't write
every desired behavior into context explicitly". Outcome evals give "A few cases, one score at the
end"; behavior specs give signal on "Every run, in evals and in production" — "A reward function, one
level up." Trust then climbs a ladder from "Line by line" to "A glance" as "Evidence builds".

## 2. Mapping onto ai-workflows

| Talk | Exists today | What changes |
|---|---|---|
| The signed-off process | `WorkflowBuilder` DAGs; the xstate runtime (`src/state-machine`); `runCascade` (PR #26) | Steps are closures (`StepDefinition.fn`). A step needs a declarative face: instructions, schema, checks |
| Behavior spec + judge | Nothing in `ai-workflows`. `services-as-software` has `EvaluatorPanel` (per ADR 0011) | A `Check` of kind `evaluator` whose result carries `applies / followed / evidence`, defined outside the step text |
| Saved point, fork ×5 | `PersistedMachineSnapshot`, `MachineEventLogEntry`, and `replayMachine` in `state-machine/postgres-adapter.ts` (replays a log under a new `machineId`) | Replay to event *k*, then swap one step or check version: that is a fork |
| Simulations | Nothing | `renderSteps(definition, situation)` writes the public step envelopes to files for subagents to play |
| "The fix was the tool" | n/a | The gate *is* the review tool. Its pass criterion must demand the behaviour ("every difference explained by a source or flagged"), never the proxy ("it ties") |
| Trust ladder | sb's assurance grades (`declared` … `confirmed`) | Each check result carries a grade; autonomy per step rises with accumulated passes |

One real mismatch. The talk's judge reads the **trajectory**. In pull mode the server never sees the
consumer's trajectory, only what is submitted. So pull-mode process supervision works three ways: cut
steps finely enough that the step sequence *is* the observable process; make submissions carry
evidence (sources, the inputs relied on); accept an uploaded transcript only at grade `declared`.

```ts
// packages/ai-workflows/src/pull/types.ts (proposed subpath `ai-workflows/pull`; no new package)
export interface StepSpec {
  id: string
  version: string
  instructions: string // public: what to produce
  doneWhen: string // public: the bar, in words
  output: JSONSchema // plain JSON Schema: Layer 0 cannot import zod wrappers from ai-functions
  checks: CheckSpec[]
  fanOut?: { over: string; maxParallel: number } // one order per item of a prior output
}

export interface CheckSpec {
  id: string
  version: string
  kind: 'schema' | 'code' | 'evaluator' | 'attestation'
  description: string // public
  fix: string // public: what to change when it fails
  run: CheckRunner // server-only; an evaluator's rubric, thresholds and holdouts live behind this port
}

export interface CheckResult {
  id: string
  pass: boolean
  applies?: boolean // behavior-spec checks: did the situation arise at all?
  detail: string
  fix: string
  evidence?: string[]
  grade: AssuranceGrade // 'declared' | 'estimated' | 'sampled' | 'graded' | 'attested' | 'measured' | 'confirmed'
}

/** The one seam. Push and pull are two implementations of it. */
export interface StepExecutor {
  execute(order: WorkOrder): Promise<Submission>
}
```

`Check`, `Gate` and `assurance grade` have no headword in this repo's `CONTEXT.md`; they come from sb
(ADR-0011 clauses 3–6). Adopting them here is a new definition and needs the owner's say (question 6).

## 3. The pull protocol

A server-side state machine holds state, order and acceptance. The consumer's agent supplies the
cognition. sb ADR-0011 already says exactly this: "The server owns state, sequence and acceptance. The
customer's own agent (any MCP, CLI or API client) supplies the cognition."

```ts
export interface WorkOrder {
  runId: string
  orderId: string // hash(runId, step.id, itemKey, attempt): the idempotency key
  step: Pick<StepSpec, 'id' | 'version' | 'instructions' | 'doneWhen' | 'output'>
  checks: Array<Pick<CheckSpec, 'id' | 'version' | 'kind' | 'description' | 'fix'>> // never `run`
  inputs: Record<string, unknown> // accepted outputs of earlier steps, plus server-assembled context
  itemKey?: string // set when this order is one item of a fan-out
  attempt: number
  evaluatorAttemptsLeft?: number
  leaseExpiresAt: string
}

export type Next =
  | { status: 'work'; orders: WorkOrder[] } // more than one means parallel: hand each to a subagent
  | { status: 'waiting'; waitsFor: string; retryAfterSeconds: number }
  | { status: 'done'; result: unknown }

export interface Submission {
  output: unknown
  evidence?: string[]
  usage?: { model: string; inputTokens: number; outputTokens: number } // self-reported, grade `declared`
}

export interface PullSession {
  start(workflow: string, input: unknown): Promise<{ runId: string; next: Next }>
  next(runId: string): Promise<Next> // a pure read; safe to call after losing context
  try(orderId: string, s: Submission): Promise<{ checks: CheckResult[]; wouldAccept: boolean }>
  submit(orderId: string, s: Submission): Promise<{ accepted: boolean; checks: CheckResult[]; next: Next }>
}
```

Behaviour, in the order an implementer meets it:

- **Idempotency.** `submit` is keyed on `orderId` plus a hash of the output. The same pair returns the
  stored answer. A different output on an accepted order is refused.
- **Resumability.** All state is server-side. An agent that loses its context calls `next(runId)`.
- **Branching.** Guards run on accepted outputs, server-side. The consumer never sees a branch it did
  not take.
- **Parallel steps.** xstate parallel regions or a `fanOut` yield several orders in one `Next`. Each
  has its own `orderId`, so the consumer can give one to each subagent, and they submit independently.
- **Partial credit.** A fan-out step accepts item by item. `next` keeps returning only the items still
  open. Within a gate, sb's rule applies: stop at the first failing tier, report every failure in it.
- **Retries.** A failed `submit` returns `checks[]` with each `fix`. Code checks retry freely.
  Evaluator checks have a bounded allowance (sb clause 11: three, reset by a founder Approval).
- **`try`.** Runs schema and code checks only. Rehearsal is free and the judge cannot be probed (sb
  clause 7).

### One definition, two modes

The session is an xstate machine: each step is a state whose `meta` holds the `StepSpec`; `next()`
reads the active states' meta; `submit()` runs the gate and, on a pass, sends the event that advances
the machine. The only difference between push and pull is the `StepExecutor`:

```ts
// push: we execute. Lives above Layer 0 (it imports ai-functions).
const push: StepExecutor = {
  execute: async (o) => ({ output: (await generateObject({ schema: o.step.output, prompt: render(o) })).object }),
}
// pull: they execute. Pure Layer 0: park on the existing durable port.
const pull = (durable: DurableExecutionAdapter): StepExecutor => ({
  execute: (o) => durable.waitForEvent<Submission>(`submit:${o.orderId}`, '7d'),
})
```

`waitForEvent` already exists on `DurableExecutionAdapter` (`src/durable-execution.ts`), and under
Cloudflare Workflows a waiting run costs no CPU (ADR 0004). The executor can be chosen **per step**, so
one run can push the crown-jewel steps and pull the rest. The gate runs in both modes, so our own
generations are supervised by the same checks.

### Worked trace: three steps of sb's idea-to-waitlist (steps 1–3 of ADR-0011's ten)

```text
agent  > start('idea-to-waitlist', { idea: 'bookkeeping for dental practices' })
server < work [ order A: step capture-idea, schema {problem, who, whyNow}, checks [schema, code:no-empty-fields] ]
agent  > submit(A, { output: { problem: '...', who: 'solo dentists', whyNow: '...' } })
server < accepted. next: work [ order B: step customer-profile
           inputs { idea: <A's output>, occupation: <server-side lookup> }
           checks [schema, evaluator:profile-names-an-observable-trigger] attemptsLeft 3 ]
agent  > try(B, draft)          -> schema fails: 'jobsToBeDone needs at least 3 items'   (no judge run)
agent  > submit(B, fixed)       -> refused. evaluator: applies yes, followed no,
                                   evidence 'trigger is a trait, not an event'. fix: 'name the event that...'
agent  > submit(B, fixed again) -> accepted, grade `graded`.
server < work [ order C1..C3: step offer, fanOut over 3 pricing variants, maxParallel 3 ]
agent  > (spawns 3 subagents; each submits its own C_n)
server < C1 accepted, C3 accepted, C2 refused by the claim guard: 'promise "same-day close" has no backing record'
agent  > next(runId)            -> work [ C2 only ]
```

### Transport

`PullSession` is transport-neutral. The projections:

- **MCP server**: three tools (`next`, `submit`, `try`) plus `start`. This is the first one to build,
  because the consumers are agents.
- **HTTP**: the same four operations. sb's convention is a `422` refusal carrying `checks[]`.
- **CLI**: `next` / `submit --file`, for agents with a shell and no MCP.
- **Claude Code skill**: a ten-line loop ("call `next`; do each order; `try`, then `submit`; give
  parallel orders to subagents"). The skill holds no step content.

How those four are generated from one declaration is the sibling exploration
(`2026-11-15-api-primitive-and-surface-generation.md`). The seam: `PullSession`'s four operations
become rows in its `Operation[]` table.

Prior art, one line each:

- **MCP sampling** (`sampling/createMessage`, spec 2025-11-25): the *server* asks the *client's* model
  for a completion. That is push control with consumer-paid tokens: a third `StepExecutor`. It needs
  the client to declare the `sampling` capability, and I did not verify which clients do.
- **MCP tasks** (`tasks/get`, `tasks/result`): experimental in 2025-11-25. The natural fit for
  `waiting`.
- **MCP elicitation**: asks the *user* for input. Right for founder approvals, wrong for work orders.
- **Temporal / Cloudflare Workflows signals**: `waitForEvent` is this. Already adopted.
- **LangGraph interrupts**: the same park-and-resume idea, but the graph runs in the consumer's
  process, so the definition ships whole. That is the property we do not want.
- **Claude Code skills**: ship the whole procedure to the consumer. Pull mode is a skill whose body
  stays on the server.

## 4. The ai-database variant

The seam is half there:

- `generateCascade(options)` in `packages/ai-database/src/cascade-orchestrator.ts` (main) already
  takes `generator?: CascadeGenerator`. Its input (`noun, hints, parentData, rootData, path,
  siblingIndex, siblingCount, feedback`) is a work order in all but name.
- `runCascade` (PR #26) takes a `GeneratePort`.
- `findOrGenerate` (PR #28) takes `generate: (seed, noun) => …`.
- **Not** pull-ready: the schema-operator path (`generateEntity` in `src/schema/cascade.ts`, behind
  `->` `~>` `<-` `<~`) calls `generateObject` directly. It needs the same generator injection first.

```ts
const pullGenerator: CascadeGenerator = async (input) => {
  const order = await orders.open({ step: entityStep(input.noun), inputs: input }) // surfaces in next()
  return (await durable.waitForEvent<Submission>(`submit:${order.orderId}`)).output as Record<string, unknown>
}
```

Flow per ref, using the PR #28 gate (`link | mint | quarantine`, i.e. FIND | CREATE | ESCALATE):

1. **The server admits first** (PR #26's `online` timing). A `link` means the entity exists, so no
   order is issued and the consumer spends nothing. This is the database's main value in pull mode.
2. On `mint`, the consumer gets an order: "generate N `Problem` entities under this parent, this
   schema, these sibling names to avoid".
3. On submit: schema check, then `findOrCreate` on the submitted data. Near-duplicates collapse, and
   child `$refs` enqueue as new orders (hence subagent fan-out).
4. `quarantine` becomes either an order back to the agent ("these two look alike; choose or
   distinguish") or a `human-in-the-loop` `LifecycleItem`, which already carries a `CascadeRef`.

Embeddings must stay server-side. The gate depends on two embedding regimes that must never be swapped
(`asymmetric-match` vs `symmetric-collapse`) and on one shared vector space; a consumer's embedder
gives neither.

Risks, plainly:

- `runCascade` is an in-memory `while` loop. Parking for hours inside it means running each iteration
  as a durable step first.
- PR #28 is 144 files and unmerged. Nothing here should depend on it landing soon.
- **Graph poisoning.** A consumer-generated entity that enters a *shared* canonical pool affects other
  tenants. Until an entity is `graded`, it should stay tenant-scoped (ADR 0007).

## 5. Supervision and trust

Order inside a gate, cheapest first (sb clause 10): code checks (schema, invariants, the claim guard),
then evaluator checks, then attestation. All must pass.

- **Skipping is impossible.** Later orders, and the server-assembled inputs they need, are not
  released until the gate passes.
- **Faking is possible.** A consumer can submit plausible text that satisfies a schema. Whether that
  matters depends on who is harmed:

| Submission feeds | Faker harms | Needed |
|---|---|---|
| Their own next step | Themselves | Schema and code checks; grade `declared` is fine |
| A one-way door, a bill, a shared pool, a portfolio decision | Us or others | `graded` or stronger for the artifact; `attested / measured / confirmed` for claims about the outside world (sb clause 6) |
| Facts about people or demand ("I ran 5 interviews") | Everyone downstream | The server must observe it (sb clause 15: hosted interviews count, uploaded transcripts do not) |

- **Held-out judge.** The rubric, thresholds and holdout examples never leave the server; `try` skips
  evaluators; attempts are bounded. This is the talk's "Not in its context" enforced by a network
  boundary instead of by discipline.
- **Attested receipts.** `api.qa` binds a verdict to the digest of a spec held outside the
  implementer's write access and signs it with Ed25519 (`src/pinned.ts`, `src/attest.ts`). The same
  move here: a passed gate emits a signed receipt naming the check versions and the output hash. That
  receipt is the "verified artifact" that can be priced and that a third party can re-judge.
- **The talk's loop.** Behavior-spec checks run on every submission, in both modes. A flagged run forks
  from its event log with one check or step version changed. Simulation is unusually faithful in pull
  mode, because the production consumer *is* a coding agent reading rendered step files.

## 6. Economics

The owner's intuition holds for generation, which is the bulk of tokens. It is not the whole bill.

| Cost | Push | Pull |
|---|---|---|
| Generation tokens (incl. the consumer's subagents) | Ours | **Consumer's** |
| Instruction and context tokens | Ours | Consumer's, as input tokens |
| State, storage, waiting | Ours | Ours, near zero while parked (ADR 0004) |
| Schema and code checks | Ours, negligible | Ours, negligible |
| Evaluator runs | Ours | **Ours**, and they multiply with retries; the attempt allowance is the cap |
| Embeddings, vector search, the ratifier band | Ours | **Ours** |
| Retrieval and context assembly | Ours | Ours |

Three things the owner gives up in pull mode. We no longer choose the model, so a weak consumer model
means more refused submissions and more judge runs. We lose our own batch and cache discounts. And the
talk's "be opinionated" about *how* shrinks to being opinionated about *what passes*. I have no
measured numbers; step 3 below produces them.

What can be priced, using the `Pricing` kinds in `business-as-code/finance` (`pricing.ts`):

- **Per accepted step**: `per-invocation`.
- **Per completed run**: `outcome`, with the gate as the `ProofPredicate`.
- **Per attested artifact**: `outcome` at a higher tier; the signed receipt is the proof.
- **Base plus metered judging**: `composite`. sb clause 11 already says evaluator attempts write a
  zero-priced usage record, so the metering exists even where the price is nil.

Push becomes the premium tier ("we run it, on our prompts and models"); pull is the bring-your-own-agent
tier. In `services-as-software` terms, the assurance grade a run reaches is what sets its ceiling.

## 7. The moat question

The standing policy is: cascade content (prompts, manifests, schemas) stays behind the API; primitives
gets the engine. Pull mode fits it in one way and breaks it in another.

**Not protectable.** Anything the consumer's model must read: step instructions, `doneWhen`, output
schemas, examples, check descriptions, and the visible order of steps. A consumer walking the workflow
can record all of it. No obfuscation changes that.

**Protectable.**

- Evaluator rubrics, thresholds and holdouts.
- The data behind each step: canonical entities, embeddings, pools, occupation data, fan-out caps.
- Branches not taken, and the generator that assembles per-run inputs (the consumer sees one instance).
- The record of which opinions pass and fail across all runs: the talk's "additional signal".
- The signing key for receipts, and the state itself.

Two facts make this less painful than it sounds. sb ADR-0011 clause 12 has **already ruled** step text
and check descriptions public and rubrics private, for sb. And `startup-builder/CASCADE.md` lists 43
stages of which only stages 2, 13 and 19 call an LLM; the rest are POOL, GATE, DERIVED or RUNTIME, which
is server-side data and logic that pull mode never ships.

Realistic mitigations:

1. Pull steps carry the *bar* (what, and when it is done), not the tuned generation prompt. The tuned
   prompts stay push-only.
2. Keep crown-jewel stages on the push executor inside an otherwise pulled run.
3. Authenticated runs, per-account run quotas, rate limits.
4. Per-account canary phrasing in step text, so a leaked manual is traceable.
5. Terms of use. Weak alone, useful with 4.

**Verdict.** Under pull mode the prompt stops being the moat. The moat becomes the checks, the graph,
the accumulated signal and the right to attest. The policy should be restated that way for any stage
offered in pull mode; stages whose prompt *is* the value stay push.

## 8. Recommendation

**Build pull mode as an executor seam plus a gate in `ai-workflows`, on the xstate runtime, engine
only, using sb ADR-0011's vocabulary, with sb's idea-to-waitlist as the first consumer.** Do not build
a second step protocol; sb's is ruled and this is its off-platform engine. No new npm package: a
`./pull` subpath on `ai-workflows`.

First three steps:

1. **Types and session, in memory.** `StepSpec`, `CheckSpec`, `CheckResult`, `WorkOrder`,
   `StepExecutor`, and `createPullSession` over `createInMemoryDurableExecution` and
   `createInMemoryStateMachineStorage`. One test runs a three-step machine twice, once with a fake push
   executor and once pulled, and asserts identical accepted outputs and identical `checks[]`.
2. **Cascade through the same seam.** A parked `CascadeGenerator` for `generateCascade` on main (works
   today), then the same for PR #26's `GeneratePort` once it lands. Add generator injection to
   `generateEntity`.
3. **A stdio MCP prototype with Claude Code as the consumer**, running sb's ten steps with one
   behavior-spec check and `fork` over the event log. Measure attempts per gate, judge tokens per
   accepted step, and how often a subagent fan-out item is refused. Those numbers settle the pricing
   unit and sb's sketch attempt count of three.

Questions only the owner can answer:

1. **Moat policy.** Is "prompts are the moat" restated as "checks, graph, signal and attestation are
   the moat" for pulled stages? Which stages are push-only?
2. **Shared graph.** May consumer-generated entities enter a shared canonical pool, and at what grade?
3. **Pricing unit.** Accepted step, completed run, or attested artifact? Are refused evaluator attempts
   free?
4. **Trajectory.** Do we ask consumers for transcripts (graded `declared`), or supervise only what is
   submitted?
5. **Transport home.** Does the MCP projection live in `ai-workflows/worker`, or wait for the sibling
   exploration's `Operation[]` table?
6. **Vocabulary.** Do `Check`, `Gate` and `assurance grade` enter this repo's `CONTEXT.md` with sb's
   definitions?
7. **Order of landing.** PR #26 and PR #28 are both unmerged; is step 2 allowed to target main's
   `generateCascade` first?
