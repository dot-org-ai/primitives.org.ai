# Portable Program parity coverage ledger

[Current cross-family evidence and exclusions](CURRENT-COVERAGE.md). The entries below are historical at their exact pins.

Research target: [ECMA-262 17.0](https://262.ecma-international.org/17.0/) and
[TC39 Test262 bc82ccc](https://github.com/tc39/test262/commit/bc82ccc) as references.
Neither suite equivalence nor Test262 execution is claimed. Baseline compiler
parser TypeScript 5.9.3; Cap'n Web 0.12.0; Bun 1.3.4. Pinned candidate:
rpc.do `571b9d1200daba67677bec423cc57422bcc75ebb` and primitives
`bb8a779c056bcf100ac02ad636acb924cc0f44cb`.

| Feature | Verdict and scope | Evidence | Proof |
|---|---|---|---|
| Inline TS code as data; terminal if/else; deferred remote calls | Pass, exact narrow fixture only | Existing RPC in-process both-arm run, unsupported co-arm rejection | No machine-checked proof |
| Two-module static named import with aliases; one live integer export | Pass, exact closed fixture and modeled mutable setter | Existing RPC trace and 1,092 compiled source traces; independent 131,070 bounded IR read/write shapes | Handwritten model lemma below; no compiler/runner proof |
| Unknown late opcode / denied out-of-profile input | Pass within test endpoint and closed fixture | Entire-artifact admission before observations; malformed instruction controls | General hostile input admission not verified |
| Arbitrary JS values/coercion, lexical closures, throws, loops and finally | Unsupported by ESM profile | Prior Program prototype separately models selected operations, not parity | None |
| General ESM instantiation, re-exports, cycles, namespace objects, TDZ | Unsupported by baseline | Profile rejects graphs not matching exact two names | None |
| Promises, job ordering, dynamic import, top-level await | Unsupported by baseline | Rejects dynamic imports and fixture-incompatible top-level await | None |
| TS typechecking, runtime lowering of TS constructs, TS compiler semantics | Unsupported by baseline | AST parsing is not typechecking or full runtime lowering | None |
| Filesystem, network, browser/Node APIs, host auth | Deliberately outside host contract | Test observer is explicit and in-process; only mocked transport | No authorization or external-service guarantees |

## Handwritten structural lemma

Take the abstract machines defined by the baseline profile, not all ECMAScript.
Source state is a provider export cell \(e\), aliased by the consumer import;
target state is one integer cell \(c\). Initially \(e = c\). A read emits that
cell unchanged; a write replaces both with the same admitted literal and
emits nothing. Induct on the list of steps to preserve equal cell values and
equal trace prefixes. Under fixed link resolution and trusted admission, the
two abstract semantics therefore agree on every admitted initial value and
write sequence. The 131,070 checks exhaust the **control shapes** for lengths
1–16 (two tags per step); distinct marker tokens expose provenance, but tests
do not independently prove the source recognizer, runtime JS, transport,
admission, resolver, or mathematical reduction assumptions. Say “bounded IR
trace evidence,” never “all JavaScript proved.” No proof toolchain was found
on PATH or in the checked local Elan directory.

## Independent review gate

Pin exact branch commits and subprocess versions. Run normal and discriminating
negative fixtures from a separate worktree or verified clean artifact. Keep
source lowering, wire/reference parity, and formal proof verdicts distinct.
For new execution paths verify complete validation before host operations,
explicit bounded resources, no implicit host methods, and no accidental source
execution. Record unsupported constructs, exact claims and assumptions here.

## Wave 1 independent gate

| Candidate | Pass evidence | Known unsupported or contrary evidence | Proof status |
|---|---|---|---|
| Static ESM graph `0fdb9e83f577b1b4b5798150ef252cc93f0996b9` | Worker: native controlled fixtures + in-process Cap'n Web; independent: cyclic graph emits once, subsequent predecessor read fails with TDZ and preserves prefix; malformed late opcode rejects | Only static named declarations, number cells, assignment and trace; no general early errors, namespaces, re-exports, functions, async or TLA | No proof for SCC execution or complete native ESM |
| Values `267f685047c34e95977abb89f5ef8e21bf5fffeb` | Independent: skipped short-circuit assignment and block-local shadowing produce zero | **Partial with divergences:** accepted `return undefined` returns ReferenceError, and caught TDZ errors escape rather than triggering catch. Restrict or implement before claiming parity for admitted sources. Documented manual primitive throws are separate. | No proof |
| TypeScript frontend `0e29c8b97f3511b551a932ba44834540e3f9291c` | Worker: type-only source, same closed plan through reference and Cap'n Web. Independent: type assertions erased; wrong type vs valid but unsupported runtime expression classified distinctly. | Non-erasable syntax intentionally rejected. Malformed syntax currently grouped under typecheck, not a separate diagnostic phase. No general runtime lowering or validated plugin/module support. | No proof |

Execute `bun verify-esm.mjs <baseline portable-esm.mjs>`, `bun challenge-wave1.mjs
<static-esm-graph.mjs> <portable-values.mjs>`, and `bun challenge-typescript.mjs
<portable-ts.mjs>` against exact reviewed local snapshots with their pinned
dependencies. The values and TS challenge intentionally fingerprint the
known divergences at these revisions; update their expectations after repair
and independent review.

## Wave 2 independent gate

| Candidate | Verdict | Bounds and proof |
|---|---|---|
| Values, closure and language-fault repair `f64aa858b89263a950163b5b6e2952950577bf5d` | Exact Wave 1 failures now pass: global undefined returns undefined; TDZ fault reaches catch. A hand-authored closure test also distinguishes two independently allocated mutable environments. | Scoped fixed, not universal closures or exception equivalence. No new proof. |
| Async ESM DAG `98d3615fa9ce99a9fc13721e62c2dcc6e0bd59a3` | A shared paused dependency in a four-module diamond initializes once; consumer order and observations match the fixed oracle. Rejected pause suppresses both intermediate dependents and the entry. Malformed late opcode is rejected. | One modeled pause in acyclic graph only. General promises, cyclic TLA, dynamic loading, thenables and job ordering remain unsupported. No proof. |
| TS phase fix `4da016dc08c88c881e050ce5368229ef3dcab710` | Assertions remain erasable; parse error, semantic type error and valid but unsupported runtime syntax now classify distinctly. | Fixed audited diagnostics for this closed fixture; no general TS parity. |
| Coexistence dispatch `81fb924519f557de0279b895028a0386e094ff2a` | Re-ran pinned harness in detached independent worktree; five programs multiplex over one negotiated in-process Cap'n Web batch with ordered tagged evidence. | Pins Wave 1 versions 267f685 / 0fdb9e8 / 0e29c8b; it does **not** independently exercise repaired values, async DAG or newer TS boundaries through the combined endpoint. No claim of cross-profile semantics equivalence. |

Reproduce using `bun challenge-wave2.mjs <portable-values.mjs> <static-esm-graph.mjs>`
and `bun challenge-typescript.mjs <portable-ts.mjs> syntax`. The original TS
diagnostics fingerprint at 0e29c8b can be run with final argument
`typecheck`. The integrated transport harness is in the pinned RPC revision,
not duplicated here.

Rechecked proof availability: no established Lean/Lake, Coq/Rocq, Dafny,
SMT, or temporal-model proof tool found on PATH, and no z3, sympy, pysmt Python
modules in the default interpreter. Java/Python/Bun alone are not a verified
checker. Until an approved local proof environment is available, the closest
available checking route is finite symbolic provenance/trace enumeration for
the already closed IR plus the stated inductive lemma; do not label it a
machine-checked compiler proof. A future mechanization should prove binding
resolution and trace preservation separately, then validate the mapping from
admitted AST/IR bytes, rather than verifying an unrelated toy evaluator.

## Wave 3 independent gate

Re-ran each checkpoint's own tests from separate detached worktrees, using
Bun 1.3.4 and the existing local TypeScript/Cap'n Web dependencies. Eleven
tests across four checkpoints passed. No test corpus was downloaded.

| Candidate | Verdict | Bound and proof |
|---|---|---|
| Queued ESM `79e9205117a4646944a9505ebc856cc1cd228043` | Pass: queued serial and sibling suspensions with fulfilled/rejected paths matched the tested native traces; forged late over-budget artifact rejected. | At most eight fixture awaits on a DAG. General jobs, promise assimilation, async cycles and external I/O unsupported; no proof. |
| Typed module through sibling static ESM linker `6858cc34aa12962881b5ae7208f29f00d1c8a31d` | Pass: erasable type-only edge does not appear at runtime; actual emitted JS enters the pinned separate linker and returns the expected mutable trace over RPC; retained effect-only edge is not silently dropped. | Runtime linker pins 0fdb9e8 and rejects effect-only imports under that old profile. This is not evidence for general TS or queued/TLA through the TS compiler. No proof. |
| Objects and aliases `ad109d5ada62f5013dbb5ccd4e4850cbb5d3649e` | Pass: eight values tests; independent extra checks: duplicate own data key then nested alias write yielded 99; writing to null with a computed key evaluated the key then RHS before the catch, matching the fixed native example's 3. | Ordinary bounded own data properties only; reflection, prototype effects, boxed primitives, exotic property semantics, wire object graphs outside scope. No proof. |
| Dispatch integration `7fb7d63` | Pass: same negotiated Cap'n Web fixture batch carries pinned sync/async, values and erased TS profiles; evidence stays separately scoped. | Harness pins own versions; does not combine all language semantics or prove scheduler parity. |

`LiveCell.lean` gives an exact standalone theorem statement and induction
candidate for lowering the already-linked one-cell source model to read/write
instructions, preserving **both ordered trace and final cell** for any finite
statement list. The Lean environment and elaboration/kernel have not been
run locally. Its assumptions (single resolved alias, naturals, total
modeled steps, no host effects) are not the full source recognizer or runtime.

## Wave 4 independent gate

| Candidate | Verdict | Bounds and proof |
|---|---|---|
| Arrays and loop completions `d6f51a5` | Pass: ten candidate tests, including authored native controls. | Dense bounded arrays and the selected loop completions only; sparse arrays, labels and unrestricted runtime remain outside the profile. No proof. |
| Finally `ef8dbea` | Pass: twelve candidate tests, including ordinary abrupt-completion precedence and an uncatchable resource fault crossing abrupt finally. | Finite profile; resource exhaustion is a host-policy outcome, not a JavaScript exception. No proof. |
| Re-export diamonds `acd69f1` | Pass: isolated rerun of re-export test and three prior graph regressions. | Tests shared identity vs ambiguity and explicit precedence, not all ResolveExport edge conditions. No proof. |
| TypeScript const-enum opt-in `23f140f` | Pass: six frontend tests and one TS-to-static-linker regression after supplying exact companion fixture path. | Whole-program local compiler inlining is a narrow opt-in, not arbitrary module emit. Runtime-emitting enum/namespace preserved and rejected when unmodeled. No proof. |
| Coexistence `cc2646c` | Pass: pinned isolated wire harness. | Negotiated in-process batch for pinned profiles; no guarantee every new sibling feature is supported by that integration. No proof. |

### Checked local symbolic reduction

`node symbolic-cell-check.mjs` checks universal **one-step equations** for
the explicitly implemented read/write source and target algebra; it does not
sample concrete numbers or traces. Source and target cell values and trace
prefixes begin as free variables; the only proof premises are equality of
the prior cells and equality of the prior traces. Normalize the target
variables using those premises and compare the two term trees after each
step. A write adds the same free argument without modifying the trace; a
read appends the same observed value and leaves the cell unchanged. The
three intentional incorrect candidate rules are rejected.

The trusted base is the tiny hand-written JavaScript reduction checker,
the definitions in that file, and Node structural equality; the local
induction from initial equivalence is the separate mathematical argument
in the ledger. This is a checked one-step correspondence for a one-cell
**abstract algebra**, not independent kernel verification of the
unexecuted Lean file, proof of the compiler/runtime, nor general ESM proof.

## Wave 5 independent gate

| Candidate | Evidence | Qualification |
|---|---|---|
| Pause/resume `6c1b8cd` | Three pause tests plus twelve values regression tests pass: left/right order, repeated labels bind distinct steps, abrupt rejection stops later effects, wrong plan and malformed replies reject. | Only the exact bounded expression/checkpoint profile; not a host promise queue or cross-process durability guarantee. |
| Namespace/default `89dcaf7` | Native fixture + interpreted + in-process RPC trace pass; absent ambiguous member and forged late instruction reject. | Selected namespace reads, default/aliases only, no full namespace exotic-object, thenable or dynamic semantics. Composed namespace/queued dcb5c80 separate and not yet independently verified. |
| TS authored diagnostic mapping `0eee724` | Nine tests including exact source token after multiline type erasure and rejection of ambiguous/malformed mappings; TS-to-static-linker rerun passes. | Exact bounded token matching, not arbitrary rewritten source-map fidelity. |
| Mixed dispatch `92b69ce` | Independent in-process integration harness passes including mixed language/admission failure isolation. | Pins older values, static/queued/re-export and TS snapshots from local TSV; not a new integration test of pause, namespace or source mapping. |

The local symbolic checker now checks a **fixed list-induction
certificate** for the same abstract one-cell model: empty execution from the
same arbitrary initial cell/empty trace, exact relation over prior cell and
ordered trace, both constructor cases with source-to-target opcode mapping,
and symbolic equality of the next related states. Four malformed certificates
(mismatched initialization, weak hypothesis, missing constructor, wrong
opcode) are rejected. The explicit trusted inference rule is structural
induction on lists of the two instructions; the checker does not parse
Lean or independently mechanize JavaScript. Do not confuse checkpoint shape,
compile evidence, runtime conformance or abstract-cell proof. See RESUME.md
for isolated Mac continuation/reproduction.

## Wave 6 independent gate

| Candidate | Evidence | Qualification |
|---|---|---|
| Lexical checkpoint `b340353` | Eight tests, plus an independent controlled native comparison: pending body throw survives replay until cleanup rejects, which overrides it; same legal checkpoint and reply deterministically reconstruct the same cleanup step. | Checkpoint only binds plan format/bytes, step, and reply shape. The fixture treats prior replies as supplied data, not authenticated history. No storage, durable ownership, settlement authority, dedupe, or exactly-once proof. |
| Restricted async SCC `a9bc6dd` | Eight ESM regression/paired-SCC tests pass with native ordering/failure controls. | Closed two-node SCC, exactly one fixture await. Does not prove general async cycle evaluation, scheduling or dynamic import. |
| Explicit TS module suffix `b89b74d` | Ten tests including TS-to-linker checks and .mts to .mjs graph/suffix diagnostics. | Restricted compiler host and source profile, not full Node module resolution or all package semantics. |
| Transport pause `994fe4e` | Two integration tests pass, incl. versioned wire start/resume with JSON checkpoints. | Manifest uses pause `6c1b8cd`, not the latest lexical checkpoint runner. No runtime authentication evidence. |

The compiler witness bridge is `validate-source-witness.mjs`: independent
restricted textual recognition checks the closed two-module fixture's
known import aliases, initializer, and ordered lowering directly against
the **actual output** of the AST compiler. It rejects swapped effects,
different initialization, or a source operand outside this grammar. This
does not assume that the untrusted compiler is a proof. The trust boundary
is the standalone recognizer's small canonical grammar and explicit
mapping into the abstract relation, exact comparison, admitted fixture IR,
and the separate single-cell induction rule. More grammar, parsing or
new instructions require their own proof/checker obligations. No general
semantic equivalence or executable compiler proof exists.

## Wave 7 independent gate

| Candidate | Evidence | Qualification |
|---|---|---|
| Relative .mjs/.js effect requests `929d817` | Nine isolated tests pass including mixed suffixes, ordered bare requests, and pinned .mts erasure handoff. | Synthetic relative paths only; not Node/package resolution or arbitrary host loading. |
| Hermetic TypeScript `baf3cc1` | Twelve isolated tests including approved declaration inputs, virtual graph only, diagnostic phases, and generic erasure. | Bounded compiler host and fixtures; no proof of TypeScript or host IO isolation outside this invocation. |
| Wire coexistence `fa6e859` | Four isolated integration tests, including lexical continuations independent of each other and restricted SCC results in the same batch. Manifest binds pause b340353 and SCC a9bc6dd. | Not authenticated checkpoints, effect-authority validation, cross-process durability, or proving universal mixed-runtime equivalence. |

The translation witness checker now verifies a parameterized family of
canonical sources. Vary exported binding and setter names, aliases and
import order, initializer and literal payload, and ordered read/write
sequence. A closed textual recognizer independently resolves names and
predicts the exact admitted artifact, including payloads and sequence order.
Thirty-six generated positive fixtures plus the original and four negative
controls passed. This remains per-artifact translation validation for a
known small grammar and a separate proof of the corresponding abstract
algebra: neither an implementation proof for the host parser/lowerer nor
proof of a general JavaScript or TypeScript execution engine. The checker
does not execute its source.

## Wave 8 independent gate

| Candidate | Evidence | Qualification |
|---|---|---|
| Typed emission to real linker `c12298a` | 15 tests pass; .mts/.mjs with retained ordered requests and value re-export uses the pinned sibling linker, with assertions and satisfies erased in admitted fixtures. | Narrow virtual graph only; not all ESM/TypeScript or resolver semantics. |
| Wire typed effects `fdf86fa` | Five independent local integration tests pass, including hermetic typed emission and literal mixed extensions linking once per logical instance. | In-process Cap’n Web and pinned fixture plans. Logical instance linking is not durable resume, deployment, or arbitrary host resolution. |
| Symbolic cleanup seam | Source completion selection and explicit body/finally/unwind frame model agree for 16 normal/return/throw/abort tag pairs with uninterpreted payload and ordered trace segments; three altered rules fail. | Trust Node structural equality and the hand-written small algebra and frame evaluator. The checker does not use the actual interpreter, model full UpdateEmpty, handle arbitrary JS completions, verify pause or external effects, or prove compilation. |

In the closed cleanup model, normal cleanup retains the original pending
completion, abrupt cleanup replaces it, and the artificial host-abort
bypasses cleanup. The trace comparison witnesses that no cleanup segment
appears in the bypass case and order is body-before-cleanup elsewhere.
Observe that host-abort is an explicit platform choice, not a behavior
attributed to ECMAScript. A later implementation witness needs to relate
real runtime frame transitions and observable traces to these abstract steps.

## Wave 9 independent gate

| Candidate | Evidence | Qualification |
|---|---|---|
| Typed TLA `79092bd` | Sixteen isolated tests including typed TLA reaching pinned async source linker without a runtime-helper rewrite. | One admitted fixture await and typed emit; no general effect model or TS parity. |
| Bundle-local dynamic module `898f870` | One test covering literal dynamic import lazy execution, namespace identity reuse and delayed missing-module failure, through fixed native and RPC fixtures. | Fixed virtual bundle, not remote resolver, async cycles or general module graph parity. |
| Combined wire `8c41683` | Six isolated tests including typed await and literal bundle import with independent traces in one batch. | Coexistence, not one execution semantics or one combined source artifact. No runtime proof. |

Proposed convergence and independent verification conditions are in
`SHARED-IR-GATE.md`. No shared semantic implementation was changed as part
of this verification gate.

## Independent convergence gate

`ab4cd0b` passed 18 typed tests including exact emitted typed graph bytes and
the actual baseline trace. `9f93a78` passed two tests for the normalized
linked-module envelope; `a5a17be` passed three including the actual
typed designated Module export read. `8302e5a` passed 14 Function values
tests and exposes separate scalar result and observation channels.
`98bdba4` passes seven wire tests as an **interim fixture-only adapter**;
it derives its value from an admitted trace and specializes a fixed literal
hole, not the new actual typed runtime ports. Do not present it as full
convergence.

The independent `check-linked-provenance.mjs` checks canonical requested
identities over exact emitted bytes and certifies that both importer reads
name `./state.js:count`, not the observed sibling cell. The actual export
port reads value 8 while the last module observation is 3. The bounded
Function explicitly receives that export, produces observation 99, and
returns 10. Negative controls check switched reachable alias, wrong
result provenance, nonnumeric binding, and wrong destination slot. This
asserts an independently derived exact fixture correspondence and exercises
the actual in-process ports, not a general compiler proof or the real
composed Cap’n Web endpoint. See RESUME.md for the pinned command.

## Real-port wire convergence gate

Wire `38a7eb52d9ff69a5c34891aa6f57f95f77170281` passed eight tests in a
detached worktree. It supersedes the observation-extracting adapter for the
new linked composition: unchanged pinned typed emission, named Module
export read with provenance, explicit Function parameter binding and
distinct observation/result. The transport is Cap'n Web 0.12 in-process,
not a hosted deployment. Prior readers remain experimental compatibility.

Independent alternate authored wire test: a second admitted graph exported
12 while its last observation was 2; the Function observed 77 and returned
8 from `20 - input`. A malformed string port failed before the Module
runner. Module rejection retained its sibling's observation but did not
enter the Function. Exactly one in-process batch and Module, Function,
Module runner order were checked. This is end-to-end fixture conformance.
It is distinct from (1) checked symbolic one-cell/cleanup **models**, and
(2) exact and parameterized source/IR witness checks for narrow grammars.
None establishes full JavaScript/TypeScript semantic parity, anti-replay,
an authenticated receipt chain, or production authority.

## Independent queued Module → paused Function gate

| Candidate | Evidence | Qualification |
|---|---|---|
| Canonical queued linked Module `b73f245` | One test checks serial/sibling callback ordering and scalar output through same canonical artifact over local Cap’n Web. | Fixture callbacks; not general event loop/async SCC/host Promise semantics. |
| Shared Function boundary `f78770f` and synchronous stack overlap `2007338` | Ten and eleven tests respectively pass; shared scalar completion/buffered observation helper and explicitly zero-suspend overlap. | Tree and stack remain two interpreters/representations; passing overlap is not complete equivalence. |
| Queued-to-paused wire `9df1712` | Nine tests pass. The designated Module output begins a Function; its paused receipt gives no observation tape. The in-memory owner publishes the module trace at start and terminal Function tape once, rejects repeat resume, while direct stateless replay reconstructs the same tape without publication. | Single owner/fixture, no external effects, durable storage, process restart/anti-replay, or authenticated settlement tested. |

The independent arithmetic witness checks exact tree, synchronous stack, and
paused stack IR for three variants of noncommutative arithmetic; each is
run at four inputs against the known result. An unchanged valid checkpoint
and reply reproduce the logical tape twice without a sink. Those are
separate observations about interpreter output and owner publication; they
are not an authorization or exactly-once claim. All are bounded conformance
checks, distinct from the previously checked symbolic algebra models.

## Independent branching, dynamic, and lost-reply gate

| Candidate | Evidence | Limits |
|---|---|---|
| Short-circuit stack overlap `575d914` | Thirteen tests passed, incl. left operands/order preserved and skipped RHS does not request a pause. | Fixed branch subset, not general coercion or host callbacks. |
| Canonical dynamic linked envelope `3a2250f` | One test passed; literal admitted bundle edges remain deferred and missing vs TDZ outcomes distinct. | No external loading, generalized async graphs, or proof of module semantics. |
| Lost resume reply `72a0b31` | Nine tests pass. Reply lost after fixture owner committed/published one tape; owner sees terminal retry; stateless replay privately reconstructs result/tape. | Does not recover actual lost reply, authenticate a reply history, or establish restart-safe state/replay suppression. |

The symbolic short-circuit checker verifies 27 branch obligations over the
three logical operators, three left operand classes and three right
completion tags. Left/right payloads and tape prefixes are free terms.
It checks exact retained operand, ordered trace concatenation and the
choice to enter RHS exactly once or not at all. Three defective models
(eager evaluation, nullish/truthy conflation and Booleanization) fail.
The trusted base is the model definitions and structural comparisons in
the standalone checker. Left classification is a premise, not proof of
JavaScript coercion; language parser/scheduler/actual branch code and
trace publication are outside this model.

## Independent conditional, suspended catch, and awaited import gate

| Candidate | Evidence | Qualification |
|---|---|---|
| Conditional stack overlap `0afbcb4` | 15 tests; controlled branch effects, pre-admission of both arms, only chosen await. | Not full JavaScript branch/coercion semantics. |
| Suspended helper/catch `07c6cc9` | 17 tests; helper language throw enters catch prior to cleanup, arithmetic limit cannot masquerade as catchable JS completion. | Closed suspended frames; host abort policy is not ECMA semantics or durable authority. |
| Canonical lazy target await `2971f85` | 2 tests; target await delays deferred root while static sibling proceeds, single target evaluation. | Admitted literal bundled import and fixture queue only, not general dynamic import scheduling. |

Independent extra native control: a body throw enters a handler which pauses,
mutates its cell, sets a pending return, runs cleanup and pauses again.
Verified exact pause sequence body→handler→cleanup, no observation tape while
paused, final tape `[11, 38]`, and cleanup rejection replacing the
pending return without losing that tape. For normal cleanup the return is
preserved. This is a bounded implementation check, not a new formal proof.
The separate symbolic cleanup checker already models host abort and ordered
trace, but does not establish refinement of this runner.

## Independent completion algebra, canonical SCC, mixed wire and typed map gate

| Candidate | Evidence | Qualification |
|---|---|---|
| Common completion helper `95ef320` | 18 tests, incl. language throw entering catch vs host abort remaining outside. | Shared transition helpers are not a merged evaluator or semantics proof. |
| Canonical paired SCC `7bbbc1a` | 2 tests, restricted ready/failed scheduling with unchanged cell provenance through linked/legacy/native fixture paths. Additional independent reverse-discovery control agrees in all three paths. | One closed reachable pair, one modeled await, no deferred edges; not arbitrary SCCs, nested await/job interleaving or general VM parity. |
| Mixed wire `5bb2e67` | 11 tests; deferred target and selected helper catch coexist with independent tapes. | Manifest pins 2971f85 and 07c6cc9, **not** the new paired SCC/shared-helper versions. One fixture batch is not a composed runtime proof. |
| Typed coverage map `22a073d` | 20 tests; checker-only import queries/conditional types erase while corresponding valid JS runtime constructs remain distinct. | Coverage table and fixtures; no general TS emitter/linker proof and not Test262 execution. |

### Minimal restricted SCC reference invariant

Preserve the ordered raw request graph `R`, its aliases and binding-cell IDs
unchanged in the canonical artifact. Traverse `R` depth-first from entry in
listed order. For the one admitted closed pair `{root, peer}`, `root` is its
first discovered member. In the **separate derived scheduling view**, root
waits on peer, peer has no wait on root, and outside dependencies targeting
either member wait for root; do not rewrite alias reads. Link both cells
before execution, maintain initialized/uninitialized state, and start each
body at most once. Outside dependents cannot begin until root settles
successfully; failure propagates preserving prior tape and suppressing
outside dependents. Independent ready siblings may execute while the root
is blocked. A TDZ abrupt completion is not a suspended execution.

The separate order challenge changes which member is discovered first by
placing the watcher request first. In native, legacy and canonical runs
the resulting trace is core:1, sibling:4, core:8, peer:2, watcher:2, entry:8.
This checks the distinction between root discovery, body execution order,
and alias provenance; a fixed sorted-root implementation would fail.

### Main generalization blocker

The common envelope and completion vocabulary still do not define a single
reviewed abstract machine for ECMAScript linking, binding/environment
allocation, call/continuation frames, dynamic resolution and reentrant
async jobs. Multiple runners can agree on a restricted fixture yet disagree
on a general cyclic job graph or abrupt transfer. Define explicit reduction
rules and host boundaries first, then validate source-to-machine and
machine-to-runner refinement against them; general asynchronous SCCs need
per-module status, cycle-root and async dependency state, deterministic job
ordering, explicit rejection and once-only initialization/notification
obligations. This invariant is a **proposal for the already restricted pair**,
not a general proof. TS erasure and Cap’n Web batching are different seams
and do not solve the shared semantics problem.

## Independent ring, operand and step-state gate

| Candidate | Evidence | Qualification |
|---|---|---|
| Shared eager operands c669fb2 | 20 tests pass, including special numbers, scalar coercion and left-first relocation of fragments with branches. | Closed term subset, not generic coercion/host-effects proof. |
| Typed SCC 422423e | 21 tests pass incl. ESM cycle/await preservation through canonical pair. | Strict typed erasure through pinned pair; not general TS or SCC semantics. |
| Mixed wire d696342 | 12 pass including canonical pair, completion separation and rejected admission. | Same batch with bounded cases, not a common full-machine wire spec. |
| Closed ring 9fbc66d | 2 pass, prior pair plus three-member ring which cuts the back edge and gates outside dependents. | Restricted one-await closed topology, not arbitrary SCC scheduling. |
| Explicit step state bd52a12 | 2 shipped tests and extra independent wrong-instruction/terminal control pass. | Serialized frame, operands and tape reconstruct from input/history; no invocation owner in snapshot, authenticated reply history, stateless replay prevention, or publication proof. |

The new fixed shared-machine **model** checks 24 symbolic cases across
runnable/suspended states, observe/suspend/reply, matching/wrong owner and
matching/wrong job. Correct settlement clears pending and advances with its
exact input while preserving tape; wrong owner/job is nonadvancing, and a
reply to the resulting state fails. Three incorrect models are rejected,
including treating settlement itself as an observation. This algebra uses
free payload and tape symbols and a hand-written reference/checker. The
actual bd52a12 fixture independently rejects wrong instruction and terminal
reply and produces tape [12,14] on the admitted path. It has **no owner**
field, so this is only resemblance on the instruction portion, not a
simulation theorem or evidence of owner binding. An old preterminal snapshot
may still be replayed as a pure computation; neither case proves external
publication policy.

### Explicit reducer and emitted-artifact checkpoint

| Pin | Reproduced | Not established |
| --- | --- | --- |
| 981f1cb | Data-only DAG and SCC step records over in-process Cap’n Web; identified deferred-import continuation | Unified Module/Function state, general ESM scheduling |
| 5d6ff42 / 3b504cd | Physical reducer matches selected awaits and cleanup chronology; nested helper frame and binding-free catch replay | General nested-call/handler lowering or refinement theorem |
| 430637b | Serialized emitted ESM reaches real linker with preserved outputs on restricted typed examples | Checker/diagnostic sidecars are not executable and convey no runtime authority; general TypeScript parity |
| b3a8552 | Bounded Function instruction transport with in-memory owner, rejected inconsistent fixture state, once-observed final publication | No portable authority token, cross-process recovery, or transport of a joint module/Function step state |

All are detached conformance evidence, not new machine-checked proof.

At `883df0d` the detached joint wire fixture bridges the owner-produced
Module output to the actual Function reducer; rejects client-provided
Function input and use of an inspection record as resume authority.
Output transfer is not final publication. This closes the fixture-level
joint transport coverage gap, not the portable-authority or durability gap.

Sequential helper support at `cebbc27` preserves distinct dynamic reply
sites despite a common label; the selected second call restores cell 7 and
earlier operand 7. Separate native control matches abrupt second call with
ordered observations [3,7]. This identifies a call site within an execution,
not a globally authenticated invocation or general call-stack proof.

Linked prefix replay at `3a74c95` reconstructs every tested DAG/SCC prefix,
including restricted success, rejection and TDZ; compares the next job,
snapshot and observations with clean execution and rejects inconsistent
records. Valid replay certifies consistency with that admitted model/envelope,
not witness origin, authority to resume, or external observation publication.

At wire pin `3888011`, the verifier replays locally and returns observations
without creating the owner machine or making Function input available.
Independent control rejects exactly the first two records in swapped order
after owner admission, then verifies the empty prefix against the untouched
initial state and first job, before the eventual owner execution returns 26
and publishes [6,10] once. This checks separation in the fixture, not
cross-process owner authentication or replay-proof publication.

Bounded while at `0b23b70` matches admitted native condition/body order;
`262a778` adds distinct repeated pause occurrences in replay and keeps host
fuel exhaustion distinct from language throw. Wire `467a048` returns 10,
publishing [6,7,8,20] only at completion. Independent control answers the
third pause with a rejection addressed to the first pause; it rejects
without publication, and the correct third reply then completes as before.
This is fixture-level occurrence matching, not authenticated provenance or
unrestricted loop parity. Module pin `1b93e7e` adds restricted four/five-node
closed rings with native trace comparison and rejection before effects;
not arbitrary SCC support or a refinement proof.

Paused unlabeled loop control at `bc71631` preserves native continue/break
and final cleanup across restores. Independent altered path continues past
the old exit, returns 5 with tape [5,15], and rejects a continue targeting
the next instruction rather than its loop header. Labeled/nested jumps and
loop-local cleanup crossing are not established. Wire `ae9b5e2` admits
bounded four/five-node rings alongside an independent sibling profile.
At `0d91e52` the native chord has success [3,9,8,2,1,0,2,0] and rejection
[3,9]. Compiler and envelope still reject before a job: cutting only the
previous ring back edge m3→m0 leaves the chord cycle m0→m1→m2→m0.
This is a reproduced coverage gap, not chord support or a broader theorem.

Standalone scheduler `1a1a0018` matches the pinned native chord and rings as
an inert records model: no more than one Boolean await; integer observations.
Independent diamond control reverses sibling request ordering and checks the
same dependency releases both in DFS order, with entry released once. On
rejection, unrelated sibling still observes and neither parent body runs.
Canonical bridge remains open: preserve ordered requests separately from
binding provenance, keep import/re-export aliases at original immutable cell
identities (no CycleRoot substitution on reads), port actual body outcome and
await settlement into scheduler, and release output only from a successfully
settled entry. Verify rejection/TDZ and exact ordered trace on real linked
envelopes, not by precomputing modeled observation records. Current linked
engine still rejects the chord; no proof or broader ESM support.

At `822446a`, pending break/continue targets cross a qualified paused cleanup.
Native fixtures cover normal preservation and cleanup return/throw replacement;
changing the admitted artifact's cleanup target or claimed pending target is
rejected. The separate toy completion checker covers 16 combinations of
break/continue, cleanup tag, and matching/wrong target, using opaque symbolic
targets and Node equality/identity as trusted checks. It rejects dropping
target matching and replacing the pending target with a cleanup target. It
only models a single selected cleanup and checks finite tags with symbolic
targets; no relation to byte offsets, cross-process authority, refinement
proof, nested cleanup, or general control-flow support is established.

Negotiated `307348eb` runs the one-chord profile with real linked cells
(success, fixture rejection, TDZ) against pinned native traces and an
in-process wire endpoint. Only success produces the declared output from
the re-exported canonical cell. Independent controls reject a substitution
with a different member's cell and refuse both starting a chord job stepper
and replaying an empty chord prefix. This is bounded run-to-completion,
not general SCC scheduling, durability, or a proof from the standalone oracle.
Mixed wire pin `7dce3d8` also passes the bounded chord output gate and paused loop jump/return/throw cohorts; this is not a chord-to-Function continuation.

The earlier chord step/replay refusal is superseded **locally** at
`ea097d53`: bounded chord jobs now step real canonical cells and fresh replay
reconstructs prefixes. At wire pin `9d513e0`, a valid replay can show a result
but passing its snapshot to the run endpoint rejects, with no accepted owner
run or publication. Independent control reverses authentic start/settle
records and confirms prefix rejection and zero accepted runs before the
normal batch. This remains deterministic replay verification and does not
authorize checkpoint custody, durable recovery, or external publication.
Values pin `45ea7de` separately tests nested innermost break/continue targets
and distinct inner visits across restores; that newer pin is not implied by
the mixed wire gate.

`75c1008` verifies three lexical loop scopes, rejects ancestral targets and
bounds depth independently of instruction count; `16540bf` verifies the
module-to-nested-loop path over the wire. `35c24afb` separately verifies serial
two-await chord jobs and native success/early/late reject. An authentic later
settlement spliced before the first settlement fails replay. Two-await data
under the older capability fails; conversely, a one-await artifact fails under
the new capability and is admitted under its original older format. This is
local deterministic conformance for the serial profile, not parallel await
support, two-await mixed-wire evidence or authenticated custody.

`74bc0e7` models two parallel TLA branches with separately ordered body
reactions and settlements, against authored Node traces. Independent control:
after m2 rejects, reconstruction retains queued m3 settlement and withholds a
terminal result; appending a false entry release to that settlement fails
verification. No generalized job scheduling or durable custody. `016acc1`
validates lexical labeled jumps in the restricted loop profile. Mixed wire
`19fe572` proves serial chord and labeled control in its test scope only.

Parallel mixed-wire evidence lands at `bf9dbe8` (supersedes the prior
serial-only wire note). Distinct serial/parallel capabilities coexist
with labeled Function execution; invalid capability/shape fails. Independent
control splices the first authentic settlement before its sibling's
authentic reaction; wire replay rejects the reordered prefix and publishes
nothing, then the valid mixed batch still passes. No general microtask
queue proof or cross-process custody is implied.

At `c0f8f2ce` the receiver re-derives the descriptor (version, capability,
width, awaits, topology, reaction mode) from the admitted envelope before
execution. Independently swapping only split→combined reaction mode (both
syntactically allowed descriptor values) on a parallel envelope rejects,
with the endpoint result ledger still empty. Dedicated in-process
matrix test compares the three chord fixture profiles and legacy ring;
it does not make the matrix a portable credential, validate general ESM,
or guarantee atomic processing of mixed-validity request lists.
Values `812f488` separately verified authored native labeled pending jump preservation/replacement in paused finally; no added wire evidence for that revision.

Common resolver `b8fa3c84` independently rejects valid descriptors borrowed
from parallel chord for deferred-await, vice versa, and deferred-await for
queued DAG. Re-derivation is per artifact. Wire `48adaf6` independently
passes chord matrix checks and labeled paused cleanup; that wire pin does
not itself test the later common all-family resolver. Neither result
grants authority or claims batch atomicity.

`c0986ee` sends unchanged TS emission to the actual restricted Function
backend; `8c56c6a` separately verifies scalar parameter frames and forged
argument order rejection. Independent control rejects the first pending
argument, never enters the helper or evaluates the later assignment, and
runs outer cleanup observing [2] on both routes. `8025e73` verifies
all-family dispatch and bounded helper frames over in-process RPC.
`d9c4ac3` adds separately tested bounded two-chord capability; no assertion
that it is part of that wire pin or a general SCC/arguments proof.

`67d416a` matches native omitted/undefined vs null initialization and
completes later argument assignment before a throwing initializer. On
independent rejection of that argument, both routes return its supported string rejection rather than initializer
throw 13; cleanup tape [2] confirms no argument assignment or callee entry.
Numeric rejection replies are outside this profile. Restricted static initializer fixtures only.
`b38b8a8` covers mixed two-chord and unchanged typed helper lowering, not
these later defaults or the figure-eight capability. `23b7a4e` separately
verifies bounded figure-eight module cases.

`52864e5` covers bounded figure-eight output gating and static helper defaults
in one wire batch. Independent rerun executes the valid later-argument
assignment and initializer throw (13, tape [5]), then rejects an out-of-arity
bitmap without another publication. A bitmap that changes valid program
semantics is not inherently malformed; no source-to-wire authenticity claim.
The separate symbolic model distinguishes omitted/undefined from null and
requires argument effect/rejection before default handling under six fixed
cases with opaque symbols. It is model-only, not runtime refinement.

`2b6ee2ea` checks structural bounded single-await SCC admission with held-out
rosette; `6e7c1b0` checks structural and legacy dispatch over in-process wire.
`35abf8b` checks earlier parameter and capture dependencies after arguments
finish. Independent distinction: explicit first argument produces 3 while
mutating capture to 9; dependent default copies 3, not capture, so tape is
[3,3,9]. Claiming 9 for dependent parameter in checkpoint rejects. Runtime
coverage remains the admitted restricted two-parameter profile, not arbitrary
parameter environments, external effect behavior, or refinement proof.

Structural two-await `dc0b6e51` derives initially ready jobs and distinguishes
cross-branch serial behavior from parallel readiness in bounded fixtures;
`f8aa47d` transports the profile and dependent defaults. Parameter TDZ
`dc6f36c` separately checks self/forward references, shadowing, binding-free
catch and opaque abrupt completion at a cleanup pause. Independent native
control rejects cleanup and replaces the pending ReferenceError with the
supported string rejection, no tape observations. Scope is detached
restricted conformance: no native Error object fidelity or general replay proof.

`c97365ed` advances actual module PC within the same body through two awaits
and retains a single final settlement. Independent replay reconstructs the
second resume with no terminal result and rejects splicing the authentic
settlement before that resume; earlier native gates confirm no intermediate
parent release or second initialization. `ae5691f` verifies bounded pure
default expressions: selected arm alone evaluates, both arms validate at
admission, invalid dormant slot/opcode rejects, and selected forward read
yields TDZ. No general suspension, evaluator equivalence or proof claim.
`d2a390a` separately confirms both bounded profiles over in-process mixed wire; not a general cross-layer continuation proof.

`427ce08c` independently reproduces common closed-SCC structural derivation
and descriptor selection; descriptors summarize admitted code, not owner
authority. Bounded rest `2fd7c68` differentiates missing/index presence
from literal null, validates count and reconstructs a fresh scalar-only
frame per activation. Independent second-activation control substitutes
the authentic first activation's equal-length rest array while preserving
the second pause ID; validation rejects and ordinary continuation completes
normally. No first-class arrays, cross-process custody, or broad proof.

`1950bb4` mixed wire verifies unified module descriptors and earlier bounded rest,
not later explicit-undefined handling. `1cdb232` matches native length,
presence and strict-undefined equality for absent, present undefined, and
null. Independent sparse-array substitution keeps length two and
`rest[0] === undefined` but loses `0 in rest`; direct sparse checkpoint and its
JSON-null clone both reject. This does not introduce general undefined values
or array-object semantics. `8141148` separately tests deterministic fixture
delivery to the later active await owner before the earlier owner; no
live external promise scheduling, authenticated owner, or wire coverage.

`ef04e3f` covers non-FIFO fixture delivery and rest presence on wire;
`33bf4e6` locally distinguishes successive suspension occurrences under the
same owner and verifies admission/replay in restricted scheduler fixtures.
`9a9ce03` verifies bounded dense literal spread lowering, equivalent flat
argument order and explicit undefined across pauses. An independent malformed
flattened rest count fails both actual runner admissions before first pause.
`a2c554d` adds occurrence and dense spread mixed-wire evidence. Fixture owner
and occurrence are not authenticated principals; spread is not general
iterator semantics. These are runtime checks, not model refinement proofs.

`cb684be` tests internal Values reactions with an empty host reply history,
native catch/finally order, abrupt cleanup replacement and rejection of
unsupported thenable forms. Independent control adds a syntactically
ordinary external resolution to checkpoint history at the internal
reaction PC: validation rejects rather than treating it as authority.
`4bfb95ce` tests scoped literal intrinsic Promise module awaits, native
sibling-before-resume/rejection traces, and separate parent settlement.
Shadowed/modified Promise, thenables, out-of-profile arguments and even an
empty manual reply channel are rejected. These are lowered modeled jobs,
not host Promise execution or general microtask scheduling/proofs.

cc1edef transports bounded intrinsic base Promise jobs separately from
explicit host pauses. Local c55eaab5 and 0cfce80 model pure .then reaction
before await resume; no arbitrary callback or thenable. Independent
Module replay rejects settling before the reaction and rejects substituting
the would-be incremented scalar 47 for untouched rejection 42. Native
fixtures and internal runtime order support this bounded result. Base wire
pin does not cover .then; modeled jobs are not inferred host replies or a
general microtask proof.

4caea3f covers the earlier one-arm then wire jobs plus scoped host pauses.
5d4ed9d and 6512cc7 separately check bounded two-arm selection,
rejection recovery and rethrow. Independent mutation of dormant fulfillment
recipe on a rejected Promise is refused during validation, rather than
ignored as unreachable. Pinned Values tests distinguish an explicit
language throw from checked numeric overflow; the latter is refused as a
host/model boundary fault, not caught by source catch. No generic Promise or
cross-runtime refinement proof.

3002b8a verifies bounded two-stage Values throw/recovery before awaiting
cleanup. Additional control replaces the second reaction with the authentic
first reaction at the same site, and separately offers an external rejection;
both fail replay and the genuine continuation remains correct.
9ebc2fd covers earlier two-arm intrinsic wire, not multi-stage Values or a
future multi-stage Module. These are runtime conformance checks only.

Original inline and ESM baseline (RPC 571b9d1 with primitives bb8a779) rerun
from restored committed files: compile without effects, local and wire
agreement, live aliases, and 1,092 bounded reference traces. These are
fixture traces, not general proof. Detached Module c68af030 now verifies
two bounded intrinsic stages before resume; latest mixed wire remained
earlier 9ebc2fd at this check.

cfa7418 covers mixed wire two-stage reactions, not the newer bounded-N
pins. b5bd2ec admits at most four Values recipe stages; independently,
even a dormant catch appended as the fifth stage of a successful chain
rejects at lowering. 4bd22b2e separately validates bounded stage-owned
Module chains. These are pinned fixtures, not general Promise/control
semantics, host authority, or refinement.

f56e7e7 verifies the bounded-stage wire profile and legacy negotiation,
not adoption over wire. 7c2684a checks Values adopt then forward as distinct
internal jobs and an authored native microtask pulse. Independent control
substitutes the preceding authentic stage at both new job boundaries and
offers an external rejection on the same site; neither validates. Module
4208850 separately passes its bounded adoption tests. The fixtures do not
establish arbitrary thenable assimilation or general microtask equivalence.

863f125 tests fulfilled adoption against scalar control on in-process wire.
7b9288e separately checks rejected adoption versus direct throw in Values
(two additional owned turns with native pulse fixture). Independent state
control changes only the settled tag from reject to resolve during forward;
the same job ID and scalar do not make that altered state valid. Rejected
adoption was not in the audited wire or pinned Module ref at this gate.

294d4e6 verifies rejected adoption over wire; a9aa4b7 passes bounded Module
rejection adoption separately. 0cafd35 verifies exact TS emission through
owned adoption and direct-throw controls. b7504d8 checks Promise finally
normal/abrupt outcomes and native pulse timing. Independently substituting
the normal cleanup value 99 onto the final internal resume rejects, whether
the original input fulfilled or rejected; valid execution still matches
native. No generic Promise semantics or portable authority claim.

f45eb8c separately checks bounded Module finally and restoration; b4f1cff
exposes same-frontier Values restore and adoption explicitly. Independent
replay control drops the restore action while retaining adoption; it rejects
for normal cleanup of either initial settlement. ad7ef15 checks terminal
wire conformance but not exact cross-reader frontier alignment. No general
Promise semantics or proof claim.

0e5e942 advances wire finally evidence from terminal outcomes to aligned
frontier and timing fixtures. 6cd6154 separately verifies bounded Values
Promise.all scalar projection and ordered input reactions, never external
reply. Independent checks reject second rejection payload replacing first
winner, and reject unsupported operation on nonprojected index during
admission. c2c271d separately covers bounded Module aggregate jobs.
No general array or iterator support, external authority, or proof.

ebb341f tests fixed Promise.all over mixed wire. Separate exact Module and
Values pins admit fixed two-input Promise.race and preserve first queued
winner while processing the losing input. Independent replay control both
substitutes the loser settlement as winner and alters the loser's buffered
argument; either rejects. Pinned settled fixtures only, not wall-clock races
or general iterators, authority, or proof. Race wire was pending at gate.

aea0015 compares fixed race and all on mixed wire. 3eca87a and 995edaf
separately cover allSettled within the fixed input profile: two rejected
inputs still fulfill and missing fields are not projected. Independent
Values control substitutes the other record's reason (null versus 6)
during final resume; replay rejects either direction. No first-class
settled records, arbitrary iterables or general proof claimed.

2aac8c5 tests allSettled tagged-record/scalar wire profiles. Separate Module
and Values any pins cover first fulfillment or ordered aggregate rejection
of two fixed inputs. Independently splicing the genuine final AggregateError
resume into the checkpoint still waiting for the second input rejects,
while the honest ordered two-reason completion passes. Tagged error data
is not a general JS Error object. any wire not landed at this audit.
Subsequent 96fae94 closes the bounded any mixed-wire gap in these fixtures.

3aca490 and 1b54851 use the shared ordered-prefix reduction within their
common admitted scalar profile. Separate Values admission covers extra
null/Boolean inputs where permitted. Independent alternate native matrix
runs 28 fixtures with different admitted numeric pairs, confirms identical
0/1/2-prefix reducer results across exact commits and one native-matching
completion. Finite conformance, not generalized Promise proof; no shared
reducer integration wire pin yet when tested.

723dac5 wire compares exact local Module states and both pure reducers for
admitted aggregate prefixes, remaining counts and one completion. Independent
inspection control injects null into a rejected any input: admitted by the
wider Function reducer but rejected by Module wire inspection; an allSettled
capability on valid any also rejects and neither adds publication. This is
per-artifact domain and version validation; no authority or theorem follows.

Pending race fixture separates delivery from owned reaction and compares
arrival order across bounded native fixtures. Module retains a loser drain
in the modeled scheduler; Function detaches loser rather than reopening
terminal outcome. Optional 2e1444f drain is a separate owner-checked audit
record, not Function resume. Independent native control resolves second
input then rejects first; detached Function keeps second winner 5 and one
cleanup [8] despite late reject. cfc21a0 covers initial mixed-wire lifetime
distinction, not separate terminal audit custody or crash recovery.

61bc52f verifies terminal race recording in a separate wire audit lane,
not terminal Function reopening. Pending any locals 6c201fb3/ac4ca50 maintain
an active second input after first reject. Independent reverse-arrival
control verifies [slot-0,slot-1] after slot 1 arrives first and rejects
substitution of arrival order into the paused cleanup's pending completion.
Pending any mixed wire had not landed at the gate. In-process owner fixture
and tagged completions only, not durable custody or general parity.

9d60d84 independently reruns reversed-arrival pending any wire fixtures.
c3d39cf and 6dee48b separately verify pending all join/first rejection.
Independent Values control changes the earlier-arriving nonprojected
right operand's recorded handle to the still-pending left handle, then
offers the genuine left reply; replay rejects with the original tape empty.
No pending all mixed wire at this gate or general external effect claim.

f2a0105 validates pending all wire order and distinct loser policies.
30ca42ae/a0f71cb and 5ad0c12 verify bounded pending allSettled, including
reversed receipts and Function status-only projection. Independent replay
reassigns the early right rejection to the pending left slot; validation
refuses before status is projected, including two-rejection cases, and
buffered observation tape remains empty. Scoped fixtures, not broad
pending Promise semantics or durable host custody.

83ca633/56d16e7 verify shared pending transition design with distinct
Module and Function payload admission and loser lifetime. Independent
wire inspection reverses a returned partial slot vector client-side;
a fresh read has original [empty,right] order and no publication.
A string rejection accepted by Function fixture profile is refused on
shared-prefix Module wire, also without publication. 5d585ee separately
tests bounded Module input count generalization; not a claim of unbounded
iterables, shared custody or newer mixed-wire coverage.

caeecc9 preserves legacy two-input admission while testing three-input
reverse delivery and rejecting five inputs. Independent control removes
the middle recorded receipt from the partial checkpoint while keeping
other fields, then offers the true final input; replay rejects and the
unmodified checkpoint is unchanged. Module 5d585ee1 ordered-await suite
reran cleanly. Shared wire 83ca633 predates this bounded-count expansion.

aa0942f covers three-input bounded-count wire negotiation/delivery. 5bc46a5
separately tests two sequential Function groups with reused labels and
distinct reply IDs. Independent replay refuses both deleting archived
first-group history and replacing it with authentic live second-group
state, while a genuine second-group reply works. Module sequential was
not available at this checkpoint; bounded sequential fixture only.

22b941bf verifies sequential Module groups with one final module
settlement and next group resuspension. Independent prefix replay identifies
the authentic late delivery as belonging to occurrence 1 even with
occurrence 2 active; retagging that same job to occurrence 2 rejects.
159f669 covers sequential Values wire, not sequential Module mixed wire
at this gate. Fixture correlation is not durable authority.

c0ca0eb closes sequential Module plus Values mixed-wire gate. 9d3b770
separately verifies passive receipt for future overlapping group preserves
current await, entry cell and tape against native ordering. Independent
control replaces current group with the genuine future group's checkpoint
record and offers the real current reply; rejects without mutating the
original checkpoint. Overlapping Module/wire not landed at this gate.

e8a1e3d6 verifies passive future Module group settlement while waiting on
current group. Independent replay refuses splicing A's authentic resume
right after B settles, and later refuses splicing final module settlement
where B's distinct await resume must occur. ab283d8 and 603f779 verify
bounded overlap on mixed wire. No arbitrary await order or durable custody.

cd64c3b/f2018c6 verify latent future-group rejection until its own await.
Strict Node comparator uses explicit supervision of B's native rejection;
it does not replace or consume awaited B and is not a claim about modeled
host notification timing. Independent Values replay edits rejection
reason after A has advanced and tape is [5]; altered internal state rejects,
original path matches the native catch/finally. Wire 603f779 predates
this rejection gate.

b184240 verifies supervised latent overlap rejection on wire. 5010113
separately validates a bounded internal scalar-field heap and alias through
pause. Independent native control distinguishes separate equal-field
objects from an alias; second allocation is outside this source profile,
and fabricating an equal-valued second object plus corresponding reference
in the checkpoint rejects. Internal IDs are not host object identities,
capabilities, or general object semantics.

49bd022 wire covers the bounded one-object alias pause. 4855f42 locally
tests two distinct equal-valued allocations, a backward reference and alias
write matching native. Independent control retargets the third binding
from its authentic object to the other existing equal-valued object while
leaving heap IDs/properties/reference unchanged; replay refuses. Wire
predates the two-object fixture. Module live-cell await was not ready at
this gate. Not general heap semantics or host object capability.

b89e15a distinguishes TDZ/uninitialized bind from initialized old value
during assignment wait, then updates only on successful resume. Independent
replay refuses injecting 42 both into the pre-resume state and into a
rejected resume. 7837993 verifies scoped two-object own-reference wire;
71d1e66 verifies awaited binding alongside heap fixtures. No general
Module dataflow or runtime authority claim.

89eaba44 checks awaited chain against real live binding on successful
resume, not earlier chain jobs. 0bd76ce/7a6075a verify a two-node numeric
cycle locally and over wire. Independent structurally valid-looking swap
of all named bindings between equal-valued nodes, leaving both authentic
cycle edges unchanged, fails checkpoint replay. No general heap topology
or host capability. Wire 7a6075a predates awaited-chain evidence.
Subsequent ce3e5d7 closes the bounded awaited-chain/heap mixed wire gap by using the declared scalar Module result port as the Function input.

b11a484 and 1dba5de verify scoped computed own-key target is pinned before
paused RHS. Independent wire mutation leaves that target valid but replaces
the RHS operand with the pre-key side-effect value; resume refuses without
publication. 9ef6c70 separately verifies awaited Module binding identity
across bounded intrinsic adoption. No broad properties, host handles
or adopted-binding wire coverage implied by 1dba5de.

7a2c139 verifies declared successful Module result after adoption feeding
the computed heap Function on wire. eb58dd0 separately tests scoped own
field deletion, distinguishing absence and present null. Independent
inverse control pauses before deletion and forges the present null field
absent; replay refuses, while genuine resume observes true before delete
and returns false after delete. No general property access or host objects.

a3443ff gates bounded aggregate projection at the binding resume; 09d4c67
tests successful recreation and no recreation on rejected RHS. Independent
inverse control erases the already-recreated field from the later pause's
checkpoint; refuses even when the legitimate recreated value is null as
well as numeric. 16b5cba verifies declared projected scalar feeding paused
recreation end to end without early publication. Bounded, not general
properties/heap/Promise semantics.

0746363/d8eea06 test array deletion as a hole preserving length and alias
identity, with genuine resume writing the intended index. Independent
replay refuses moving the hole to the other index while preserving length
and slot count. 7e240168 separately verifies own allSettled record field
projection to the live binding. No arbitrary sparse construction,
array objects crossing wire, general lookup or proof.
Subsequent 8ed4cb9 confirms declared live allSettled reason to bounded array-hole Function integration over mixed wire.

0743814 and 4a0c1d4 verify bounded array trim/regrowth through two pauses.
Independent control restores original null in a discarded slot but leaves
regrown array length untouched; replay refuses. 05fff5b separately
verifies versioned allSettled status projection and string export read.
This wire pin predates that Module addition; no arbitrary arrays/string
interfaces claimed.

e99685b verifies declared Module status string feeds Values unchanged.
a4fb896 distinguishes catchable invalid array length from a valid length
outside the bounded profile. Independent awaited control resolves the same
request with -1 and with 4: negative reaches source catch/cleanup path;
4 (native legal) refuses without invoking source catch or changing the
original checkpoint. No assertion of broad coercion or general array bounds.

e50d056 verifies Boolean/null assignment preserves the expression result
separately from numeric length. Independent rejected awaited RHS leaves
length 3 and internal tape empty, then exposes only the legitimate cleanup
observation [4] and original throw. 167f00c checks earlier typed Boolean
handoff and error boundary; fa820d2 routes actual Module Boolean into
synchronous Values and selects the stepped fixture. The stepped scalar
interface and host reply are still integer, not direct typed step. Wire
asserts observable result/tape for the fixture; no delivery durability,
general coercion, or proof claim.

a31896a bridges raw declared Boolean into a versioned stepped Program
through the Boolean reply edge, upgrading prior fixture selection only.
518c027 verifies authored true/false assignment results, converted
numeric length, versioned raw Boolean history and exact reply admission.
Independent replay leaves the correct numeric heap length and raw
Boolean reply journal intact, but replaces Boolean assignment result
with corresponding numeric 0/1; validation refuses both. bd86e43c
locally separates real null Module data from lifecycle marker; not
mixed null wire at this gate. Bounded conformance, not runtime proof.

db6d7a9 checks actual fulfilled Module null versus rejected null with no
export, including declared versioned scalar route. cdfa4cac verifies
raw null distinct from waiting/undefined; independently both a reply with
its value field omitted and an accepted-history record later missing that
field reject. d1d139d checks canonical string conversion without changing
the assignment expression. Independent native Node accepts length
"4294967295" (outside profile) and throws RangeError for "4294967296".
No general string conversion, source parity or proof.

e6c7d898 verifies native and static portable cyclic re-export precedence,
missing link failures and TDZ before observation, including in-process
static RPC. Independent fixture leaves a unique valid star candidate;
explicit two-hop cycle still fails, while removing explicit edge resolves
the star and observes 4. Canonical queued is still unsupported: compile
with asyncDag queued rejects Async cycles unsupported, and lowering the
static-reexports artifact rejects No linked successor adapter.

Proof candidate (not checked): for finite admitted immutable export
tables, resolver state is (module key, export name, visited pair set).
An explicit route, if present, is the only recursion and must preserve
missing/cycle result without a star fallback. Otherwise walk only admitted
star requests (excluding default), comparing successful defining-cell
identities, not values. Structural induction on the number of unvisited
pairs, with separate finite star-loop induction, can relate source link
resolution to canonical-cell lowering after fixing a bijection of
defining bindings. This is a linking lemma candidate; it says nothing
about TDZ, evaluation, host effects or runtime verification.

Finite linker-selection model evidence: 84 explicit cases and 21 fallback
cases with at most two star alternatives and outcomes unresolved,
ambiguous, or either of two defining cells. Explicit result is unchanged and
star oracle is never consulted, including explicit unresolved/ambiguity.
Checks reject a fallback-on-explicit-unresolved mutation and a mutation
consulting stars despite explicit result. Assumptions: externally supplied
route outcomes are valid, cell tokens are unique canonical identities and
alternatives are already resolved. This verifies finite model cases only,
not arbitrary graph traversal, caching, implementation refinement, or
runtime evaluation. Prior linking lemma remains a candidate.

9acd0a4b supersedes prior adapter-unavailable note for the new explicit
synchronous open-SCC profile, not the generic queued profile. Actual
canonical envelope execution and its in-process wire agree with native
cyclic precedence/TDZ; missing explicit resolution fails at link. Mutated
async step/false topology reject. An independent replay check changes one
member's derived CycleRoot from barrel to itself without changing its
requests or events; rejects. Prior 105 finite explicit-precedence model
checks are separate, not a proof of this implementation.

b4cc538e verifies the checker follows the two type-declaration edges
even though the emitted Module contains no type-only companion. The
preserved empty import includes the effectful companion and observes
91 before state 7 and entry 7; erased path only observes state/entry.
Exact serialized artifacts pass pinned static linker and in-process RPC.
Independent mutation puts a bad string argument in the erased companion
alone: typecheck reports TS2345 before emission/transport. No typed
runtime cycle or general TS/ESM refinement proof follows.

fafecf58 verifies one-await open SCC under new explicit profile, including
native pre-suspend observations, defer/release ordering, and rejection
without output. Wrong await owner is refused. Independent replay sets
root pending count to zero before tail settles and rejects that snapshot;
rejection has no root/entry observations or export. Not generic async SCC,
durable external settlement, or a linking/runtime proof.

13f8dce verifies exact checked TS emission preserves the nullish expression:
false/empty string return unchanged, null alone suspends RHS; zero is numeric
entry not scalar-reply payload. Type errors reject before emit; declared but
ungranted external RHS still refuses at runtime lowering. 363bc7f tests
bounded Values nullish edges independently. f4c7462f supports serial
tail then root owners with sibling progress and native trace. Independent
replay retags the genuine second root queued resume to tail and refuses.
No claim of generic open SCC, undefined support, or full language proof.

9ab5941 covers independent serial tail/root wire sessions. 7121ee9e separately
adds scripted host deliveries to two concurrently awaiting owners in local
open sibling fixture. Native trace confirms independent sibling continues
after cycle rejection, while importers stay gated. Coupled sibling topology
and duplicate owner receipts reject. Independent reverse-delivery control
changes the initial owned queue to reverse host order; replay refuses even
though reverse delivery using the proper host input is admitted. Not a
general ECMAScript microtask scheduler, live host authority, or proof.

93c1589 integrates both scripted host delivery orders and independent
sibling continuation after tail rejection. Independent counterfactual uses
valid reader/profile and a bound host-grant slot, but supplies a different
same-profile plan admitted for another owner. Exact plan check rejects
before publication and legitimate batch succeeds. c85476d/fb3094c
separately establish scoped optional own-field and computed-key presence:
null receiver bypasses key suspension, missing and own null remain distinct
internally. No general optional-object semantics or owner authentication.

Added reviewable structural induction for a finite expression grammar with
ordered observations, uniquely labeled awaits, value/throw and fixed
short-circuit conditions. Strengthened statement relates arbitrary
enclosing continuations and their reply suffixes; malformed reply labels
stutter. The handwritten mathematical proof is not kernel-checked. Native
differential 60 bounded continuation scenarios and prior 27 symbolic
branch cases validate separate finite models only. No parser/runner
refinement, runtime check, host ordering, loops or proof claim.

40039d49 and 9f27400 verify bounded open DAG readiness, alternate
dependency topology in the same admitted profile, owner-set freeze and
third grant validation. 24151ca confirms TS assertion erasure preserves
parentheses; db30992 matches native grouped-access TypeError versus
contiguous optional chain, and catchability/finally replay in the
bounded profile. Independently replacing the genuine TypeError with
another well-formed language tag (ReferenceError) in pending cleanup
completion rejects. These are detached fixture suites, not broad proof.

### Dependent module stage and paused completion replacement

Detached 08ccb0c (39 wire), 69178089 (49 Module), 56690a8 (4 typed),
3bc00dc (71 Values). The stage is known to the graph but cannot receive
a successful reply until its prerequisite fulfills; rejection does not grant
readiness. Local native controls compare pending owners, traces and outcomes.
This is script- and profile-specific, not general host scheduling or authority.
Typed awaited loop cleanup can replace a pending JS return with break and a
pending JS throw with continue; native and routed runners agree. Independent
replay mutation holds step, payload and target fixed and changes only pending
completion kind (return↔throw); both mismatched records reject despite otherwise
valid shape. Reproduce with challenge-loop-completion-kind.patch at 3bc00dc.
Conformance only; no machine-check of the implementation.

### Two escaped closure activations (f796adc / e423109)

Exact detached Values 72/72 and typed handoff 5/5. Independent replay
control substitutes the adjacent existing closure, environment AND cell as a
coherent triple at the first pause while the two captures are both 4, leaving
the base, step, alias map and supplied value untouched. Replay rejects;
numeric equivalence of current captures does not authorize switching activation.
The unmodified continuation matches actual native fixture result 14 and
observations true, false, 10, 18, 4; three pause occurrences are distinct.
The typed suite executes the emitted artifact and preserves separate checker
errors for bad parameter type and inaccessible capture. Bounded to the admitted
factory/call shape: no general lexical environment semantics, host retention
or authority, or machine-checked implementation proof.

### Caught dynamic evaluation identity and per-iteration lexical capture

Detached exact e21a0d9 (40 wire) and 10133956 (2 linked dynamic): bounded
native/scheduler control distinguishes repeated import of one cached failure
from another module producing that same error kind, and reuses successful
namespace identity. Not generic dynamic import, resolution, or all catch types.
Detached 4c5b3f1 (6 typed) and d09dfef (73 Values) checked the admitted two-iteration
for-let shape; native per-iteration values differ from the var/shared-cell
counterfactual. Independent checkpoint controls reverse two valid bindings
without collapsing them, then independently swap the existing values of both
iteration cells without altering owner IDs. Both reject at each pause. Scope
is that exact admitted shape, and a replay conformance audit, not proof of
general lexical environments, failure identity or runtime authority.

### Joined owned dynamic import and optional direct call

Detached aeb05c2 (40 coexistence), 14bc4ffc (3 Module) and 71f99e0 (74
Values). Native joined import control compares success and rejection; one
target evaluation is shared while each request has its own completion.
Independent replay swaps just the siblings' settled/queued status immediately
before the second catch; no count/target change, and both success/rejection
prefixes reject. Independent optional-call control uses a non-null numeric
callee and rejected argument: native catches the argument rejection rather
than TypeError; stepped run stops for the argument and then routes its
rejection through catch/finally without committing the assignment (4,4).
Profile-specific conformance; not general import ownership, reference calls,
durable completion, or implementation correctness proof.

### Distinct importer owners and saved member receiver

f4574ff3 (4 linked dynamic including native and fixture wire), 50184a8
(8 typed) and 6b17ea3 (75 Values). Independent replay moves both the
settled state and initialized cell contents from the left importer to the
right immediately after the first catch. Same source alias, shared target,
and unchanged counts/root wait do not make that prefix admissible;
reconstruction rejects at step index 6 for both fulfillment and rejection.
Member/aliased receiver sees the argument write through original object
identity, while extraction supplies no receiver and throws unless caught.
Typed this annotation erases without changing behavior. No general
member/reference semantics, dynamic graph scheduling or code-level proof.

### Namespace reflection and scoped lexical initialization

93d3261d (2 native/fixture wire) and 86cd1ca (76 Values) pass detached.
Independent native variation retains both conflicting stars and adds an
explicit re-export of clash; same profile now includes clash in Object.keys
in sorted order, with both read-only TypeErrors, live alpha and post-write
keys unchanged except for the additional name. Scoped lexical controls
distinguish ReferenceError for TDZ, TypeError after evaluating const-write
RHS, and successful initialization to null, with forged early initialization
rejected. No generic namespace descriptors/Reflect nor lexical-scope proof.

### Logical metadata and ordered own destructuring
Detached 9cd28f7f (1), 58756a4 (41 mixed wire), 915f7575 (77).
Independent metadata control supplies the genuinely existing logical
bundle:/entry.mjs URL as an extra operand on the dependency URL read.
Both local and fixture wire reject; no payload-selected URL, and the
original trace has only logical URLs. Native comparison normalizes fixture
file URLs rather than claiming host URL equivalence. Own destructuring
matches native when a paused first default either leaves a present null
alone or changes a later field through an alias; that later read sees the
new value; prototype/computed/rest excluded. Namespace wire confirms
the separate reflection reader coexists with the legacy profile. No
general host metadata, destructuring semantics, or code proof.

### Closed JSON attribute profile and shallow rest snapshots

9994e3ad (1 native and local fixture wire), d82b551 (11 typed), 4dcf50a
(78 Values). Held-out missing wire attribute is rejected with no trace
publication; native missing/unsupported checks produce no observations.
Same bundled file reused across imports has stable identities; two files
holding identical bytes remain distinct. For rest, independently replacing the
copied scalar 7 with the live source's later 99 fails reconstructive replay;
that distinction complements the existing valid heap-reference retarget
negative. Native fixture sees the new value from before the copy, not the
later rewrite, and the existing shallow object identity. These are bounded
controls, not general JSON loading, object copy semantics, or proof.

### Canonical JSON provider and admitted array destructuring
5bb0b100 canonical (1), 158a942 mixed wire (42), c2e26d9 typed array (12),
c079c0e stepped (79) pass detached. Standalone 9994e3ad is not canonical;
canonical evaluator publishes and owns ordering, and the provider derives
bindings only from the closed predeclared JSON payload, no ambient source
loader. Separate malformed test deletes the expected attribute on canonical
wire and gets no observations. Deliberately retargeting 'second' to another
already admitted module with identical bytes is instead a valid *different*
plan, admitted with changed object identity result, not rejection; validation
does not attest the provenance of the artifact or prove its source equivalence.
Array tests cover admitted elisions/holes/later reads after a paused default,
not arbitrary iterator protocols, host loading or code proof.

### Receiver-side registration vs structural/byte identity and bounded array rest

88f14773 (42, independently augmented wire), 7f92984f (42 earlier wire),
and 8588a6c (80 native/stepped Values) pass detached. Added field claiming
the unchanged owner fails receiver structural equality with no runner
or publication. Reversing entry and host object-key insertion order
changes JSON serialization order but does not change record structure;
this is accepted and runs once using the stored artifact. This does not
generalize to changing embedded JSON bytes, and neither registration nor
structural equality authenticates the caller or proves source provenance.
Native admitted array rest distinguishes a present own undefined produced
from a source hole, and later reads after a paused default. No arbitrary
iterators, deployment, or proof of the implementation.

### Authored bounded IteratorClose and separate typed array rest

e1cdff16: 81 native/Values cases (also independently augmented).
Early normal close can replace result with close throw; early close while a
default is already throwing still calls return, but keeps original throw.
Extra native control exhausts before default then rejects the default; no
return observation, original throw survives, and unchanged outer cell 4 is
the only observation. Replay additionally refuses a journal claiming close
already ran during the owned default pause. 3f7b5cb (13) validates typed array
rest and hole densification, not the newer custom IteratorClose. No generic
iterator protocol, receiver lifetime, or language-wide implementation proof.

### Bounded blocked import wait witness / typed IteratorClose

2208d24 (43 local wire), a77a39b2 (5 linked dynamic with extra control),
458c748 (14 typed). Rotating the exact same directed cycle edges retains
a cycle but changes the diagnostic's first edge; prefix reconstruction
rejects it rather than accepting arbitrary cycle ordering. The blocked
diagnostic/inspection is not a completion or continuation authority.
Noncycle and legacy operations settle in the very same raw batch, with only
those owners published. Native shows pending at the fixture observation
cutoff, not a general deadlock proof. Typed close tests execute emitted
ESM profile and retain original abrupt initializer where modeled. No
general dynamic deadlock or ECMAScript correctness proof.

### Syntax-bearing effect preservation candidate

ShortCircuitEffects.lean is dependency-free Lean 4 candidate, **not checked**.
The source uses effect trees and bind, while the compiled Code executes with
an installed continuation frame. Equality is for all modeled finite syntax
trees and enclosing continuations, so it forces exact ordered observations,
selected-only suspension labels and reply branches, raw returned operands and
retained thrown payloads. Two reducing bypass/abrupt witnesses are included.
No proof that actual parser, IR, interpreter, replay, or RPC refine this model;
mismatched deliveries, loops, general values, budgets and authority not in
the Lean model. Node native vs model 60 and finite symbolic 27 plus three
mutants remain separate evidence. No authorized proof kernel located in PATH,
Elan's local tree or inspected project dependency/Homebrew locations; no
downloads or installs. Next authorized kernel gate: run lean on the file,
fix elaboration if needed, and inspect preserve's axioms before calling it
machine-checked.

### Default callable instantiation and for-of close

c09305a mixed wire 44, 0b06a3de 1 augmented default callable, c58ed3f
82 native/stepped. Independently renaming the consumer's import binding
preserves native and model traces; naming the function declaration itself
with identical body preserves native behavior but the prototype explicitly
rejects it (anonymous declarations only), so this is confirmed unsupported.
A rejected loop-body pause before scheduled continue still closes once; the
throwing closer does not replace the rejected body completion. Native and
stepped agree. Conformance only, no general linker/iterator proof.

### Canonical default callable and generator entry/cleanup

9265090 (44 wire), 43b7d660 (1 default callable across both readers),
27cbfcb (1 typed), aedacc7 (2 native/stepped with extra control).
With exporter still unstarted, the hoisted cell is callable but lexical
cell remains uninitialized, matching native cyclic evaluation timing.
Generator independent control swaps only start/yield status with the same
real program counter 0 and scalar cell 4 before forced return. Both replay
directions reject; native shows cleanup only after the first next. TypeScript
emit is handed through unchanged in the pinned profile. Not general generator
throw/yield delegation, compiler equivalence, or code proof.

### Generator injected throw / retained catch state

a737f92 (3 native/stepped) and 37d145f (2 typed) pass detached. Independent
case swaps original cell 4 and caught scalar 6, each individually valid,
without changing the journal or step; refused on attempted forced return.
Genuine forced return 9 at the catch yield returns 9 and runs finally
with original cell 4: assignment has not resumed. Actual native comparison,
including baseline suspendedStart and no-catch cases. Profile-specific,
not arbitrary generator/throw semantics or production proof.

### Cross-lane generator receipt and live callable reassignment

25bb66b (45 mixed wire) and a6e0742f (1 native/linked) pass with held-out
counterfactuals. At the same cursor after A caught throw and B returned, B's
real terminal ticket is refused on A; both cursors and publication stay
unchanged, then original continuations still succeed. This checks local
fixture lane isolation, not authentication, secrecy, or durable custody.
Owner's genuine alternative callable return point changes 11 to 17; pre-write
observations stay 7 and both post-write aliases read 17, matching separately
run Node files and canonical runner. Not arbitrary callable bodies or proof.

### Namespace re-export and delegated pending completion
c19c768 (46 mixed wire), 161f7422 (1 native/linked), 823c85f (3 typed),
6fb908b (5 native/stepped with added control). Native namespace reflects
same-instance forward/default aliases vs distinct mirror with same live
value; canonical and legacy readers agree. For delegate replay, generate
a second actual inner frame by asking for forced return 8 instead of 7:
identical yielded value and cell, different pending completion. Substituting
the entire genuine alternate frame into the original journal fails.
This does not cover forwarded throw or generic delegation/namespace use;
the specified profile deliberately refuses throw through its delegate.
Conformance only, no proof or deployment.

### Bounded delegated throw through actual mixed wire
e504b19 (46 wire), 485671cf (6 native/step), 63a76bd (4 typed).
Substituting the inner catch frame genuinely obtained by throwing 8 instead of
6 on the same source and input is refused: live cell is unchanged but that
catch belongs to a different journal. Separately, presenting a real sibling
lane's checkpoint (same scalar) alongside a valid ticket is refused by wire
before cursor or cleanup publication changes. Native controls distinguish
inner handler, outer catch after inner cleanup, and escaping throw; exact
typed emit is used. Local fixture authority only; no general generator or
security/custody claim and no implementation proof.

### Async generator initial pending queue and quoted name identity
f17063d6 (1 augmented), 08a4772 (47 wire), aaee9bc1 (1 native/linked).
Native holds both next promises pending before releasing dependency; result
order agrees with owned queued next. Independently exchanging in the genuine
queue from a different scalar next using the same ID/order fails journal
replay, as does re-delivering the exact same fixture reply value.
Quoted escape spelling that decodes to the same binding accepts the same
registration, unlike effect-equivalent but structurally retargeted valid plan
which only the unpinned reader accepts. General asynchronous scheduling and
request kinds, origin authentication, and code proof are outside this gate.

### Owned async generator queued next over local transport

c813be7 (48 wire), f17063d6 (1 pristine native/step), 4d29e3d (5 typed).
Both receipts carry the same step and label; independent reverse direction
tries genuine left receipt on right, followed by right scheduler tick before
its reply. Both refuse and deep comparison of both active sessions and
publication journal remains unchanged. After genuine left delivery, only
left complete values publish and right native comparator remains pending;
both resume inputs and cleanup agree when own deliveries arrive. Local
fixture only, not generic scheduling, custody or a proof of code.

### Decoded Unicode export names and queued async generator return
62182c7 (49 mixed wire), 4b038cc5 (2 augmented), 45a4e49 (6 typed),
2321a22 (3 augmented). Native independently accepts and reads namespaced
integer name '10' in a minimal authored data module, but scoped compiler
refuses the same source as unsupported; that is distinct from malformed
surrogate SyntaxError. Admitted escaped aliases decode by exact UTF-16
identity, no normalizing distinct spellings. In queued return, substituting
a genuine next queue with same ID and payload is rejected, and introducing
cleanup observation immediately after the active next result but before
return's owned tick also rejects. Typed/native show ordered rejection and
queued return, not general async-generator parity or authority/proof.

### One graph namespace and callable, async catch settlement owner
43250d4 (50 wire), 3e79c79f (1 native/linked), a3d8aee (7 typed), 41000d5
(4 native/step augmented). Single cyclic graph observes quoted namespace paths,
namespace distinction, and owner's live callable rebind, not just sibling
profile coexistence. Registered wire preserves artifact identity. Additional
native/stepped async control supplies exactly the same rejection scalar through
both sources; active-next case publishes the catch result under ID 0 and queued
throw publishes under ID 1. Changing only the result ID to its other real
request's ID cannot be replayed. Not arbitrary composed semantics, async
custody, or machine proof.

### Owned async namespace output and for-await gates
c585185c (1 native/core+local reader with extra), 1a1fd16 (8 typed),
19f646e (1 native), da0e3e6 (51 async-catch coexistence wire).
Independent prefix mutation records eventual producer value 8 while still
paused, with dependency, owner, scheduler and identity unchanged. Replay
rejects both fulfillment and rejection plans before exposing result; genuine
native/pause states unchanged, successful output only after the producer and
none on rejection. For-await case serializes next/close, with awaited close
on break not exhaustion; separate generator catch wire remains scoped.
No general iterator interoperability, package deploy or proof.

### Namespace fanout order and asynchronous IteratorClose
a6bd5625 (2 with independent mutation), b919015 (9 typed), a7964c2
(2 native/step). Change only the relative sequence of the two genuine
consumer-init records, keeping record set, final cells and owner identical:
replay rejects index 1 for both admitted source orderings. Both genuine
orders match native and rejection initializes/publishes neither consumer.
For-await native controls distinguish close throw overriding break, prior body
throw winning over close throw, and rejected next not closing. Both eligible
paths remain waiting before close reply. Pure for-await journal function
does not accept a caller-computed pending completion snapshot. Conformance
only; no broad module/iterator equivalence or custody claim.

### Mixed wire for-await scopes and current matrix note
2d1ecd9 (53 with independent control): the genuine close grants for break
and body-failure lanes have identical ID/kind and differ solely by owner.
Attempting break's grant on body-failure lane refuses, leaving every session's
reconstructed state, journal lengths, and completion publication unchanged.
Native outcomes still separate close rejection, prior body rejection, rejected
next (no close), successful early break and legacy exhausting reader.

The opening matrix describes the 571b9d1 baseline, not the current aggregate
of isolated experiment branches. These subsequent profiles do not establish
arbitrary ECMAScript coercion/proxies, unrestricted closure and class semantics,
general module/host loading and scheduler equivalence, unrestricted iterator
and async-generator protocols, or TypeScript source-language parity. No
Test262 parity, source provenance, production proof, or authorization/custody
claim follows from local wire or profile conformance.

### Common bounded namespace descriptor and base class allocation
09b6359 (54 mixed wire), c0c7e0a3 (3 with extra), 2711f37f (1 class).
Independent control claims the real synchronous rated producer and its valid
number cell in place of the awaited price producer. Claimed descriptor fails
re-derivation and separately the exact port read refuses same-typed wrong
cell. Common capability covers two admitted DAG variants with optional
single-owner pause, not arbitrary async namespace topology. Native class
fixture matches equal scalar values and distinct referents, with two
allocated IDs, no heap at argument await, and no caller snapshot accepted
by this API. Not inheritance/private/static/generic class parity; no proof.

### Derived super phases / typed base and derived / base-only wire
5c907cf (10 typed), 376f6ed (11 typed), 2c939c0 (2 augmented native/step),
deac93b (55 mixed wire, base class only). Independent authored derived
variation changes super(delta+2) to super(delta+9). Native trace is empty
until the manually released constructor-argument gate; receiver remains
absent in lowered begin frame. After release at 4, both compute [16,28] and
phase order base-field/base-body/derived-field/derived-body. Early this is
refused by source admission, not demonstrated as runtime uninitialized-this
TDZ for this prototype. Base wire rejects wrong owner/no caller heap and
matches argument rejection without allocation. Not generic class proof.

### Parallel namespace awaits, private brands, and earlier derived wire
d33c1ab6 (4 augmented), 05a64b9 (12 typed), 1e99527 (3 native/step),
be26625 (55 derived wire). Independent held prefix after priced rejects
changes sole pending owner from rated to the genuine but already failed
priced, leaving occurrence and all scalar and status data unchanged.
Reconstruction refuses. Authentic sibling progresses and entry exports no
value on reject, matching native comparison. Class fixtures distinguish
separate brands for equal private spelling/value, catch wrong-brand TypeError,
and refuse malformed brand fields in plan; this is not general runtime
branding, prototype reflection, or proof. Earlier derived wire is separate
from the private class proof-of-concept.

### Parallel namespace owned wire and receiver-registered private brands
Detached 28d428b and 35d3cc1 both pass 56 augmented local wire tests.
A third valid private-class artifact (7,9 with the same bounded mismatch
check) computes locally but cannot invoke the private-alt registration for
9,7; runner/publication remains untouched. A genuine forward invocation's
ticket is refused on reverse while both have identical cursor and both
owners held; every server cursor/snapshot and publication is unchanged.
Genuine scheduler orders still match native; rejecting entry leaves no
output and sibling completes. Admission is not authentication nor proof
of source origin. ShortCircuitEffects.lean is still a model-only,
kernel-unchecked candidate; these additions are conformance, not proof.

### Dependent shared namespace and inherited private lexical slots
12f9e245 (5 native/linked), 35a91e6 (5 augmented native/step), fcbb2a7
(14 typed), 77328d6 (56 prior super receiver wire). Independent equal-value
native variant sets the base initializer to 5 so both slots end at 11.
Prototype returns [11,11] with distinct brands 0/1 on the same receiver
and native values agree. That check does not infer separate slots from value
inequality alone. Namespace verifies second producer gated by transitive first
prerequisite; prior super wire does not establish inherited-private wire
support. No generic inheritance, branding, scheduler equivalence or proof.

### Inherited private class and dependent namespace mixed wires
9528b41 and 6462760 both 56 local wire; 4fd9f86 6 native/class. Alternate
admissible typed private artifact produces [11,11] with distinct class
brands internally but cannot run at equal-valued [7,7] registration;
registration rejects before runner, and real wire result contains only
reads and scalar trace (no receiver or brand objects). Shared namespace
wire mixes native dependent and parallel outcomes, holds second dependent
until eligible, and never publishes rejected exports. Separate static class
fixture observes ordered initialization and abrupt suppression of allocation;
not claimed on these wire revisions. No proof/general host authority.

### Static class wire, canonical JSON plus async, bounded numeric
8547791 (56 mixed wire), 52176e2c (6 native/linked including local JSON
fixture wire), a6c4f48 (2 numeric augmented), 0a8741f (16 typed).
Static class abrupt initialization suppresses receiver publication as
tested. Canonical JSON host composition is source-scoped, and wrong host
alias/policy rejects before publishing; genuine namespace trace matches
native in resolve/reject. Held-out numeric 0/-2 vs 0/2, not just literals,
retains opposite signed zeros after tagged record JSON round trip and
decodes with Object.is matching native. This is numeric core/typed, not
Cap'n Web numeric proof or broad JS coercion, origin, or authority claim.

### Actual registered numeric wire
e077458 (57 with extra independent wire control). Register native-checked
positive zero via 0/2 separately from -0. Both cross actual local Cap'n Web
batch using the ordinary finite-number value versus explicit '-0' sentinel.
Decoded Object.is distinguishes both signs, and swapping either otherwise
valid artifact into the other's registration refuses before runner/publication.
Malformed numeric decimal '-00' refuses as plan input, not a numeric outcome.
Native cases also check exact decimal BigInt strings, NaN, signed infinities,
and language throws TypeError versus RangeError. No generic special-number
wire guarantees beyond the tagged profile, nor source proof or authorization.

### Source sites compared by recompilation, transitive JSON wire, primitive v2
b05b8b7d (1 augmented), 991fee5 (58 wire), 4dd0ef6 (4 numeric), be34f87
(17 typed). Independent evidence swaps the genuine UTF-16 span offsets
between distinct producers whose source slices have identical await text.
Checking rejects despite same token string and unchanged owners/artifact.
Reordered input map still compiles to same witness. This validates consistency
against supplied text by using the existing compiler, not independent
translation proof or authenticated source provenance; mapping cannot grant
host authority. Numeric v2 comparison preserves the tested exact mixed
primitive/BigInt semantics and older reader remains separate; no v2 wire
claim in this gate.

### Primitive cross-type comparison wire and bounded Symbol identity
4f0e682 (58 wire, augmented), f4a91fa (1 native/step augmented), 1b4931e
(18 typed). Native hex string '0x20000000000001' compares equal both to exact
BigInt 9007199254740993n and to rounded Number 9007199254740992 by their
different coercions. Typed lowering and registered local wire preserve these
completions alongside seven prior discriminators and legacy arithmetic.
Independent Symbol variant uses equal empty descriptions/keys: locals stay
distinct; same registry key aliases within each execution; empty registered key
is not the undefined marker from keyFor(local). No raw symbols or process-wide
registry observation in portable profile; no Symbol wire claim in these pins.
Coverage still scoped, no Test262 run or kernel-checked implementation proof.

### Symbol wire metadata and source evidence/authority separation
ebafb4e (60 wire augmented), dd604a7 (59 wire augmented), 585bbb69
(2 local callable+mapping). Symbol alternate literal description validly
compiles and produces identical projected output but cannot pass the
other artifact registration; pristine result only has comparisons and
projected keys, no raw identity or registry handles. Source shifted by a
comment verifies against its own text and has exactly the original envelope,
but caller-supplied genuinely valid evidence still refuses on receiver wire
before publication. No provenance or compiler-correctness proof. Callable
fixture only invokes a verified literal nullary cell after owned await and
publishes a scalar, not a function object or arbitrary JS. No new proof claim.

### Lexical capture exact owner and scalar-only call publication
ec78a827 (1 native/linked with added control), 6769a40 (61 local registered
wire). Identical nullary bodies capture separate module-owned immutable cells;
native reference returns [7,11,7] observation order and numeric answer 11.
With both captured values made 7, swapping both genuine typed cells between
owners still rejects. Attempting to read a raw closed cell through the typed
answer port rejects provenance even though both cells contain 7. Wire exposes
trace, answer and diagnostic initial uninitialized cell IDs, not raw capture
values or functions as handles. Source mapping cannot authorize execution.
This is a held-out conformance/admission test, not proof of arbitrary closure
conversion or typed publication.

### Canonical lexical factory identities and equal-capture alternate
f19fae0 (62 mixed wire with extra), 0d1df6b (3 native/linked). Independent
coherent source edit calls the genuine third activation instead of re-exported
alias to the first; both capture 7 and exact local result/trace agrees, but
registered original refuses the alternate artifact before publication.
Native genuine fixture distinguishes true alias, false equality for separate
same-argument activations, and TDZ with no early trace; wire agrees and
has no typed output on TDZ. Not general closures, source provenance,
arbitrary language proof, or host custody.

### Mutable closure factory equal-value ownership and initial RegExp
f9480f3 (63 augmented wire), c8c5b40 (4 native/linked), bf2c094 (1 native/step).
Held-out source really executes second then first instead of first then second;
both own cells start 7 and gain the same delta; public trace [10,10,13] and
answer 13 stay identical. Submitting its genuine observation prefix under the
original plan fails replay; original registration refuses the alternate
otherwise admitted artifact. Native exact fixtures also distinguish scoped
RegExp aliases and fresh literal state; no RegExp wire claim on these pins.
Lean still not on PATH, no download attempted. Conformance only.

### Mutable capture across suspension, accessor RHS, and RegExp wire
890bdd55 (5 augmented), 61aa6f0 (1 augmented), 9dc3513 (20 typed),
79b951d (64 mixed wire). Swapping the genuine closure labels while preserving
activation shape/scalars at suspend fails reconstructive replay for both outcomes.
The accessor test puts actual successful future heap/value and setter-log
into its earlier pause frame; both fulfill and reject completions refuse
that pre-applied setter, leaving authentic state unchanged. Native comparator
retains getter before RHS, setter only on fulfillment, no RHS after getter throw.
Earlier local RegExp wire confirms bounded alias/lastIndex handling; no claim for
arbitrary regex or accessor/closure parity, source proof, or host authority.

### Async closure caller gate and logical own accessor
78fa4791 (6 augmented), b90ce87 (21 typed), c814cc7 (2 native/core),
1366d4d (66 earlier accessor wire). Inject the genuinely later typed export
cell into the authentic body-complete checkpoint before the distinct caller
job, keeping remaining state unchanged: reconstructive replay rejects
index 1. Guard rejects a shadowed fixture name in source and plan; it is
not general lexical resolution. Logical native/typed paths retain false/0
on nullish skip and handle null, no setter or RHS when skipped, one getter.
Earlier wire tests compound accessor order, not new logical operator wire
parity here. Test evidence only, local.

### Async closure body, owned parallel phases, logical accessor grants
62a9d21 (67 wire), 9c2433f (67 augmented wire), 0a4721eb (7 augmented).
Wire body completion updates capture but result read still refuses while
caller job remains, with no successful publication for rejecting run.
For both false and zero skipped nullable assignments, independent test
presents actual null-lane grant; both refuse and all owned frames, receipts
and write log stay unchanged. Typed results preserve false versus 0. In
parallel closure, swapping the genuine settled and held phases between
real activations preserves scalar/owner/state counts but replay rejects on
all delivery order/rejection fixtures. No generic scheduling or proof.

### Same-turn async queue and computed property coercion
8fba1d83 (8 augmented), b2a48cb (3), c737974 (22). Serial host deliveries
and same-turn batch reach identical status/output, not equivalent queues.
Reverse exactly the two genuine queued records after the second delivery
and replay rejects for both fulfilled and rejecting modes. Native observations
cover delivery checkpoints and first microtask ordering.

Pin ECMA-262 17.0 (2026): [computed expression key](https://262.ecma-international.org/17.0/index.html#sec-evaluate-property-access-with-expression-key)
creates the reference with the original name, [GetValue](https://262.ecma-international.org/17.0/index.html#sec-getvalue)
normalizes that reference's name before the getter, and
[compound evaluation](https://262.ecma-international.org/17.0/index.html#sec-assignment-operators-runtime-semantics-evaluation)
uses that reference for GetValue before RHS and [PutValue](https://262.ecma-international.org/17.0/index.html#sec-putvalue)
after RHS. Thus for this ordinary-object case the pinned normative sequence
means one observable coercion. On the authored fixed diagnostic, Node v26.9.0
observed string/get/RHS/string/set after success, Bun 1.3.4
string/get/RHS/set; both observed one coercion and no write on RHS rejection.
This observed engine divergence is not ambiguity in those algorithms.
Keep computed compound **writes** excluded; modeled computed read has an
independently tested string hint/get/RHS trace. No implementation change or proof.

### Same-turn registered wire and standards-directed computed compound write
194a0bc (68 augmented wire), f4db586 (4 augmented native/step). In reverse
serial and reverse same-turn lanes at equal cursor/occurrence, genuine serial
receipt refuses on the same-turn lane and all machine snapshots, receipts and
publication remain unchanged. Earlier historical exclusion above applies to
c737974; f4db586 adds a bounded write by explicitly retaining the converted
Reference Record key, following pinned 17.0 algorithms. A same-key reference
to added lookalike receiver 1 with the identical field value rejects on
fulfill/reject, leaving authentic receiver unchanged. Bun agrees on a
single coercion; the separate pure diagnostic still shows Node repeating it
on fulfillment. No broad engine equivalence or arbitrary object coercion
proof, no new computed-write wire claim here.

### Standards-directed computed write carried through local wire
111236b (69 with extra control). The genuine read and write receipts
match exactly after stripping only owner; cross-present each to the other
owner and both reject without changing captured states, receipts or write
log. Authentic one-coercion success matches Bun; Node v26.9.0 is explicitly
a divergence diagnostic (excess coercion on success), not the normative
oracle. Pinned ECMA-262 rule sequence remains documented above. Wire passes
a scalar result and trace only; no caller key/receiver/RHS.

### Read-only Lean candidate review
No Lean or equivalent standalone theorem checker located on PATH or in the
previous local toolchain paths; no install/download. Read-through of
ShortCircuitEffects.lean finds the intended proof structure is source
structural induction plus associativity over the inductive Effects tree.
The function-valued suspension branch needs the pointwise induction
hypothesis and function extensionality; kernel elaboration/termination
and tactic rewrites still need actual checking. Both models share the
abstract select predicate, so the theorem would prove sequencing for that
predicate, not independently verify JavaScript coercion rules. The modeled
suspend takes a completion directly, so transport ticket matching/custody
is outside the theorem. Finite native 60 and symbolic 27/three mutants
rechecked; candidate still unchecked and model-only.

### Shared captured-cell addition: mathematical bridge, not a runtime theorem

7f2d5c83 (9 native/linked with extra control). Swap the two real pending
scalar arguments 2 and 5, preserving the exact set of arguments and both
closure owners. Replay rejects under both fulfillment and rejection;
genuine histories match native. Existing pure JavaScript helper has no
scheduler or RPC semantics.

After descriptor and input validation reduces the operand to integer d in
[0,9999], with captured integer c in [-M,M], M=2^53-1, mathematical theorem:
a fulfilled step with c+d in [-M,M] returns c+d and write (c,c+d); with
sum outside, it rejects as invalid rather than proposing a write. A valid
rejected completion produces no write regardless of what its hypothetical
sum would be. IEEE-754 integers and their in-range integer sum are exact;
mathematical Int abstracts signed zero. Both signed-zero directions are
separately checked with Object.is. The model treats two already distinct
cells as pair updates; final pair commutes, not observation logs or
delivery order. The immutable-argument and target-owner checks live
outside the arithmetic lemma. The finite BigInt oracle independently
checks 180 branches plus two invalid inputs and two signed-zero checks,
including overflows. ClosureAddition.lean encodes a candidate; no local
kernel check, install, source-to-runtime refinement, or proof over Number
observations.

### Owned scalar fixture reply and descriptor restrictions
b6c54c06 (10 augmented), 8f60566 (70 previous argument wire), 39f655d
(5 native/core), 2796c53 (24 typed). Both body jobs have genuinely valid
numeric replies 9 and 4 after staging; swap just these values without
moving owners, order, or arguments and replay rejects. Invalid reply
forms refuse admission before executing; legitimate rejected reply
has no payload and proposes no write. Independent BigInt oracle checks
189 valid/reject/overflow branches plus four malformed values.
Existing ClosureAddition.lean remains unchecked and covers the previous
resolved operand up to 9999. Reply variant may sum two operands up to
19998; the sum is exactly represented before adding to captured c, but
the safe-integer admission must be checked on the final sum. No proof
extension, no new-reply wire claim here. Descriptor fixture checks strict
write/delete attributes and inspection without invoking the getter, not
general reflection or accessor parity.

### Scalar await actual wire and strict own integrity operations
798c34a (72 augmented local wire), ad56b94 (6 augmented native/core),
bf24c68 (25 typed). Same-cursor valid success receipt fails on scheduled
reject lane before either snapshot/receipt or publication changes; genuine
trace and replies agree with native and rejection has no result port.
Independent native equal-value write (existing value 8, attempt 8) succeeds
on sealed writable property but throws on frozen property despite identical
final value. Prototype retains distinct completion/flags; no inference about
deep freeze or general reflection. Scope and proof boundary unchanged.

### Shared arithmetic tree and own-state composition
5ad5df27 (11 augmented), 8b50af4 (7), bdb7ebe (26), 2cc626c (73 earlier wire).
Genuine source re-association a+(b+3)→(a+b)+3 remains admitted and yields the
same bounded fixture result, but distinct tree/envelope refuses correspondence
to the original text. For both trees, captured MAX_SAFE_INTEGER-9 with bound
operands 2,4 reaches MAX_SAFE_INTEGER exactly; starting one higher refuses
update, and a validated rejection proposes no write. An admitted binary
tree of 15 nodes has at most 8 leaves, each 0–9999; every subtree sum stays
within 79992. This is arithmetic scoped to immutable bounded leaves and does
not imply general Number associativity, signed-zero correspondence, or
authorization. Earlier Lean model is still unchecked and only covers simpler
bounded helper; not a proof of this tree reduction. Native emitted JS tests
compose nonenumerable descriptor with seal/freeze. Older wire only tests
separate integrity/descriptor lanes.

### Shared conditional IR and composed own-state wire
20ce96f7 (12 augmented), 1fac33d (75 composed descriptor/integrity wire),
357c51d (74 grouped IR wire). Genuine source change only dormant +10→+12
preserves current observable output, but source-site verification against
original source rejects as different envelope. Switching the genuine left
reply to 0 makes the two dormant alternatives selected and the traces
differ. Nonselected invalid operations still reject before execution;
selected-only read trace matches the audited native case. Grouped IR wire
pin predates this conditional-only gate. Remaining large gaps include
unified general host/module/effect semantics across independently bounded
profiles, full versioned Test262 coverage, and neither Lean candidate is
kernel-checked or linked by refinement to runtime code. No generic closure
or object readiness claim from these checks.

### Scoped local statements, conditional wire, and live frozen accessor
a4b0da64 (13 augmented), 22a1521 (76 conditional wire), a97649f (8 native/core),
30ecd95 (27 typed). Valid changed reassignment in dormant right-side branch
has no effect with original fulfill/reject deliveries but source mapping
refuses the alternative envelope under the original text. Right reply 4
selects that statement and genuine traces diverge. The frozen fixture matches
native setter mutation of captured state using receiver data, while assignment
to frozen ordinary data throws and descriptor still references a setter.
Earlier conditional wire does not imply scoped-local or frozen setter wire
support. Bounded conformance only, no proof or publication.

### Pre-await owned local and frozen computed setter
3b6d171 (79 wire), c7bab296 (14 augmented), 4208f1f (9 augmented), d7a6835
(28 typed). Copy actual later local value 7 into earlier held left
activation where it was initialized to 3, keeping the rest intact:
reconstructive replay rejects for fulfillment and rejection. Separately move
genuine successful frozen-setter captured value and setter trace into still
awaiting frame; both fulfill/reject confirmations refuse before mutation.
Authentic Bun comparison matches pinned single-coercion sequence, not the
known separate Node behavior. No frozen-computed wire or generic proof
from these pins; local only.

- Frozen computed setter Cap’n Web fixture: exact artifact/reader registration, success-only captured write on matching RHS, and precompletion scalar summaries without receiver handle. Rejection, thrown coercion, or foreign receipt do not write. Bounded owned fixture, not a deployment or general authority proof.
- Nonconfigurable own data redefinition: bounded native/core and typed controls show SameValue treats NaN as equal and distinguishes signed zero; Reflect returns false where Object throws TypeError. Independent authored alternate source in challenge-same-value-sign.patch starts with -0 in both cases; changing the replacement literal from -0 to +0 flips admission despite numerical equality, preserves existing -0, and round-trips the plan through JSON. No redefinition wire coverage in the frozen-setter pin, no generic descriptor implementation theorem.

- Sequential two-await closure: first reply updates retained local from 3 to 7, not captured cell 7; only successful second stage updates capture to 16 and subsequent caller continuation can publish. Exact stepper prefix independently refused genuine later capture transplanted into the earlier stage. Local wire refuses first receipt once the second is current, a foreign second receipt, and injected settlement; refuses intermediate result publication. Either rejected stage leaves capture 7 and publishes no output. Receiver-owned scripted fixture, not generic await, persistence, or proof.
- Bounded ordinary own-key profile: names include nonenumerable strings; keys filter them and exclude symbols; Reflect includes ordered symbols, with local identity projected to labels. Held-out sources vary "0" (canonical index, sorts before 2) and "-0" (nonindex, stays in insertion order with ordinary strings), checked against native with a JSON-round-tripped plan. Local core only; no own-key wire or general exotic object claim.

- Bounded sequential closure list: legacy two-stage carrier normalizes to one intermediate instruction, three-stage adds two source-derived entries and explicit new capability. Node native oracle sees no third await on second rejection; no capture publication. Independent prefix mutation transplants the genuine third same-owner delivery job into the second slot, leaving snapshot and source untouched; reconstruction refuses it. Source mapping compares the defining callable and duplicate binders reject. Exact new wire run preserves old two-stage case, not transport coverage for new three-stage route. No general awaits, authorization, or persistence proof.
- Own keys now also crosses registered local Cap’n Web fixture: typed cases agree with native ordering, only strings/bool published, equal-description local symbols remain distinguishable through labels; wrong reader and alternate same-format canonical index artifact refuse before fixture counter changes. Not a wire Symbol or general Reflect implementation.

- Guarded second await: held-out equality (first reply equals retained local at 3) skips, matching native strict-less-than behavior and keeps a valid same-owner ordinal-2 fixture ineligible. Equality result is not confused with taken branch just below 3. Guarded/taken/rejected coverage here is linked core/native only.
- Ordered three-stage local Cap’n Web fixture now verified: genuine second receipt stale after stage three becomes active, foreign stage-three receipt refused, result denied before terminal and only good lane publishes; stage-two reject matches native skipping stage three. Same wire suite includes separately registered signed-zero/NaN descriptor profile. No persistence or general scheduler proof.
- Inherited setter/writable data/locked descriptor: native, portable and typed controls distinguish setter receiver (child captures own property and reads its shadowed data) from descriptor owner (prototype unchanged), plus strict blocked write. Bounded inherited profile, not wire-tested here and not a proof of general prototypes.

- Guarded join fixture: common source site 3 is occurrence 2 on skip and 3 on take; branch site 2 is occurrence 2 only on take. Independent native-backed alternate gave genuine occurrence-2 replies identical owner, ordinal, fulfillment and value, differing only by site; substitution refused in both paths. Previous guarded wire fixture passes, not a transport check of the newer join. No arbitrary control-flow or proof claim.
- Reflect.get bounded two-hop fixture distinguishes lookup origin from receiver: swapping original child-chain and explicit receiver data values makes ordinary getter 9, explicit getter 5, explicit data lookup 9. Native and JSON-roundtripped plan agree. Typed test also passes. No wire coverage at these pins or broader property/proxy claim.

- Bounded source loop: one source site has fresh ordinals, two/three source literal bounds only; four rejected. Node native fixture confirms success and second-reply rejection skipping the third. Replay rejects genuine later fuel copied into earlier occurrence without changing ordinal, and same-site genuine third/second schedule swap is ineligible. Bounded linked runtime only; no assertion of general loops or a termination proof.
- Reflect.set bounded profile: native/core and typed controls retain lookup-vs-receiver distinction and false without strict assignment throw. Not verified here on wire or for general proxy/exotic behavior.
- Joined guarded path now tested locally through registered Cap’n Web fixture: common source site requires correct dynamic occurrence, receipt from alternate path refused, no early publication; suite also includes inherited setter wire (not Reflect.set). No backward-loop wire coverage at this pin.

- Bounded awaited break/continue: held-out second reply equal to argument makes the strict guard false and performs arithmetic before a genuine third occurrence; native and linked traces agree. Same third reply independently sourced from the continue lane refuses after the break lane terminates at occurrence two. These controls are bounded linked/native, not a theorem or a claim about arbitrary loops.
- Registered local wire at 56b83c3 verifies bounded backedge revisits same site with fresh permit and no premature publication; it also tests two-hop Reflect.get. 8c2f123 adds explicit Reflect.set receiver, false refusal distinct from language throw. Exact artifact routing is fixture admission, not a claim of granted authority. New break/continue path not in verified wire pins.

- Awaited cleanup bounded profile: when both body and cleanup reject, preserving overall FixtureRejection is insufficient. Independent terminal replay changed only the finish-finally cause from actual cleanup site 2 to body site 1 and reconstruction rejected it. Native checks reason/order and no successful publication under rejection. No general completion or durability proof.
- Prototype ID: a nonextensible child accepts a no-op replacement with current prototype, not a distinct prototype with identical property values. Native alternate plus JSON-roundtripped bounded artifact and typed existing tests. No arbitrary prototype graph or host object proof.
- Registered local loop-control wire compares break/continue/reject native traces and checks same-site continuation permit; no owned-finally or prototype-change wire coverage in that pin.

- Pending source return: independent replay inserted actual future cleanup return value 5 into pending try-return slot holding 7, leaving phase and type otherwise unchanged. Replay reconstructs and refuses; native comparator covers preserved return, override and rejection. This is profile conformance, not general completion proof or checkpoint custody.
- Portable Map: independent native and JSON round-trip agree +0 and -0 address the same entry, iteration canonicalizes a -0 key to +0, and same-key update retains -0 as value while string "0" remains separate. Native/core and typed tests cover only bounded primitive keys and fixed projections, not general iterables/objects.
- Coexistence wire passed actual receiver-owned pending return/cleanup override and existing cleanup cause/prototype identity fixtures; Map not yet verified over wire at this pin.

- Owned authored numeric throw: native trace, outcome and source origin distinguish source throw from equal scalar return and fixture rejection. An independently copied genuine pending return of 7 in place of pending source throw of 7 is rejected by replay; the phase, fixture schedule and scalar value otherwise remain unchanged. No universal theorem or general host/throw semantics.
- Bounded Map identity: independently retargeting the source alias to the other real equal-shaped object flips which insertion is updated without changing key order or count, matching native after artifact JSON round-trip. Diagnostic key IDs are not host object handles; typed suite verifies bounded emit. No object-key wire inference from scalar predecessor.
- Registered scalar Map wire passed SameValueZero tags and ordered projection, not live iterator/objects or latest source-throw profile. Local fixture only.

- Live Map fixture snapshots first key and cursor. Later cursor 3 (after tombstone and next live key) cannot replace pre-reply cursor 1; clean native and portable runs yield a,c,b,9 and done. String reply "c" (which would update existing key rather than append in native Map) correctly refuses under the explicit integer-only reply profile, not evidence for generic update-through-iterator semantics. No live iterator wire checked on these core/typed pins.
- Registered Cap’n Web wire verified bounded awaited source catch scope: only caught language completion opens catch await, unrelated or stale grant refuses; previous source-throw origin and object Map identity controls retained. Object Map returns labels, not runner handles or raw keys. Wire fixtures, no general runtime or proof claim.

- Catch/finally join: stable cleanup site reached normally at occurrence 2 or via catch at occurrence 3. Independent actual normal-path cleanup reply identical in owner, site, fulfillment and scalar is refused in caught path despite being structurally sound; exact ordinal must match. Native order, nonpublication and cleanup override/rejection conformance only.
- Byte view: a held-out source changes an out-of-range subscript write to an in-range overlapping index; native views and JSON-roundtripped plan both show shared bytes [0,13,255,0], with out-of-range read still absent. Bounded ArrayBuffer/Uint8Array only; no typed-array family proof or wire check at this pin.
- Actual owned Map iterator wire passed with stale/foreign permit refusal and live queue native comparison. No composed catch/finally or byte-view wire inference from this pin.

- Nested awaited handlers: held-out native fixture rejects body with numeric 7, matching numeric source throw 7 but retaining distinct origin at outer catch. Inserting exact genuine caught source-throw into fixture-reject prefix refused; future unwound handler stack substituted before cleanup also refused. This is reconstructed profile evidence, not authorization or universal handler proof.
- Bounded DataView writes: held-out unsigned write of -2 wraps to bytes [254,255] through shared view; little-endian reads 65534, big-endian 65279, out-of-bounds writes do not mutate the buffer. Native/Core JSON round-trip and typed coverage, not general typed arrays or signed getter support.
- Nested handlers and composed catch/finally now pass actual local wire; separate overlapping byte-view wire also passed, not latest DataView wire. Preterminal audit inspection is not a result or continuation authority.

- Nested bounded stack unwinds actual inner then outer handler and checks replacement cause against native. Independent prefix substitutes actual earlier ['outer-finally'] into later cleanup-pending empty stack, keeping site and phase intact; reconstruction refuses. No arbitrary nesting proof or generic ownership claim.
- Resizable byte view: independently compared same final length with actual shrink vs no-op resize. Native and portable preserve marker 99 when never truncated but return zero after shrink and regrow; fixed/tracking contrast covered. TS 5.9.3 bundled ES2024 ArrayBuffer declaration opt-in recorded in checker sidecar, not runtime artifact; ES2022 ESM emit remains unchanged. A typed transfer does not unlock backend transfer. Bounded fixture, not general buffer/TypedArray parity.
- Actual DataView wire passed aliased endian reads and catchable bounds projection without buffer transfer. No newer two-finally stack or resize transport claim at this earlier wire pin.

- Bounded loop finally: break/continue remain distinct pending completions through the same owned cleanup site and ordinal. Independently substituted the genuine pending continue from adjacent authored source at the same iteration/site/occurrence into break checkpoint; reconstruction rejected. Native runs verify break exits only after cleanup, continue activates next iteration, and body/cleanup rejection behavior. Not evidence of general loops or arbitrary finally composition.
- Local registered wire: verified double-finally stack and separately fixed/tracking resize, with checker sidecar unable to grant runtime authority. No new loop-finally transport claim at either pinned revision.

- Shared graph normalization: independently fed all three direct step inputs, obtaining set/continue/set with retained local 7/7/12, terminal target null at budget, native final 19. Full replay rejects a genuine same-site third delivery copied into second slot. The pure step helper's bounds do not authenticate replay or host replies; profile consistency is not an arbitrary graph or compiler-proof claim.
- Native and typed bounded spread: copies enumerable own data, reads source getter once, replaces target setter without invoking it. No generic object-copy theorem.
- Actual loop-finally wire independently passed pending control and fresh iteration permit; no assertion that the newer normalized graph or object spread is exercised at this pin.

- Unified finite handler graph: independently transplanted exact prior inner-cleanup stack into later outer cleanup state; replay rejected despite valid stack values. Native and bounded linked suite passes two overriding awaited finally returns. See ContinuationMachineProofPlan.md for exact unchecked simulation/publication obligations and explicit model-to-implementation trust gap.
- Sparse array spread bounded core test verifies hole densification and shallow owned aliases. No extra wire claim for sparse spread.
- Actual normalized predecessor transport passes without new wire fields; newer handler integration remains linked-only at this earlier wire pin.

- Legacy catch routed through finite graph: detached native/linked test observes exact trace and result (10), rejects off-budget continuation. Contract checks of old artifact on new/old reader are compatibility evidence; review notes in ContinuationMachineProofPlan.md distinguish independent source oracle and same-reducer consistency, with no machine proof claimed.
- Actual unified handler fixture verifies prior exact envelope, reader/permit admission, inspection not accepted as continuation, and native direction of result/cause and publication. New sparse spread fixture round-trips holes to present undefined and shallow identity as boolean only. No broad ESM or verification result follows.

- Executable independent AST interpreter (closure-source-reference.mjs) reads manual ASTs corresponding to two vetted actual fixture sources, not compiler output. Lexical numeric bindings, safe integral addition, fixed numbered awaits, normal/return/source throw/fixture rejection and ordered try/catch/finally are explicit rules. No target imports in the model; separate compare harness drives exact current parser+linked reducer and vetted native subprocesses. Five triples check ordered requests/checkpoints/observations, return/reject scalar and completion origin where exposed. Three independently injected mutants are discriminated (bypass abrupt cleanup, bypass fixture rejection catch, retain earlier return rather than override). The [4,3] sibling observation prefix and caller publication projection are model assumptions specific to these fixtures; not an interpreter of modules, general JS parser, arbitrary syntax, host authority, or checked theorem.

- Independent source model now has mutable lexical cells (nested blocks share outer slot, shadowing remains local), explicit strict comparison/selected ternary, bounded repeat, and abrupt break/continue handled only after finally. Every recorded await has static site, checked monotone occurrence, and dynamic iteration. Four real parser/runner/native triples cover loop-finally break and continue and normalized guarded update with held-out opposite guard (one literal vetted source substitution, manually corresponding source-rule AST). Stable fixture observations [4,3] at each await are construction markers for initial producer and sibling; final producer/downstream markers coincide with successful return. Target-only non-delivery/non-observe jobs (16 in fixtures) are projected away, counted but not certified silent/no-op in general; full machine states/authority and administrative liveness not established. Some normalized runtime iterations are projected from the one-await-per-iteration fixture ordinal, while loop-finally iteration is verified from actual preceding owned snapshot. No arbitrary parser, scheduler proof, or general parity.

- Direct async and mixed sync/async cases use independent authored AST rules: the synchronous factory captures and returns 3 in a separate model invocation; the async invocation starts capture 7 and argument 9, mutates capture to 16 only on fulfillment, and never writes on rejection. Target private capture snapshot agrees before caller publication; native observes persistent [4,3] prefix and final 16 markers only on success. Sharing wrong capture would give 12; stale occurrence and omitted await controls fail. The source oracle does not model job queues or infer scheduling from native; harness explicitly checks three target executor record kinds and compares only observable/native boundaries, not all internal operations or native rejection payload against a profile that does not preserve that payload. No Lean check.
- Exact direct/staged Cap’n Web wire passed prior map/artifact and event timing comparison. Mixed sync and async initiation independently checked at later linked pin, not asserted as transport evidence from this earlier wire revision.

- Independent bounded parser (closure-source-parser.mjs) uses separate scanner/recursive-descent and exact fixture wrapper; actual producer text, not manually paired AST, feeds the model across 13 triples. Supports narrow unsigned decimal/name/parenthesized/addition/comparison/ternary expressions, let and assignment, await pause with literal 0/1, return/limited source throw, if, try/catch/finally, and exact small counter-loop skeleton. Source wrapper extracts call argument/capture/initial marker. Rejects unknown tokens/wrapper or trailing text with length/token/recursive-depth limits; lexical/rule interpreter is not a validator of every early error. It is not full JS tokenization, comments, ASI, type handling or arbitrary modules; only known trusted fixture text is passed to native test scripts. Await label syntax is checked, settlement source is controlled by supplied script. The small catch/loop manual ASTs now serve as redundant oracle regression controls, not parser inputs. Independently and target recompiled admissible +1→+2 changes result 6→7 while exact old mapping rejects; malformed + ; rejected by both parsers; out-of-wrapper trailing observe independently rejected. No proof/kernel or untrusted code evaluation.

- Owned nested allocation: exact source parser adds only zero-argument lexical reader binding and invocation, uses a source-local binding by reference, and projects allocation only after await expression resolves. Three independent model/target allocation and final capture controls, including equal payload 4 at different owned origins (different captures 11 vs 15), and rejection produces no right allocation/capture write. Native-backed augmented target suite also refuses genuine equal-payload foreign delivery transplanted into witness. No proof of general escaping/recursive closures, scheduler equivalence, or latest nested-allocation wire at this pin.
- Actual choice wire confirms source-selected writes and alias sequence, no caller selector/receipt authority, unchanged legacy timing; not evidence about nested allocation wire.

- Retained reply-local callable: native and independent-parser projections show exactly one first-reply allocation retained across second await, no write if second rejects, and equal first/second payloads still distinguish static site/dynamic occurrence. The genuine earlier same-value delivery job transplanted to the later witness slot is refused. Linked bounded nonescaping closure model only; no direct inference about arbitrary callable lifetime or authorization.
- Symbol spread core/typed verify own enumerable local and registered Symbol identity without merging descriptions or publishing raw keys. Bounded fixtures only; not spread-on-wire at these revisions.
- Exact a220779 local wire covers predecessor direct nested allocation on owned fulfillment and no rejected allocation; retained-second-await and symbol-spread transport not yet independently checked.

- Bounded recursive closure: independent exact fixture source reader + direct recursion (no target reducer) compares both operand-order audit traces with explicit stack, baseline n=3/1 and held-out n=0/2; rejects decrement zero and n=4. Native checkpoint only observes baseline external scalar/marker traces. Separate unchecked frame-stack lemma plan in ContinuationMachineProofPlan.md, no machine/link/refinement proof.
- Actual wire for retained second await passes with no callable published and wrong-stage permit refused. Symbol spread wire separately verifies projected local/registry identity labels, not keys or handles. Neither wire pin tests new recursion.

- Ordinary bounded source call: independent changed source selects genuine g rather than f at same root input, latest becomes 7, prior observable trace unchanged, last target audit is g only and old exact mapping refuses. Native baseline only; no inference of internal audit from native or theorem of arbitrary call stacks.
- Bounded Array.values: both length 2 and 3 replies first yield a live hole (undefined/done=false); length 2 exhausts before regrowth and later returns undefined/done=true, length 3 stays live and observes appended 8. Existing native comparison plus independent precise projections, typed profile only, no arbitrary iterator claim.
- Bounded recursive actual wire passes native observables and modeled frame audit separately. Does not include newer ordinary-call/Array.values wire at this pin.

- Independent observed-call parser/evaluator is bounded fixture grammar only: numeric unary-argument arrows, statement body with observed argument, nested named calls, left-to-right addition, comma sequencing, and fixed side-module marker. No target parser/use of target call/reducer. Baseline and vetted source edit swap two addition operands: scalar stays 13, visible markers move from 40,50,5,14 to 50,5,40,14 on both module runner and native. Old exact mapping refuses edited artifact, independent evaluator rejects unapproved call. This is a genuine language-visible ordering test, not equivalence of internal frame audit or generic effect scheduling.
- Older ordinary-call Cap’n Web fixture verified scalar projections/native observable baseline and separately modeled internal frame order. Does not assert transport of newer source observations.

- Bounded shared-leaf DAG: independent actual-source evaluator extends depth to four frames; target audit call entries match independent evaluator, not assumed from native. Held-out operand swap in g preserves result 25 and same modeled call-entry sequence but changes native-visible/target marker order 60,7,70 to 70,60,7. Old exact mapping refuses. This shows distinguishing nested call observables, not general call-depth or translation proof.
- Bound argument spread: native/portable order includes awaited leading write before spread; trailing push does not append to already collected arguments. Independent native counterfactual moves push before spread, producing six vs five arguments, and exact profile rejects that reordered syntax. Typed pin passes narrow unchanged emit; no general rest/iterator or wire claim.
- Actual local observed-call wire includes language-visible argument/operand ordering plus live Array.values. Newer DAG and argument spread wire not asserted from that pin.

- Paired source sibling calls: independent parser and direct source interpreter cover existing syntax with no target imports. Vetted reversed siblings h then g leave latest 40 and first combined 23 unchanged, but native/target observable markers switch from 5,4,23 to 4,5,23; separately compared target modeled entry sequence changes f,g,h to f,h,g. Native does not disclose internal frame entries. Exact original source mapping refuses valid transformed source, showing correspondence to supplied source, not ownership/authentication or deployment. Finite profile tests only.
- Previous DAG Cap’n Web verified four-frame scalar result/order and pre-effect fifth-frame refusal, not newer paired siblings on wire.

- Independent observed-call grammar now includes bounded strict less-than and lazy ternary, with separate parser/model/target/native comparisons. Valid sibling reversal only inside the alternate arm changes f(2) visible marker order 8,10→10,8 while f(1) and f(0) stay unchanged, final output 8 and first branch's effects unchanged. Actual target frame visitation compared separately against model, not inferred from native. Old exact mapping refuses transformed artifact. No general conditional theorem or parity.
- Local actual paired-call wire verified operand-order sensitivity at equal result; argument spread wire also passed. Newer conditional execution was verified separately in the linked runner/native comparison, not on this wire pin.

- Shared normalized expression tree: independent actual source parser + native compare original g(h(n+2)) with h(g(n+2)) in lazy alternate. Equal visible scalar 18 and overall latest 17, distinct nested argument-before-caller markers 4,13 vs 4,9; direct model/runner both select inner call first and preserve inactive sibling branch effects. Old exact mapping rejects transformed source. Finite profile, not a normalized tree refinement theorem.
- Sparse defaults: explicit native/core vectors distinguish spread holes (present undefined drives defaults and present argument index), null (does not use defaults), omission (no argument index). Mutating the parameter to 8 leaves strict arguments[0] unmapped; bounded profile and typed emit, not general parameter grammar proof.
- Actual conditional Cap’n Web wire independently passed selected-arm observations and exact artifact routing, not newer normalized expression or sparse defaults wire.

- Independent observed-call source parser/evaluator now handles bounded const/let declaration with sequential per-activation binding. First call initializes exactly once (reused local read twice without a second call); declaration-only alpha rename preserves result, native observe markers and independent/target call entries but invalidates exact source mapping. Self-reference and forward initializer references refuse in independent model and target admission; this models unavailable-before-init in one fixture grammar, not generalized JavaScript TDZ/assignments or a compiler proof.
- Actual normalized typed call tree wire passed lazy branch and nested-operand ordering. Does not include new lexical initializer profile over wire at this pin.

- Bounded assignment source grammar now independently models lexical let/const and isolated mutable cell writes. Three independent before/after pairs per run agree with target write audit only after matching RHS observations, while native confirms observable trace/result only. Healthy operand rewrite keeps same 30 and same markers; old exact mapping rejects. Changing binding to const is rejected in source model (on attempted write after RHS) and target admission (static profile refusal); do not infer identical exception timing for excluded input. No general mutable JS or proof claim.
- Actual strict sparse defaults wire independently passed, retaining unmapped arguments; does not include new lexical initializer/write wire.

- Bounded block parser/model predeclares each block's lexical bindings before evaluating initializers, so inner same-name lexical TDZ cannot fall through to earlier outer value. Distinct private slots and exit restoration are evident from exact traces, explicit target-vs-model initializer audit, and a held-out rename of both shadowed declarations maintaining identical native result/observations but invalidating old source evidence. Renaming only the inner declaration is outside this target's exact shadow profile. Native negative throws ReferenceError after markers [9,2]; target profile deliberately rejects at admission before running rather than emulating that timing. No generic scope or TDZ theorem.
- Actual wire confirms older lexical initializer once and scoped RHS-before-assignment/copy; new shadow path is linked/native/model only at these pinned revisions.

- New caught TDZ profile actually executes then catches the modeled ReferenceError. Independent parser/evaluator and vetted native original plus alpha-rename agree preceding g effect, catch marker, restored outer value and final output. Target audit records throw/catch and only one h entry per f (the later outer-read call; no initializer callee entered). Exact map/forged missing binding and unapproved call reject at admission, not as language completion. Earlier unhandled target admission-vs-native-runtime discrepancy still applies to the older profile fixture. Scope not a general JS exception interpreter or proof, not tested over wire at this pin.
- Object destructuring native/core and typed controls distinguish null or undefined source (TypeError before declaration/assignment defaults), missing property (both defaults), own null and own zero. No wire or arbitrary patterns claimed.

- Caught immutable assignment contrasts caught TDZ: independent source evaluator, target, and native agree g observation, RHS h observation, catch marker, later h reading the unchanged const. Target audit records throw/catch TypeError with no set event; TDZ instead aborts before initializer h. Two alpha-rename cases retain rule effects, exact mapping refuses changed source under original artifact. Independent catch accepts only modeled TDZ/const errors; missing source binding is a profile refusal, not language catch evidence. Mutable rewrite is outside this exact caught-const carrier, not a native JS error. No theorem or general error semantics claim.
- Actual local caught-TDZ wire passes runtime recovery and prior effects, while older unsupported direct TDZ remains static; no new const-assignment wire inference.

- Bounded independent parser/evaluator now models source numeric throw as a dedicated abrupt value and binds the exact scalar in a fresh catch lexical cell. Target and independent numeric audit agree at values 18, 19, 17; native comparison is observable order and result only. Held-out catch-name substitution preserves result 23 and trace, while exact original artifact/source correspondence rejects. Wrong capture and unsupported/admission failure are not caught source values. Finite corpus, no equivalence theorem or numeric-catch wire claim from the older wire pin.
- Actual local wire compares caught ReferenceError versus caught const TypeError in same batch (RHS skipped vs run), plus nullish destructuring. New numeric-source catch not on this wire pin.

- Bounded nested numeric unwind: source parser/model/target/native agree audited noncommuting effects while scalar remains 28. Vetted swap of operand order makes native and target observe h(n+30) first; original order throws from middle/fail before that operand. Model and target internal unwound identities/caught scalars agree separately from native visible prefix; old mapping rejects rewritten source. Native/target original uncaught fixture preserves prefix [9,6], returns numeric error and no output. No general exception proof.
- Independent Unicode held-out corpus compares native String iterator and index controls with JSON-roundtripped bounded artifact for 216 combinations of surrogate edges, BMP boundaries, adjacent/reversed/lone units. Code points not grapheme clusters. No claim of full Unicode strings, arbitrary iterators or wire from these core/typed pins.
- Actual authored numeric catch wire confirms caught scalar rather than tag. Newer call-frame unwind and portable Unicode String iterator were not on this wire pin.

- Independent bounded source parser/evaluator models finally using explicit pending completion and replacement, not target graph or native finally as implementation. Vetted control swaps return h(...) to throw h(...): pending value 18, authored observations and latest 14 are identical, but independent and target finally audits distinguish pending return vs numeric throw and both select cleanup return 15 for that invocation. Native confirms only external behavior; old exact mapping refuses changed source. Existing uncaught fixture independently checks that cleanup throw controls no-publication outcome. No Lean checker or generalized sync finally theorem.
- Actual local numeric unwind wire verified skipped unrelated operand and uncaught no-publication; not synchronous-finally transport at this predecessor.

- Pure finally selector: independent exact 6×6 table over normal, return, numeric source throw, fixture-rejection, break, continue representative records. Strict object identity proves selection of the original full record in these finite cases, not just equal payload. Detects always-pending, always-cleanup, and equal-valued abrupt collapse. Fixture-rejection is a modeled carrier tag, not a normative standalone ECMAScript completion type. The selector is not an admission validator or an execution scheduler; table does not claim each combination is reachable in each language profile. Actual linked/native suite covers preservation through normal synchronous cleanup and existing abrupt/async cases. No formal kernel installed, no theorem.
- Actual local string iteration wire handles native-matched code-point grouping and UTF-16 code units as numeric data; no untranslated lone surrogate text exported. New shared completion/normal finally path not on this earlier pin.

- Shared catch selector finite matrix uses independent predicates and hardcoded admissible cells, checks equal-valued numeric source sites vs fixture site policy, incompatible semantic kind, malformed/overflow payload, absent completion. It checks only caller policy plus safe integer, returns scalar only; runtime must establish origin/ownership. Not a universal admission or security claim.
- Independent source-rule parser models nested try/catch/rethrow then outer normal finally. Source-defined ordinal sites 1 and 2 carry identical payload 18; target audit matches that distinction and the terminal origin is site 2, no export. Native compares only error number and ordered observable prefix [9,2,9,10], including cleanup; no native internal source-site claim. Renaming catch binder preserves trace and status but old exact source mapping refuses. Bounded grammar only, no theorem.
- Actual prior shared cleanup wire independently verifies normal sync/owned async preservation and separate authority. New rethrow/shared catch not asserted from that prior wire pin.

- Model-only queued delivery: exhaustive finite JS checks compare separate source recursion to explicit target instruction/held-demand ticks over all programs of up to three nonterminal constructors followed by return, two sites, ordinals 0–2 in incoming replies (initial 0/1), two scalar payloads, empty/one-slot frame, and FIFO prefixes length 0–2. Exact status/ordered observation/unconsumed suffix match. Mutants ignoring ordinal, overwriting an initialized slot, or observing before delivery diverge. JS checks are finite only and do not run or verify Lean. Separate unchecked theorem candidate states a structural source/target simulation and one-step matching/mismatching queue-head outcomes; no parser/runtime/transport refinement or authorization proof.

- Bridge verifies actual canonical retained-reply runner receipts and stepper on one known source fixture. Separate source parser independently reads capture 7 and initial marker; authentic initial frame, same-owner (site, ordinal, scalar) receipt sequence, visible pre-first-reply markers, second pending port and next reconstructive receipt checked. Atomic linked receiver constructor refuses wrong ordinal/site (no returned runner); abstract small-step instead consumes admissible first event then holds the incompatible head as unused suffix. Those are deliberately different interfaces; no trace-equivalence claim for rejected scripts. Abstract terminal result is last reply payload (1/2), and separate authored producer source interpreter predicts actual final result (10/11); never equated. Equal payload earlier genuine delivery replacing later recorded job is refused. Local linked runner preflight and replay only, not hosted wire or generalized machine/source theorem.

- Explicit bounded tuple: independent parser/evaluator binds named parameters only after left-to-right scalar argument completion. Alternate vetted source makes first and second failure payload both 13; second still observes earlier successful g(3), first does not. Neither failed lane enters pair; successful tuples [8,13] and [7,12] retained separately in exact audit, latest 20 unchanged. Native confirms trace/result, not exact internal entry records; old mapping refuses edited source. No arbitrary arity, default/rest tuple claim or theorem.

### Highest-priority proof gaps
1. No checked theorem. Run the bounded queue/frame statement through an authorized kernel and specify the separate admitted compiler/AST-to-IR refinement before claiming implementation equivalence.
2. Replace fixture-constrained profile comparisons with one real source-to-machine forward simulation and exact administrative-stuttering/progress conditions for shared async module/function runners. Separately prove that scheduler-owned delivery and rejection/preflight map to observable semantics; the model currently preserves an unconsumed tail where real receiver refuses the whole script.
3. Expand standards conformance with pinned external corpus/specified host boundaries when authorized; current independent parser corpus, typed emit, local wire and exact artifact witnesses are measurable partial observations, not broad ECMAScript/ESM parity, production durability or authority proofs.
- Actual local tuple wire independently verified left-to-right scalar arguments and no callee entry after either abrupt argument, alongside rethrow predecessor. No arbitrary call or wire proof.

- Tuple default source model separately inspects raw args [8] (count 1), [9,undefined] (count 2), and [8,0] (count 2); canonical audit deliberately projects absence and void zero into no supplied second scalar, not JS arguments.length equivalence. Both defaults read earlier parameter and produce 11/12, explicit zero never defaults. Native/model/target fixture with direct literal 0 replacing zero(0) leaves result 7 but removes only the extra argument helper marker, not the callee's zero observation. No broad proof, arbitrary default forms or raw argc preservation claimed.
- Exact local tuple-default wire matches native projected distinctions and fixed owner reader; no raw argc semantics inferred.

- Later parameter TDZ: independent model predeclares all parameter slots before binding left-to-right and shadows global b. Zero arguments and explicit leading undefined raise during first initializer; already evaluated second argument does not initialize its later parameter. In held-out rewrite, earlier helper marker changes 12→13 before the same caught error; callee body remains unentered, exact previous source mapping refuses. When first arg supplied, b defaults to 3. Native verifies observable markers/results only; target state/audit is compared separately. No theorem and no implication for standalone Values follow-up.
- Array-destructuring TDZ status is deliberately split: native/portable exact core runtime covers the throw path; typed forward-read arm fails static TS2448 before emit. Valid no-forward variant emits unchanged syntax but exact core grammar at this pin rejects it without the invalid arm; do not claim typed destructuring end-to-end. Related earlier-binding typed parameter-default lane is separate, as is ongoing standalone Values work.
- Exact canonical local parameter-TDZ wire passes argument-effects-before-binding and no body observations on TDZ; does not cover unrelated standalone Values or typed array destructuring TDZ.

### Standalone array-binding defaults: scoped typed gap closed

The bounded earlier-binding standalone form no longer needs a dormant invalid branch: exact checked TypeScript emits ordinary JS, erased type-only support never reaches the lowering, and the evaluator matches native results and marker order in pure and observed forms. Independently authored observed inputs produce [9,13] with a,b; the bounded standalone profile refuses a self-read mutation. That admission guard is not a claim that JavaScript rejects the syntax: the separate raw JS forward profile admits the graph and yields runtime ReferenceError after marker a, no b, with outer b unchanged. The checked TS equivalent is stopped before emit (TS2448). No general binding syntax, verification theorem, authorization or deployed-runtime claim.

### Nullable second parameter (bounded ordinary callable)

Native and local linked runs preserve explicit null, false, and zero without running a default. A fresh held-out source changes the fallback to false and makes both omitted and `void 0` calls receive first argument 7. All three (omission, void, and explicit false) then yield 27, but only omission/void have a default-parameter event carrying false. The emitted argument-tuple audit intentionally normalizes trailing undefined to a short tuple; it does not distinguish raw source argc or preserve a JavaScript arguments object. Explicit null, false and zero remain present values in the audit. Exact registration/profile/caller-argument negatives exercise the local wire harness, not general ECMAScript parity or any proof.

### Bounded canonical ordinary Boolean and null results

Real checked .mts emit with erased type-only import is admitted unchanged by the pinned linker. Source-site result tags and ordered traces retain actual false and null without numeric coercion. Independent scalar control checks the *same* export cell before a step and after execution: initially uninitialized and no completed result; eventually a successful result with own output and value keys, bound to null. Reading it as a number rejects deterministically despite completed evaluation. Numeric consumption of a Boolean fails TypeScript checking; type assertions erase, so the emitted invalid numeric use also fails portable compile admission. These are exact canonical source/runner checks; not new wire coverage or a general TypeScript or ECMAScript proof.

### Canonical bounded typed consumption vs scalar result transport

A bounded ordinary callable can now consume Boolean and null results in type-matched strict comparisons; it does not coerce false to numeric zero or to null. A held-out matched Boolean guard skips its secondary effect for input 1 and takes it for input 2 with native effect order; a Boolean compared to null remains valid JS (false in the native control) but this typed portable profile refuses that comparison on admission, not as a language exception. The receiver also refuses a same-shaped callee substitution with the wrong result type. Separate local wire evidence pins the prior 87775ce8 scalar-output lane only, not the consumption grammar or checked-TS consumption.

Checked TS emit → canonical scalar producer → stepped Values array-length assignment now exercised through the 6413c9e local wire fixture. Both lanes coerce to length zero; result and journal retain original false vs null. Independent test additionally swaps the genuine second-stage receipts in both directions after identical length outcomes and checks rejection and zero terminal publications before the real advances. These are receiver-scoped fixture permits and native visible effects, not durability, cryptographic authenticity, or new typed strict consumption coverage.

The canonical bounded string profile preserves decomposed e + combining mark versus precomposed é even with an adjacent supplementary character, across checked TS emit and linked strict comparison; malformed surrogate strings and 65-code-unit example are rejected under profile limits, not claimed invalid ECMAScript. Scalar-reply/2 explicitly journals tagged undefined distinct from null and rejects missing value or null with the undefined type. Independent native control produces the identical false result in all three cases: present false skips the right operation, real undefined and null both visit it, and their tapes still differ. Checked typed pauseValue emit reaches the fixture unchanged. These pins do not add wire evidence or general proof.

### Canonical ready ESM undefined and earlier scalar-reply/2 wire

Actual checked .mts emit and linked ESM publication preserve an own export and its explicitly tagged undefined value (not uninitialized, missing, or null). Independent replay of the same final cell rejects deleting contents, substituting its genuine initial uninitialized state, or substituting explicit null. A numeric local shadow of undefined is legal JavaScript but outside this portable profile. The earlier 0172a9b local wire pin feeds real canonical false/null/Unicode string exports into Values; its undefined lane is a tagged fixture reply, not a canonical ESM producer. No source-to-wire claim for ESM undefined at these pins, no general proof.

The later 33386a1 local wire pin closes the scoped canonical ESM undefined → Values /2 evidence gap: actual checked producer starts uninitialized, receiver refuses starting its dependent lane until Module finishes, then an own tagged result feeds the stepped left operand or fallback. The same fixture preserves prior scalar/1 bytes. Independent wire control shows false short-circuit and a wire-ready undefined left value then false right have identical terminal values/observations but different visit counts. At the rightward step, null and undefined lanes hold genuine same-label same-ordinal tickets; exchanging them in either direction transfers no readiness or publication, and the recorded null and explicit tag remain separate. Ready tag is plain serialized data and not an authority. No full parity, production durability or proof claim.

### Executable source-side typed-port model

The independent model enumerates a closed alphabet (false, zero, string, null, undefined). Publication is missing or uninitialized unless the graph contains an initialized port; malformed resolved payloads remain distinct. A direct native nullish expression is compared with the specification for all 25 value pairs, 50 unavailable controls and three malformed controls. Mutants mapping absent to an owned undefined value or boxed undefined to numeric zero fail. This does not implement JS or TS syntax, graph jobs, a protocol frame, or a proof kernel. Its per-lane comparison to 33386a1 is an observation projection: own ready scalar, visits, tagged journal entries, final result/observations; a pre-ready wire assertion confirms receiver refusal. Termination, exact internal scheduling, full value space, and security properties are not proved.

### Raw lexical rest count and adjacent BigInt wire results

The bounded rest-count descriptor tracks raw supplied slots, unlike the earlier default-only tuple observation that normalizes trailing undefined. In an independently authored return-equals control, both omission and explicit void 0 return 7. Native and portable traces still observe rest.length zero versus one, and the raw rest journal preserves [7] versus [7, undefined-tag]. This is scoped rest length with up to three actuals, not broad arguments-object semantics. Separately, the exact d822905 checked BigInt wire fixture preserves adjacent values above Number's exact integer range as distinct decimal tags; its admitted comparison and invalid encoding/output-type controls do not imply generic BigInt arithmetic or a proof. The finite c7dc48a model has no new reference scope.

### Indexed raw rest and partial ArraySetLength failure

The linked indexed-rest fixture reads undefined for omission and a supplied undefined, but its own-slot membership distinguishes them. Independently remove both a read-site and a presence-site void 0: matched whole trace and native-equivalent read, yet publication changes from true to false. Local wire cca0598 covers earlier raw rest counts only, not indexed membership. Independent protected ArraySetLength specimen [8,11,21,34] verifies failed deletion stops at nonconfigurable index 1: indices 2 and 3 remain gone, protected value 11 survives, and the requested nonwritable length transition survives failure and blocks regrowth. The writable case regrows with holes, not recovered values. d992ea7 and checked emit 0517346 cover this bounded native/profile seam, not broad ArraySetLength or wire.

### Strict arguments and exact wire checkpoints for earlier rest/ArraySetLength

Bounded named strict function tracks the raw actuals separately from reassigned formals. The independent mutation replaces delta 10 with 4; formal changes from 1 to 5, but original arguments[0] still observes 1 in both paths. Omitting or explicitly supplying undefined changes the true length/index-presence score (6 vs 107), not original slot 0. This does not cover sloppy aliases or a general arguments object. Wire 70be1d1 covers indexed value versus own presence (eb58dc84), not the new named strict function; dd0d2b3 transports bounded partial ArraySetLength (d992ea7/0517346) preserving deletions and optional length lock through pure scalar projection. No implementation theorem or production claim.

### Raw owned rest forwarding and indexed array definitions

The bounded rest-forward evaluator consumes the invocation's own raw rest slice only after the fixed argument's effect. Independent alternate gives both caller and callee the lexical name rest and shifts the fixed computation by one; native and portable journals still preserve exact prefix, no slot for omission, tagged slot for explicit undefined, and the ordered later source effect. Spreading the ordinary formal instead is invalid in the profile. Indexed array definitions in the bounded native/checked-emit pins grow only writable length, leave intermediate holes, and keep an existing writable index updatable even when length is locked. Reflect returns false, strict Object/assignment throw for blocked extension, and omitted writability differs from ordinary assignment. Earlier b6b6b7e wire covers strict original argument slots, not new forwarding or indexed array definition.

### Shared parameter frame: raw actuals vs initialized formals

The bounded strict/default frame preserves supplied tuple separately from defaulted values. Independent native alpha rename and different default arithmetic show omission and explicit undefined both initialize second formal to 9 while preserving raw [2] versus [2,undefined-tag]; explicit zero is supplied and has no default event. Native arguments.length and original slot presence still differ, and traces/export agree. This is not the earlier default-only normalized tuple observation and not a general arguments implementation. Separate 4cf2c95 and 18f3a75 wire checkpoints transport prior owned rest forwarding and indexed array definitions respectively (the latter coexists with prior wiring); neither claims the new frame behavior or a proof.

### Named early return and prior strict/default wire

Independent equal-result fixture changes the later branch offset so early and fallthrough return 13 at the same first input. Native traces still distinguish helper arguments 3 vs 2. Linked branch local initializes only on the selected early arm, and reading it from the fallthrough is refused before execution. The earlier 91fbcf6 wire checkpoint covers common raw-actual/defaulted-formal behavior, not this early-return grammar. Separate bounded Number/String primitive coercion and unchanged checked emit suites pass; neither general object coercion nor new wire or theorem is implied.

### Fallthrough conditional write and earlier early-return wire

An independent alternate returns 13 on both paths at inputs 1 and 2 while native and linked traces show a write only in the selected arm (7→8); the common continuation reads 8 either way. A selected write to an unavailable target is refused at compile admission, not treated as an observable successful join. The executable standards matrix has this extra finite row. The exact 36130ab wire checkpoint transports the prior scoped early-return feature, not fallthrough optional writes.

### Structural counted loop with same terminal result

Independent alternate uses the same final return for inputs producing 0, 3, 3 (capped), and 1 iterations. Native observable arguments and independent ordinal/countdown projection match the structural portable loop; referencing the iteration variable after the loop fails admission. Exact 916df2f wire evidence is for the previous fallthrough write only. Exact 64fc508 covers checked bounded primitive Number/String conversions on wire, not the loop or general JS coercion.

### Synchronous loop controls versus counted-loop wire

Independent equal-return variant changes the break threshold and uses the same return across all callers. Native and portable controls still distinguish a continued iteration (counter advances), the first later break (no subsequent iteration), and completed bounded loops. Native effect trace and separately computed iteration/control ordinals match for 0/2/2/3 visits; nonzero initialization is outside the profile. 83b2ce7 transports the previous counted-loop profile, not this control extension. Separate primitive and checked TS truthiness/typeof (1cf3a07/eee0d7c) pass bounded cases, not general object semantics or a proof.

### Shared bounded synchronous for/while evaluator

An independent source variant compiles both source loops with the same return 5 across zero, full, capped and partial visits. The counted-for effect arguments are 1,2,3 for a full loop, while the clamped while yields 3,2,1; native observations and the independently expected counter journals remain distinct (shared reducer does not collapse their order). c80cee80 tests reject alternate unclamped/invalid descriptors. Separate c4fa192 wire covers previous break/continue, and 2e0c744 covers checked bounded primitive truthiness/typeof; these do not transport the new while profile or establish a general loop/object semantics result.

### Post-test zero threshold and typeof lexical boundaries

Independent genuine source control sets both pre/post-test functions' final return to 5. At zero, native and linked traces distinguish pre-test's final observation only from the additional post-test body observation and actual 0→−1 counter write. Exact prior ec865e3 wire carries bounded while, not the new post-test form. Native Node and Bun both report unresolvable `typeof` as "undefined" without an ambient own property, direct read and TDZ as ReferenceError (outer initialized value retained), initialized null as "object", explicit undefined as "undefined". Checked TS refuses the unresolved and TDZ sources before emit; valid initialized source emits unchanged. Portable raw Values' runtime distinction and TS checked diagnostics are separate from general parity or implementation proof.

### Bounded switch and prior wire checkpoints

An independent authored switch specimen gives fallthrough and direct case the same return 5 but distinct native observable traces and case paths. Native counts one discriminant evaluation per call; portable trace and one switch-select per call match; default and break remain distinct. This does not cover arbitrary effectful case expressions or switch lexical declarations. The earlier exact wires 64f3781 and d668579 transport closed lexical typeof and the bounded post-test do-while; neither transports the new switch. No proof or production claim.

### Effectful switch tests vs body entry and typed short circuit

Independent same-result alternative changes the later case test so the second input misses and the third matches late. The first match skips the later test yet still enters its body via fallthrough; the miss tests both cases before entering middle default, and the late match skips default. Independent native effects and case-index/test-index journals match; results alone are identical. Earlier wire 6b96a2a transports the simple ordered switch, not these effectful tests. Actual stepped and checked TS logical fixtures preserve selected operands and skip unnecessary awaits (c22cf0a/d12f38a); no newer wire or full parity claim.

### CaseBlock TDZ and exact prior wires

Independent control adds an earlier successful call and an initialized outer local. Native direct entry into the later case still throws for the inner CaseBlock TDZ and preserves all preceding observations; fallthrough initializes the case binding. The portable profile intentionally rejects an outer local with the same name (requires a fresh CaseBlock-only binding). Alpha-renaming the unused outer local admits both observations, retaining the direct branch's ReferenceError origin and no export. This is an explicit native-vs-admission gap rather than runtime parity for real shadowing. Earlier 5089994 transports effectful switch testing and middle default only, while 102579d covers checked typed scalar operand selection and prior profiles. Neither adds current CaseBlock wire or a proof claim.

### Same-name CaseBlock shadow and Scalar/3

7f7e6a34 closes the previous bounded same-name admission gap: before the CaseBlock, discriminant reads the initialized outer x; within case tests/bodies the CaseBlock x starts in TDZ; after the switch a valid expression can read outer x again. The independent variant changes source offset and first test, producing a valid prior result 37, then a second search whose later test reads the inner TDZ before helper effects and suppresses publication. The old aee69b24 exact audit explicitly rejects this same spelling; cc4b47b transports only its earlier non-shadowing CaseBlock, not the new same-name semantics. Separately, exact Scalar/3 stepped/TS suites preserve negative zero, NaN, and signed infinities as tagged output with native truthiness; strict equality treats NaN as unequal and signed zero as equal, distinct from representation equality. No Scalar/3 wire or broad proof from these pins.

### Labeled switch break and exact special-number wire

Independent alpha-renamed label witness gives labeled and unlabeled paths identical terminal values. Switch-local break executes the labeled block suffix, lexical break skips it, native/portable effects agree, and an unavailable target rejects. Wire aae3e76 covers previous same-name CaseBlock, not labels. c09b06d adds actual Scalar/3 checked wire: selected special Number tags survive, including NaN vs itself and strict equality between signed zeros without collapsing transported values. Separate ground-value control refuses a missing value (not NaN), and preserves NaN, −0, and +0 distinctly through staged tape and return. No proof, general control, or deployment claim.

### Labeled continue through switch

f7e7386e matches the bounded native case in which an outer counted loop consumes the labeled continue originating in its first switch case; the switch-local break resumes only the local suffix. Independent native equal-aggregate control renames the lexical target and holds terminal value fixed, observing distinct suffix behavior and matching the exact outer-loop target event. Moving the continue to the next arm is valid JavaScript and changes the effect order, but this bounded profile rejects it on admission (explicit gap, not runtime mismatch for admitted input). Unknown targets also reject. Prior labeled-block break 8e383925 remains separate and its independent effect witness reran; no new wire or general labeled-control proof.

### Explicit switch-arm loop targets close the prior admission gap

3fa56010 admits the exact later-arm continue counterexample recorded at b86a73d0, with no source change. Independent control reruns identical sources on both pins: f7e7386e rejects the later arm; 3fa56010 matches native suffix and equal terminal results for both first and later continue and consumes the actual labeled owner at ordinal 0 or 1. Invalid labels remain rejected. The pinned native exact suite also distinguishes owner break from owner continue in different arms, and refuses a forged invalid owner. 65b4530 transports the earlier lexical-block break only, not either loop owner profile.

### Pending async labeled control is not transferable

400371a1 retains the actual pending labeled break or continue through an awaited cleanup under a bounded owned loop and authentic occurrence. Independent same-site/ordinal challenge swaps real pending break and real pending continue from rival authored plans; both reject on replay despite identical target spelling and dynamic coordinates. A genuine earlier same-site frame also cannot replace the later one in either plan. A valid prefix remains incomplete and produces no output. This is exact replay/continuation evidence, not authentication or arbitrary nested async label behavior. The separate 119df77 wire covers earlier synchronous inner/outer targets only.

### Nested async coordinates and identity relations

Independent e1c868ec tape continues the same real inner target at all four combinations of outer/inner iteration. In the last cleanup witness, only substituting the first iteration's genuine coordinate pair (same current site, occurrence and completion retained) fails exact replay; a valid pending prefix has no output. The bounded two-loop frame is not generic nested async label support. e7d19c4 wire separately covers the earlier single labeled async cleanup. The shared scalar comparison suites distinguish strict equality, SameValue (Object.is), and SameValueZero (Map keys) including NaN and signed zero. Observable scalar output remains exact in the separate tag/serialization control; Map key normalization and strict comparison are not a codec collapse. No new nested async or shared-identity wire at these pins.

### Per-iteration captured cells and prior nested cleanup wire

Independent alpha rename and separate second projection exercise three successive invocations; each retains 0 and 1 through post-loop callback calls, not the final 2, and matches native trace and return 15. Binding journal remains invocation-local and rejects substituting an arbitrary argument capture. These callbacks are retained past their iteration but called within the same function activation; arbitrary closure escape or identity is not established. The 8756cbe wire pin transports the prior bounded two-owner async cleanup, not the new iteration-capture profile.

### Owned same-site iteration await and previous wire profiles

An independent actual-runtime tape supplies the identical reply value at both occurrences of one lexical await site. Native and linked still read private 0 then 1 after resume; a genuine earlier nested callable allocation substituted into the current frame (without changing its current occurrence) fails prefix replay. An honest pending prefix yields no completed result, and only the correct eventual runs match native. This is a bounded activation-after-await profile, not general escaping callbacks or durability. 09c99e6 transports the separate scalar equality relations, and ca3ee7b adds earlier synchronous per-iteration callbacks; no asynchronous iteration-capture wire is implied.

### Private retained pair and bounded BigInt scalar/4

0313ced2 allocates two private cells before one final await. Independent replay swaps only actual sibling values while keeping their names, slot order and owning occurrence intact. Both fulfilled and rejected prefixes refuse the counterfactual; normal fulfillment reads 0 then 1, rejection invokes neither, and a valid pending witness publishes nothing. The older 5b254af wire handles one callback per occurrence, not a suspended pair. Scalar/4 numeric tag controls are exact bounded primitive semantics: 0n is falsy but non-nullish, and unequal to Number zero under strict comparison; chose native label/operand comparisons with missing value refusal. No generic BigInt arithmetic, actual new Scalar/4 wire, or proof claim.

### Ready ESM BigInt → Scalar/4 and bounded retained count

The actual ff70189 receiver feeds ready checked ESM BigInt zero and a large value to owned Scalar/4. The large truthy value skips the fallback; zero visits it, with the exact same terminal decimal tag possible on both routes. An additional native stepped control contrasts both routes and plain Number zero: 0n and 0 share falsiness but their reply journals preserve type and representation. The old scalar/3 behavior is still a separate profile. This establishes correctness for the closed operand forms only. For capture retention, 61efcc62 covers three source-derived private slots through one await; 93197bd covers earlier *two* live slots on wire, not the third. Neither range generality nor escaped callbacks are established.

### Shared var counter, true-three wire, bounded Object.fromEntries

An independent same-source var→let change with identical reply demonstrates native/linked shared function-scoped final value [2,2] versus fresh lexical [0,1]. Replacing either pending allocation set by the genuine other plan allots no output and is refused. This does not establish general var hoisting or function escape. f1c5f52 actual wire covers two and three private retained slots, not the new var variant. Independently ran the two exact targeted bounded Object.fromEntries test cases: numeric/string/symbol ordering, later duplicate replaces its value without reordering, and descriptors represent own data. No host prototype mutation, arbitrary iterators or new wire/proof claim.

### Braced var/function cell and fresh-object enumeration

Independent identical braced source with an extra prior observation: both paths emit [9,11] first, then function-scoped var reads initialized undefined and eventually publishes; block-scoped let throws at its TDZ before the next helper and publishes no result. This bounded observation is distinct from earlier shared var-counter closure wire (a2a405e), not general declaration hoisting. Two targeted benign enumeration suites confirm that entries/values take a key snapshot but check actual own enumerable descriptors before each read: deletion skips the pending key, insertion does not enter the snapshot; no host objects mutated. No new enumeration or direct hoisting wire evidence here.

The six-row executable PHASE-NEGATIVE-MATRIX.md companion separates TypeScript checker refusal, native-valid portable admission exclusions, catchable TDZ, uncaught admitted TDZ without output, wire preflight and pending refusal versus language results, and registered fresh-object enumeration. Exact ordinary-hoist and enumeration wire are now independently observed at 31df528/7a4e9a6 respectively. It does not equate any narrower refusal with an ECMAScript early or runtime error, and is not official conformance or proof.

### Private hoisted closure reads one live local around a write

An independent alternate varies the write increment and helper offset while preserving return 19; native and portable traces observe different live values. Removing helper observation also preserves 19 while suppressing only those effects. Replacing the second call's genuine helper-entry value with the first invocation's real value is rejected by exact synchronous replay. This is a journal control, not a paused frame or general lexical-authority proof. ceccc4f transports the earlier nested hoist-vs-TDZ and compatible preceding readers, not the new live captured write.

### Captured binding TDZ vs callable binding TDZ

Independent same-prefix control adds marker 11 before each failure: native Node and linked agree on [9,11], ReferenceError and no export. The modeled journal alone records helper entry for a hoisted ready callable whose captured cell is uninitialized; the before-call lexical callable failure has no helper entry. This does not imply native exposes engine frames. Wire b0cc398 covers the earlier live hoisted captured write, not this TDZ extension. Separate two targeted bounded ordinary ToPrimitive cases compare hint-dependent own method order, receiver read, and TypeError after two nonprimitive outputs using fresh local objects and unchanged checked emit; no ambient/host mutation or proof claim.

### Same helper recovers after captured TDZ

Independent varied write/offset, same result 11, and extra earlier observation match native. The same modeled helper identifier enters twice on each call: first enters with the lexical cell uninitialized and throws with no helper return; the catch reports the input, initializes and writes that cell, and only the second entry successfully returns. This is a synchronous authored model/trace comparison; native observables do not reveal internal entry records. Exact 4ff7ebc wire covers the earlier captured-versus-callable TDZ failure comparison, not recovery. Prior benign 1472c16 targeted own-object ToPrimitive evidence unchanged.

### Exact structural expression translation witness and bounded recovery wire

At e3366ce, the independent verifier checks the selected unary function declaration's bounded numeric grammar, source spans, op paths, binder and type premises against emitted IR; it does not run source. A separate authored source evaluator establishes five same-result discriminants in a finite closed model, including dormant insertion (no effect on the selected run), swapping arms/operands, a repeated guard, and constant folding. All five separately compiled mismatched source/IRs and the other genuine witness are rejected. Appending an observable module statement outside the declaration is deliberately *not* rejected by the narrow witness (unchanged declaration); exact whole-source mapping rejects reuse of the earlier pairing. This positively demonstrates why witness verification cannot authorize execution or publication. Conditional semantics preservation remains a model/review argument, not a checked compiler proof.

Recovery at exact f2686e4 wires the 3c17baf0 helper: one modeled instantiation per activation, first entry throws/catches without helper return and same helper returns only after the cell is initialized and written. Replacing initial entry journal evidence with genuine later-entry data fails exact replay. Earlier uncaught and live-capture lanes retain their roles; native result/trace and modeled entry identities are separate evidence. Bounded fresh-object Number/String ordinary fallback from f70ed39 is co-resident at f2686e4 and pins 64473a1/1472c16; scope remains method order and observable caught TypeError, not general host coercion. No installs, publication, or arbitrary source evaluation.

### Witness/2 protected completion

Exact 59aade0 has separate source and target projections and admits one typed numeric declaration with const initialization followed by a protected throw and overriding finally return. An independent authored completion model matches 128 native terminal controls and rejects four deliberate model mutants. Bridging two real emitted artifacts gives equal public trace/result [9,7]/12 but distinct pending throw payloads; exact source witness refuses the wrong structural pairing. See ABRUPT-TRANSLATION-OBLIGATIONS.md: expression order, scoped initializer sequencing, actual pending completion and override are separate obligations. Model-level initializer failure and normal cleanup controls are outside this witness grammar. Unchecked theorem/controller correspondence boundaries remain. Earlier 893578d wires witness/1 diagnostics separate from receiver admission and permits an already authorized fixture without the witness; no witness/2 wire at that pin.

The earlier witness/2 wire gap closes at exact 14550bec: independently reran the full registered loopback suite, including the witness/2 abrupt diagnostic and native-visible execution, with changed pending payload noninterchangeability and witness/1 compatibility. The receiver still authorizes only its pre-existing registered fixture, even without the optional diagnostic. ASYNC-CONTINUATION-SUBSTITUTION.md and the separate finite 12,800-case model prepare the next owner/capture/substitution audit without asserting checked preservation, dynamic authority, or a live async bridge.

### Direct async selected-owner witness

d044e387 narrowly checks a typed direct-closure continuation before receiver use. Independent equal-result/dormant-arm source mutation fails exact witness at reply 4 despite equal visible output, and diverges at reply 1. Owner/site/lexical-selector substitution refuses; an incorrect dynamic occurrence also refuses independently of accepted static diagnostics. Changing the sibling owner can still verify the selected declaration while requiring a distinct exact source map. Validation scope is not execution authority or scheduler/semantics proof. See ASYNC-CONTINUATION-SUBSTITUTION.md for the next real-state bridge obligation.

### Direct async source/target pause-resume projection

An independent bounded source machine now commutes with actual d044e387 owner frames at all six delivery/body/caller stages for 111 scripted runs (including an exhaustive 110-entry finite reply table and replay control). It checks captured value before caller write, untouched sibling, actual selected read roles, rejection effects/no export, and stale occurrence refusal. The finite offline table checks declared cardinality and every case and rejects four report mutations. Exact fb0d5eb instrumentation separately compares three actual wire-observable projections (branches and rejection) to the source-side predictions with no source changes. No arbitrary scheduling, complete capture substitution, kernel proof, or new authorization at either seam.

### Source-lowered sibling intrinsic reactions under an existing reference FIFO

4f6db66 independently lowers two authored leaf-body expressions to inert recipes and feeds the pre-existing SCC reference FIFO (not linked-wire registration). Separate native-visible and source-side FIFO checks preserve [1,2,22,11,99]. The bridge observes exact model job order/scalars for both siblings before/after distinct adopt and forward jobs, then two additional admitted variants: propagated adopted rejection skips left body tail and parent, while a reject handler restores both. Native controls measure only effects/status, not internal job objects; a pulse distinguishes inline-adopt and swallowed-rejection model mutants. The shared pure reducer provides completion and next work kind, not owner identity, grants, queue policy, or full Promise semantics. External fixture-style delivery is disallowed for these internally scheduled jobs.

Older registered wire checkpoints (e.g., 4caea3f sibling independent lanes and 863f125 modeled adoption) are distinct local wire evidence; this new source-lowered **reference** path is not wired by those results. No native host Promise evaluation of arbitrary imported source, formal kernel, deployment, or whole-language claim.
