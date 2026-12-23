# Mac Studio continuation checkpoint

Root owns scheduling/authorization. This file is a local handoff, not a
durable goal service. Preserve work and continue on the same local scope.

Primary object databases: `~/projects/rpc.do` and
`~/projects/primitives.org.ai`. Do not write to their primary checkouts.
The exact commits below are recoverable by local Git refs even if a temporary
worktree disappears. Before acting, look at `git worktree list --porcelain`
and exact branch heads; a newer head is a candidate, not verified evidence.

| Purpose / worker role | Repository ref | Current worktree at this checkpoint |
|---|---|---|
| Original cross-layer compiler/RPC fixture | rpc `codex/graphdl-inline-rpc-spike` (571b9d1) | `/private/tmp/graphdl-rpc-spike.ysSQWC/rpc` |
| Original portable profile/reference | primitives `codex/graphdl-inline-program-spike` (bb8a779) | `/private/tmp/graphdl-rpc-spike.ysSQWC/primitives` |
| Values/evaluation/continuations worker | rpc `codex/portable-ecmascript-values` | `/private/tmp/portable-values.UVnJew` |
| Static/async ESM/linker worker | rpc `codex/esm-static-link-wave` | `/private/tmp/esm-link.6uUh/rpc` |
| TypeScript parse/check/emit/diagnostics worker | rpc `codex/graphdl-esm-typescript-spike` | `/private/tmp/graphdl-ts.GDurZM` |
| Independent wire/integration worker | rpc `codex/graphdl-rpc-coexistence` | `/private/tmp/esm-coexist.BeCKaQ` |
| Independent evidence/verification worker | primitives `codex/esm-proof-coverage` | `/private/var/folders/6_/2ksld9sd0zn2kvsnl7qrjz400000gn/T/tmp.lKQQw3tYnh/proof` |

The strategy coordinator `graphdl_rpc_spike` delegates and reconciles waves;
it does not implement or run tests itself. `values`, `modules`,
`typescript`, the wire/integration role, and `proof` own non-overlapping
work. Check worker/turn status rather than assuming anyone continually runs.
Resume the assignment, don't open new architect conversations. The
independent audit snapshots for this gate are `/private/tmp/wave5-proof.VSu4H7`
(`pause`, `modules`, `wire`, `typescript`); earlier detached audit copies
include `/private/tmp/graphdl-integration-audit-81fb`,
`/private/tmp/wave3-proof.T74PYa`, and `/private/tmp/wave4-proof.F273Wa`.
These are disposable; exact local commits, not directories, identify evidence.

## Prior independently verified gate (Wave 5)

Run in isolated detached audit worktrees at each exact SHA. Reference locally
installed dependencies from `~/.codex/worktrees/durable-rpc-plans/rpc.do/node_modules`;
Bun 1.3.4, TypeScript 5.9.3, Cap'n Web 0.12. Do not install or run remote code.

- `6c1b8cddb0161478300e6b97eb6ec9daf3498698`: `bun test experiments/durable-follow-up/portable-values.test.mjs experiments/durable-follow-up/portable-pause.test.mjs` (15).
- `89dcaf7ee35f760b675f48aba7895f43987a0f8b`: `bun test experiments/durable-follow-up/namespace-esm.test.mjs` (1).
- `0eee7245b01739b66eb57c3aa6e22d074637366a`:
  `INLINE_PROGRAM_FIXTURE_ROOT=/private/tmp/graphdl-rpc-spike.ysSQWC/primitives/experiments/inline-program bun test experiments/durable-follow-up/typescript*.test.mjs` (9). Re-create a local bb8a779 companion worktree if needed.
- `92b69ce6822d9fd26e0612dfd8709194edab3459`:
  `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (1). The pinned TSV is the only source for runner versions, not neighboring heads.
- `node experiments/inline-program/symbolic-cell-check.mjs` in the ledger checkout: fixed single-cell induction certificate checked. Go to COVERAGE.md for checked assertions and trust boundary.

Open next: challenge any later combined-wire pins and verify cross-layer
continuation evidence without assuming authorization from checkpoint shape. Async function checkpoint is not full
async JS or a durable effect/exactly-once proof. Request proof/feature gate
before calling a behavior supported. Continue in waves until verified scoped
objective, an actual authorization/environment blocker without safe
alternative, or Nathan cancels. No commercial spend, cloud execution or
deployment, default-branch writes, push, PR, merge or third-party messaging.
Keep commits local on isolated branches and record exact tests and unsupported
semantics. This handoff does not grant new permission.

## Prior independently verified gate (Wave 6)

Audit snapshots are `/private/tmp/wave6-proof.04r5RY/` subdirectories
`pause`, `modules`, `typescript`, and `wire`. Use exact hashes to reconstruct.

- `b34035343ddd17a7e78e0b255950860e7fee90ad`:
  `bun test experiments/durable-follow-up/portable-pause.test.mjs` (8).
- `a9bc6ddce0f4fa600d8b5b80b1bf54ce2b721669`:
  `INLINE_PROGRAM_FIXTURE_ROOT=/private/tmp/graphdl-rpc-spike.ysSQWC/primitives/experiments/inline-program bun test experiments/durable-follow-up/*esm*.test.mjs experiments/durable-follow-up/paired-cycle-graph.test.mjs` (8).
- `b89b74dc62226b48ec9b1b8b4bb1a6d8521a509e`:
  `INLINE_PROGRAM_FIXTURE_ROOT=/private/tmp/graphdl-rpc-spike.ysSQWC/primitives/experiments/inline-program bun test experiments/durable-follow-up/typescript*.test.mjs` (10).
- `994fe4edaa81e53c04e9ee2bab56fd30a4abd382`:
  `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (2). Pins prior pause implementation 6c1b8cd.
- From ledger directory: `bun challenge-wave6.mjs <b340353 portable-pause.mjs>`,
  `bun validate-source-witness.mjs <baseline portable-esm.mjs>`, and
  `node symbolic-cell-check.mjs`.

A pure transcript replay shows deterministic reconstruction, not proven
resume authority or no duplicate effects. Before any durable/effectful claim
require a trusted persisted receipt history tied to action and revision,
authorized settlement, and idempotent replay tests. No such deployment
or architecture changes are authorized by this checkpoint.

## Prior independently verified gate (Wave 7)

Detached audit snapshots: `/private/tmp/wave7-proof.WI46dt/` (`modules`,
`typescript`, `wire`). From each exact revision (and the installed local
dependencies above), run:

- `929d8174ded22f919832c1468a6b0929e9b9bdbb`:
  `INLINE_PROGRAM_FIXTURE_ROOT=/private/tmp/graphdl-rpc-spike.ysSQWC/primitives/experiments/inline-program bun test experiments/durable-follow-up/*esm*.test.mjs experiments/durable-follow-up/paired-cycle-graph.test.mjs experiments/durable-follow-up/source-requests.test.mjs` (9).
- `baf3cc1c9957a342ffeff5a7e61fb593102e0283`:
  `INLINE_PROGRAM_FIXTURE_ROOT=/private/tmp/graphdl-rpc-spike.ysSQWC/primitives/experiments/inline-program bun test experiments/durable-follow-up/typescript*.test.mjs` (12).
- `fa6e8598e3d9bff709fc033c5f3defc57c67a8b8`:
  `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (4).
- Ledger: `bun validate-source-witness.mjs /private/tmp/wave7-proof.WI46dt/modules/experiments/durable-follow-up/portable-esm.mjs` and
  `node symbolic-cell-check.mjs`. The first verifies a parameterized but narrow
  two-module canonical grammar; the second checks its single-cell abstract
  algebra. Neither proves the ECMAScript parser or compiler globally.

Wire manifest now explicitly pins lexical continuation b340353 and paired
async SCC a9bc6dd in independent profiles. This proves no storage/authority,
checkpoint authenticity or general scheduler properties. Wire pins an older
TypeScript frontend; hermetic TS and effect-edge are separate verified paths.

## Prior independently verified gate (Wave 8)

Detached audit worktrees: `/private/tmp/wave8-proof.tJLsA9/typescript` and
`/private/tmp/wave8-proof.tJLsA9/wire`. Exact commits and commands:

- `c12298a0b2e95c02fdcfb5e644e245faf62f7b83`:
  `INLINE_PROGRAM_FIXTURE_ROOT=/private/tmp/graphdl-rpc-spike.ysSQWC/primitives/experiments/inline-program bun test experiments/durable-follow-up/typescript*.test.mjs` (15).
- `fdf86fa539b5de1449a6d20d334e7d6413b064ce`:
  `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (5).
- From ledger directory `node symbolic-cleanup-check.mjs`: closed abstract
  completion/ordered-trace equivalence (16 tag-pair obligations).

At checkpoint the values branch still pointed to b340353; no newer frame
checkpoint audited. New dynamic imports 898f870 and typed TLA 79092bd were
seen on sibling refs, not independently verified by this gate. Resume
against exact local revisions, not inferred compatibility from branch labels.

## Prior independently verified gate (Wave 9)

Detached audit snapshots under `/private/tmp/wave9-proof.TGF6Ex`, with
pinned installed dependencies as above:

- `79092bd36c249efe96b219ec083254c4274bd8b4`:
  `INLINE_PROGRAM_FIXTURE_ROOT=/private/tmp/graphdl-rpc-spike.ysSQWC/primitives/experiments/inline-program bun test experiments/durable-follow-up/typescript*.test.mjs` (16).
- `898f87019739fa81fdcae8fdc0373293f385430d`:
  `bun test experiments/durable-follow-up/dynamic-graph.test.mjs` (1).
- `8c416832354ef07adc0d76680c495db7782c4506`:
  `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (6).

Next verification design is in `SHARED-IR-GATE.md` (proposal only). It asks
for a semantic handoff from typed source to common IR before adding more
profile variants, and distinguishes one integrated same-artifact witness
from multiple independent calls in one batch.

## Prior independently verified convergence gate

Detached audit snapshots: `/private/tmp/converge-proof.UhO21R`:

- `typescript` at `ab4cd0b0566ecb00b91c736bef8bc85d12d90aad` (18 TS tests; use companion environment variable from prior waves).
- `modules` at `9f93a78d62bb82b328c579a2179f525652421ef5` (2 linked-envelope tests).
- `ports` at `a5a17be91bed39b6de9bd1884e2268e126169685` (3 linked-envelope tests including exclusive export port).
- `values` at `8302e5a7c5be488007ddebfb4b29b34a0ca8b2fd` (14 portable-values tests).
- `wire` at `98bdba4c1fb269a97fcc4bcd442c26c6a16fdbca` (7 coexistence tests; interim adapter, not causal proof of real port composition).

From ledger directory, run the independent composed witness (only trusted,
pinned local dependencies and bounded hand-authored fixture):
```sh
A=/private/tmp/converge-proof.UhO21R
M="$A/ports/experiments/durable-follow-up"
bun check-linked-provenance.mjs \
  "$A/typescript/experiments/durable-follow-up/typed-linked-fixture.json" \
  "$M/static-esm-graph.mjs" "$M/linked-module-envelope.mjs" \
  "$A/values/experiments/durable-follow-up/portable-values.mjs"
```

The audit composes the real ports in-process. The next independent gate should
pin the integration worker's real ports on the wire and compare exact traces
and failure semantics, not rely on the bridge that extracts observations.

## Prior independently verified real-port wire gate

- Wire `38a7eb52d9ff69a5c34891aa6f57f95f77170281`: detached `/tmp/ports-wire-proof.JjxzFH`. Run `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (8).
- Ledger: `bun check-real-composition-wire.mjs "/tmp/ports-wire-proof.JjxzFH" /private/tmp/converge-proof.UhO21R/ports /private/tmp/converge-proof.UhO21R/values`, using exact local Module a5a17be, Function 8302e5a and wire 38a7eb5. Alternate sibling/owner setup, different value/functions, malformed port and Module rejection control.

## Prior independently verified queued Module → paused Function gate

Detached audit root `/private/tmp/queue-port-proof.ueTxpi`, using the same
installed dependencies as before:

- `modules`: `b73f245cb793fc1e110001063c69dfe382ab5d87`:
  `bun test experiments/durable-follow-up/linked-queued.test.mjs` (1).
- `boundary`: `f78770f14046a90242b7aec049ad5ee96ce7492d`:
  `bun test experiments/durable-follow-up/portable-pause.test.mjs` (10).
- `overlap`: `2007338cca97ca287fb3bdf9f74acb3455736332`:
  `bun test experiments/durable-follow-up/portable-pause.test.mjs` (11).
- `wire`: `9df17128a8380693b7620a4a75448c94a0f139f1`:
  `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (9).
- Ledger: `bun check-arithmetic-port-witness.mjs /private/tmp/queue-port-proof.ueTxpi/overlap`.

Do not promote an observation tape to a published or externally persisted
effect. The wire gate's owner is local and in-memory only.

## Prior independently verified branching, dynamic, and lost-reply gate

Detached audit root `/private/tmp/esm-branch-audit.FwPkJl`, with existing
installed dependencies as before:

- `values`: `575d9149151352d03c1f142ddfff7c2a9b298fa5`:
  `bun test experiments/durable-follow-up/portable-pause.test.mjs` (13).
- `modules`: `3a2250f38e101d26ca5322727086a8a1a5cfe86c`:
  `bun test experiments/durable-follow-up/linked-dynamic.test.mjs` (1).
- `wire`: `72a0b31432059787d0e00721bfb282fa013e86c0`:
  `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (9).
- Ledger: `node symbolic-short-circuit.mjs` (27 abstract obligations).

Lost-reply evidence concerns only the fixture's in-process owner: terminal
resume rejection does not return lost results or prove durable outcome
recovery. Preserve the pinned checks and raise a separate gate for any
durable owner/status query.

## Prior independently verified conditional, suspended catch and awaited import gate

Detached audit root `/private/tmp/esm-catch-audit.0kMtoi`; use paths
and exact tests below, with installed dependencies recorded above.

- `conditional`: `0afbcb416daf726f8aed8b941866b687f12d09d5`:
  `bun test experiments/durable-follow-up/portable-pause.test.mjs` (15).
- `catch`: `07c6cc9c572376c8e9ae1059c537be3ad95e5971`:
  `bun test experiments/durable-follow-up/portable-pause.test.mjs` (17).
- `modules`: `2971f85bd86b42be757deea944a3c1ed6b526dbe`:
  `bun test experiments/durable-follow-up/linked-dynamic.test.mjs experiments/durable-follow-up/linked-deferred-await.test.mjs` (2).
- Ledger: `bun challenge-suspended-catch.mjs /private/tmp/esm-catch-audit.0kMtoi/catch/experiments/durable-follow-up/portable-pause.mjs`.

## Prior independently verified completion, SCC and typed map gate

Audit snapshots: `/private/tmp/esm-scc-audit.1S7ZT4/`. Pinned tests:

- `values` `95ef320278d75d9aef9611f75c03d3f9e60a5ba8`: `bun test experiments/durable-follow-up/portable-pause.test.mjs` (18).
- `modules` `7bbbc1a32ce307c7878ab1c90f1985d358dae599`:
  `bun test experiments/durable-follow-up/linked-deferred-await.test.mjs experiments/durable-follow-up/linked-paired.test.mjs` (2).
- `wire` `5bb2e67201a446d303a8acd203538dbdb4620a6d`:
  `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (11).
- `typescript` `22a073d76278b62819b0b552cbbecf97f800db8c`:
  `INLINE_PROGRAM_FIXTURE_ROOT=/private/tmp/graphdl-rpc-spike.ysSQWC/primitives/experiments/inline-program bun test experiments/durable-follow-up/typescript*.test.mjs` (20).
- Ledger: `bun challenge-cycle-root.mjs /private/tmp/esm-scc-audit.1S7ZT4/modules`.

Integration pins earlier deferred-await/catch versions; it does not
exercise newer canonical SCC and shared completion helper together.

## Latest independently verified ring, operand and step-state gate

Detached audit worktrees in `/private/tmp/esm-ring-audit.4jlN3U/`:

- `values` `c669fb288858fbc3c9e218e0947844f61e3df1a1`: `bun test experiments/durable-follow-up/portable-pause.test.mjs` (20).
- `typescript` `422423e5a5010eb6daeec877f5f8850e15f1fdf5`: `INLINE_PROGRAM_FIXTURE_ROOT=/private/tmp/graphdl-rpc-spike.ysSQWC/primitives/experiments/inline-program bun test experiments/durable-follow-up/typescript*.test.mjs` (21).
- `wire` `d6963429965d317e4042b4bdfefaecd3e68f8753`: `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (12).
- `modules` `9fbc66da2d0b028d8982f0e83318ab77dbb00815`: `bun test experiments/durable-follow-up/linked-paired.test.mjs experiments/durable-follow-up/linked-ring.test.mjs` (2).
- `stepped` `bd52a1248d9cac3ae57e3cd49365b8784aaa32e2`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (2).
- Ledger: `node symbolic-machine-step.mjs`; `bun challenge-step-binding.mjs /private/tmp/esm-ring-audit.4jlN3U/stepped`.

Require an actual owner and job identity in the runtime host/API and check
it separately. The state artifact step check is only instruction-local,
not proof that a reply belongs to an authorized invocation.

### Detached reducer and emitted-artifact gate

Audit worktrees under `/private/tmp/esm-reducer-audit.gHBp6u/` (short ref
subdirectories). Use existing RPC worktree dependencies, Bun 1.3.4. From the
matching detached checkout, prefix each named test with
`bun test experiments/durable-follow-up/`:

- `981f1cbe07d8dde03c1ef309035c7055d4ff183d`: `linked-stepping.test.mjs` (2).
- `5d6ff42bb2c27b1c01654fd07500b6811c2b1893`: `portable-step-state.test.mjs` (3).
- `3b504cd4f670ca72f5a91fc62fa5861ad7f79063`: `portable-step-state.test.mjs` (4).
- `430637b7d9a608b69d77e1967909f414e646d33f`: `typescript-static-linker.test.mjs` (6).
- `b3a8552248949111b453579c91271f0a45938255`:
  `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` (13).

28 pass, 0 fail, split across independently pinned snapshots.

Joint owner-stepped Module→Function: detached `883df0d35cb1836d9f1dbd437dc2da0f183c2f15`
in the same audit root; run the same coexistence command as above (14 pass).

### Sequential helper / linked prefix gate

Detached at `/private/tmp/esm-prefix-audit.yN9Lig/`:
- `cebbc278d381a0deb9f1d72c88e0ddfec5632b4c` (`codex/portable-ecmascript-values`), `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (5).
- `3a74c95778adf5b3439318b96e04baa33505ac24` (`codex/esm-static-link-wave`), `bun test experiments/durable-follow-up/linked-stepping.test.mjs` (3).
- In ledger: `bun challenge-sequential-reject.mjs /tmp/esm-prefix-audit.yN9Lig/cebbc27` (one independent native control).

Joint witness/owner wire `38880115bd2d48b3e9b90b67ec2c25ef0f018251`
detached at `/tmp/esm-joint-audit.uDYyab/wire`: same coexistence command
(14 pass). For independent audit repeat after applying
`challenge-wire-prefix-order.patch` in a scratch detached checkout (14 pass).

### Bounded loop / ring checkpoint

Audit worktrees under `/tmp/esm-loop-audit.oe7Weh/` (short pin as directory):
- `0b23b7063621e060c389a7bf7692576bd5d213ee` and `262a7781b8e8d6207943c41c87acf88c29a903c2`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (7/9).
- `467a04832e3141dd07b7390327f80004331ae2ae`: same coexistence command (15); repeat with `challenge-wire-stale-rejection.patch` (15).
- `1b93e7e246aabf8a952ee12a761a4622baffee18`: `bun test experiments/durable-follow-up/{linked-ring,linked-stepping}.test.mjs` (5).

### Unlabeled pause control / chord counterexample

Detached audit under `/tmp/esm-control-audit.ycVlmA/`, short pin per directory:
- `bc71631fb27e8c92bf5d0905bea89f8e0ae9dcf2`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (10; 11 with ledger patch `challenge-loop-altered-path.patch`).
- `ae9b5e210ba694a63cdf60e608c7a5df4d839990`: same coexistence command (16).
- `0d91e523048ee4c4d90b2ce1213ae2ee5bb4b927`: `bun test experiments/durable-follow-up/linked-ring.test.mjs` (3).

Standalone SCC scheduler audit: detached
`1a1a0018f4c482d4fa954661816fa0c3531aa8f9` at
`/tmp/esm-reference-audit.XXFeBV`. Run
`bun test experiments/durable-follow-up/{reference-scc,linked-ring,linked-stepping}.test.mjs`
(8 pass); apply ledger patch `challenge-reference-scc-order.patch` and
rerun `reference-scc.test.mjs` (3 pass including independent control).

Paused loop cleanup detached `822446aa7ebae4422c2a4e3ce9068a20bc4357d2`
at `/tmp/esm-cleanup-audit.SUkaLP`:
`bun test experiments/durable-follow-up/portable-step-state.test.mjs`
(11 pass). Ledger: `node symbolic-cleanup-check.mjs` (16 original obligations
and 16 new loop-jump obligations).

Chord live-cell bridge `307348eb85c2815cf95064d9b048a1e1830deeed`:
detached `/tmp/esm-chord-audit.WgpIIY`;
`bun test experiments/durable-follow-up/{reference-scc,linked-ring,linked-stepping}.test.mjs`
(9 pass). With ledger `challenge-chord-live-port.patch`, rerun
`linked-ring.test.mjs` alone (4 pass). Mixed integration at audit time
remained `ae9b5e2`, so chord negotiation evidence is the dedicated RPC test.
Subsequently verified mixed integration `7dce3d8cf24df4375a771ca450a07d077b29dfc0`
at `/tmp/esm-chord-audit.WgpIIY-wire`, same coexistence command (20 pass).

### Chord replay / nested Values gate

Under `/tmp/esm-next-audit.yYtpFy/` (pin as subdirectory):
- `ea097d535b13d8983f994849b5edf3def78efe81`: `bun test experiments/durable-follow-up/{linked-ring,linked-stepping}.test.mjs` (7).
- `45ea7de874263062cea8e026cfc05b4b6ee0ed0d`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (12).
- `9d513e03cb0f79a630c4fb1f871c06b91311d55d`: same coexistence command (20); repeat with `challenge-chord-prefix-order.patch` (20).

### Nested depth and serial two-await chord

Detached under `/tmp/esm-two-await-audit.dwPYP0/` (pin as directory):
- `75c1008a04d274ca52b9bbb1bf8e25ace944382c`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (14).
- `16540bfc9845bd5b5faec89f1ad8e7b89b96b9f7`: same coexistence command (21).
- `35c24afbaa55ce1a61c8c8aaf972bc5ddf9a3d30`: `bun test experiments/durable-follow-up/{reference-scc,linked-ring,linked-stepping}.test.mjs` (10); rerun linked-ring only with `challenge-two-await-order.patch` (5).

### Parallel chord and lexical labels

Detached under `/tmp/esm-parallel-audit.Y7Gthz/` (short pin directories):
- `74bc0e7e4fdc781a4db9c64c655098825f1147e3`: `bun test experiments/durable-follow-up/{reference-scc,linked-ring,linked-stepping}.test.mjs` (11); linked-ring with `challenge-parallel-false-release.patch` (6).
- `016acc169580b98652f8ee2679f36779e2b4e16f`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (15).
- `19fe572cfb8e8c28e53b14b4c1f8e07a843b5de2`: same coexistence command (22; serial chord and labels, **not parallel chord**).

Mixed parallel/serial admission `bf9dbe85a9d10d8bd9763c182136e292df3235a8`:
detached `/tmp/esm-parallel-wire-audit.bp1mCE`, same coexistence command
(22 pass; also 22 pass with `challenge-parallel-wire-schedule.patch`).

Chord dispatch matrix `c0f8f2ce9d5633934b7cea69469ded81eec93801`, detached
at `/tmp/esm-matrix-audit.aupF2P`:
`bun test experiments/durable-follow-up/{linked-chord-matrix,linked-ring,linked-stepping}.test.mjs`
(10 pass). Apply `challenge-chord-matrix-reactions.patch` and rerun
`linked-chord-matrix.test.mjs` (1 pass).
Values `812f4880c286c867c74a90cb40d0592a22eb9505`: detached `/tmp/esm-matrix-values-audit`, `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (16 pass).

Common descriptor detached `b8fa3c84d8a23ca5b196ca595a2eb3c7a3f5e72d`
under `/tmp/esm-common-audit.pHIvow/b8fa3c84`:
`bun test experiments/durable-follow-up/{linked-capability,linked-chord-matrix,linked-ring,linked-stepping}.test.mjs`
(11 pass); apply `challenge-module-cross-family.patch`, rerun capability
test (1 pass). Under same audit root, `48adaf6db71efe4db9639f199cc8b38bd7cff1d4`
subdir `48adaf6`: same coexistence command (23).

### Helper arguments, common wire, two-chord module

Detached under `/tmp/esm-args-audit.eyhTuv/` (short pin directories):
- `c0986eefa3caffac222bcf709aebcf4e865a1de5`: `bun test experiments/durable-follow-up/typescript-function-port.test.mjs` (1).
- `8c56c6af6944b7bc9bca9380421dc2a53262f8f1`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (18; 19 with `challenge-helper-early-argument-rejection.patch`).
- `8025e7303b9dc31a18cfcc30963ad176ef38634e`: same coexistence command (24).
- `d9c4ac3f4fbdc8e4066771473131a6fe66539418`: `bun test experiments/durable-follow-up/{linked-ring,linked-capability}.test.mjs` (9).

Default and figure-eight gate (/tmp/esm-default-audit.rrb4f3, short pin directories):
- `67d416a9b758925ac92c4e42e10d597ae08f9f8e`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (20; 21 with `challenge-default-init-argument-reject.patch`).
- `b38b8a8d79e6d1630883c11197883e3b7d488da7`: same coexistence command (24).
- `23b7a4ed42697e3564b4f29aad72a2091e36b642`: `bun test experiments/durable-follow-up/{linked-ring,linked-capability}.test.mjs` (10).

Figure-eight/default wire `52864e541d544539d2a915eef957ab5f475368f5`:
detached `/tmp/esm-def-wire-audit.nL2I0L`, same coexistence command (24;
24 again with `challenge-default-wire-bitmap.patch`). Ledger command
`node symbolic-default-order.mjs` (6 abstract obligations).

Structural SCC and ordered parameter sources: detached under
`/tmp/esm-deps-audit.JAiDMQ/` (short pin directories):
- `2b6ee2eab0689ebd2f3e10dceb6dfc1267e0b2be`: `bun test experiments/durable-follow-up/{linked-ring,linked-capability}.test.mjs` (11).
- `6e7c1b0ef5a8dca469ccc8614a9a0e825c6b6830`: same coexistence command (25).
- `35abf8b21795360bd3d5bda3efeb75c2ea5bac39`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (21; 22 with `challenge-default-source-distinction.patch`).

Two-await + parameter TDZ detached under `/tmp/esm-tdz-audit.fVmujD/`:
- `dc0b6e51ebc0c82016ba19b4e1b5e152c9c88196`: `bun test experiments/durable-follow-up/{linked-ring,linked-capability}.test.mjs` (12).
- `dc6f36c2ad89fe5c129134931d14245af90b56c3`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (23; 24 with `challenge-tdz-cleanup-reject.patch`).
- `f8aa47d323b13575f86c07171592f7adfb35786e`: same coexistence command (25; structural two-await and dependent defaults).

Same-body sequential suspension and pure defaults; detached under
`/tmp/esm-resuspend-audit.Nqkine/` (short pin directories):
- `c97365ed15e13dc01d8b878d648f24f6b44a8372`: `bun test experiments/durable-follow-up/{linked-ring,linked-capability}.test.mjs` (13). Rerun linked ring with `challenge-skip-second-body-resume.patch` (12).
- `ae5691f720119abaf9ff842aaa4f80add43c0838`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (24).
- Wire remained at earlier `f8aa47d` at this gate.
Subsequent wire `d2a390a52a9c0ab8da31c7cc865c67182ac687d2` under the same audit root, same coexistence command (25 pass for mixed resuspension and conditional defaults).

Unified structural descriptor and bounded rest under `/tmp/esm-rest-audit.RPJcx5/`:
- `427ce08c074dd7d8d523aef19e46ef14aa7b4238`: `bun test experiments/durable-follow-up/{linked-ring,linked-capability}.test.mjs` (13).
- `2fd7c687aa65bf46f3ea26878e196612b844d003`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (26; 26 again with `challenge-rest-activation-substitution.patch`).
- Latest wire still `d2a390a` at this audit; it predates these pins.

Rest presence and non-FIFO controls under `/tmp/esm-presence-audit.cfYtnq/`:
- `1950bb4b2b506c399c4b7c1560c0d0afa849e855`: same coexistence command (25).
- `1cdb232b720e796bde46d83f9baf28373b5e0362`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (27; 27 also with `challenge-rest-hole-presence.patch`).
- `814114825be9b74febbf842b413d77347e9be4cc`: `bun test experiments/durable-follow-up/{linked-capability,linked-ring}.test.mjs` (14).

Occurrence delivery and dense spread,
detached under `/tmp/esm-occur-audit.f6X0yI/`:
- `ef04e3f67291ea84265009f47274de27f08f72a8`: same coexistence command (25).
- `33bf4e6040f1b70977ce557e2fe47127dc45ef47`: `bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs` (18).
- `9a9ce030e3f28d069bab68c40f6d541348848196`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (28, also 28 with `challenge-flattened-spread-arity.patch`).
- `a2c554d4471c6917d858dd0221290dd82a00f701`: same coexistence command (25).

Intrinsic settled-await detached under `/tmp/esm-intrinsic-audit.6QkwNO/`:
- `cb684befd11f24db27a62b8890b9fc7ef286cdd2`: `bun test experiments/durable-follow-up/portable-step-state.test.mjs` (30; 30 again with `challenge-intrinsic-host-history.patch`).
- `4bfb95ce83317597b5f960d72d87cdd6865e5926`: `bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs` (19).
- Mixed wire remained `a2c554d` when checked (earlier fixture replies/spread).

Base Promise wire and explicit then under /tmp/esm-then-audit.Mz1SF3/:
- cc1edef61ca57baadac0c7089faee04bfb5a9039: same coexistence command (26).
- c55eaab52ceab19071f7ccea74ee51dc00b4ddc3: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (20); rerun linked-ring with challenge-then-order.patch (16).
- 0cfce80b23bfb6529d6ad5ee6a607b0e77bdecc5: bun test experiments/durable-follow-up/portable-step-state.test.mjs (31).

Two-arm intrinsic recipe gate under /tmp/esm-branches-audit.RyZUCW/:
- 4caea3ffd4be92f34290e5e13fe70b2c0fa78fbc: same coexistence command (26).
- 5d4ed9df4c1f361d4f2fd5e08ef38b55520aad6b: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (21).
- 6512cc7e526cf17e515bd9499e183a6834329b26: bun test experiments/durable-follow-up/portable-step-state.test.mjs (32; 32 with challenge-intrinsic-dormant-recipe.patch).

### Durable local worktree recovery

Historical /tmp and /private/var/folders audit paths above may be pruned.
Recreate those detached worktrees by their exact pins, not the path names.
Ledger is now ~/projects/.esm-proof-audit/ledger on
codex/esm-proof-coverage-resume, descended from exact prior
87984c2c5438ad404ea7271433af3f63c93486e4. New audits use short-pin
subdirectories under ~/projects/.esm-proof-audit and the existing local
RPC dependency tree; no push/deploy.
- 3002b8a2281eb9ac942deebd6c00e3a11627a779: bun test experiments/durable-follow-up/portable-step-state.test.mjs (33; 33 with challenge-stale-owned-stage.patch).
- 9ebc2fd955c116cc2eefea09af322f44016badd2: same coexistence command (26).

Historical baseline restored solely from committed objects in detached
worktrees under ~/projects/.esm-proof-audit:
- RPC 571b9d1200daba67677bec423cc57422bcc75ebb at 571b9d1.
- Primitives bb8a779c056bcf100ac02ad636acb924cc0f44cb at bb8a779.
- From 571b9d1 run:
  INLINE_PROGRAM_FIXTURE_ROOT="$HOME/projects/.esm-proof-audit/bb8a779/experiments/inline-program" INLINE_PROGRAM_YAML="$HOME/.bun/install/cache/yaml@2.9.1@@@1/browser/dist/index.js" bun test experiments/durable-follow-up/{inline-graphdl,esm}.test.mjs
  (3 pass; uses installed YAML cache, no install or copied temp state).
- Module c68af0302c19537bd4c9247c6e55683ae211434c at c68af030:
  bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (22).

Bounded intrinsic N-stage gates, detached under ~/projects/.esm-proof-audit:
- cfa7418302a0aab91bdab98de97a67d6e79d16ad: same coexistence command (26).
- b5bd2ec9d703dceeb3b06e9b989bf7c878170f33: bun test experiments/durable-follow-up/portable-step-state.test.mjs (34; 34 with challenge-dormant-fifth-stage.patch).
- 4bd22b2ec109068665aeeadc392ea3f4cce0fb38 (subdir 4bd22b2e): bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (23).

Intrinsic adoption gate under ~/projects/.esm-proof-audit:
- f56e7e71895a3e900678f4c30b06346622a46c89: same coexistence command (26).
- 7c2684a5ee64f8ac92cb7743b27e2ac56df61300: bun test experiments/durable-follow-up/portable-step-state.test.mjs (35; 35 also with challenge-adoption-stale-job.patch).
- 42088502a23f1da2d86f5b74bf63d60f6137a641: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (24).

Adoption cohorts under ~/projects/.esm-proof-audit:
- 863f1258f3f45e29679cae38cf161fe76831d4da: same coexistence command (26).
- 7b9288eaca9a6416faed9977f4c087653a7236d8: bun test experiments/durable-follow-up/portable-step-state.test.mjs (36; 36 with challenge-adopted-rejection-kind.patch).

Rejected adoption and finally, under ~/projects/.esm-proof-audit:
- 294d4e6b1b0897e850c0ebe73ebe15d80a316959: same coexistence command (26).
- 0cafd35228f08f816d28b807fad67e13451d5b27: bun test experiments/durable-follow-up/{typescript-promise-adoption,typescript-function-port}.test.mjs (1 each in separate runs).
- b7504d80426ac10f20fcae414d7ee521ef990bfb: bun test experiments/durable-follow-up/portable-step-state.test.mjs (37; 37 with challenge-finally-scalar-substitution.patch).
- a9aa4b7c4320c63b93ee1e0aee27778c676992be: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (25).

Finally frontier under ~/projects/.esm-proof-audit:
- f45eb8c902c45c5e8d295e3dd37d6882da50710d: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (26).
- b4f1cffdec4a3ba19cb9ae84285dcedb67c85d7e: bun test experiments/durable-follow-up/portable-step-state.test.mjs (37, also 37 with challenge-finally-frontier-omission.patch).
- ad7ef15bfd36fb39104764a95d4ea77feefa9fe5: same coexistence command (27, terminal outcomes only for finally alignment).

Finally alignment and Promise.all gates under ~/projects/.esm-proof-audit:
- 0e5e9429cc56dfd7e3544e4f564d5332a1e7253c: same coexistence command (27).
- 6cd615490dc8bfb3cb04bdef28e8cfaf3a4bc89b: bun test experiments/durable-follow-up/portable-step-state.test.mjs (38; 38 with challenge-promise-all-winner.patch).
- c2c271da5a93cb8c9c23e070daa9c7d63a208ec0: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (27).

Aggregate all wire and local race, under ~/projects/.esm-proof-audit:
- ebb341fa9e2132fa4731f2e55bd9f758f4e83acf: same coexistence command (28).
- 68aefb5e8992ba30dd71b6cce15635aedac5a857: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (28).
- 9832d9cc19681aa49dcdc3a549c584da43c6d95a: bun test experiments/durable-follow-up/portable-step-state.test.mjs (39; 39 also with challenge-race-loser-substitution.patch).

Race wire and allSettled, under ~/projects/.esm-proof-audit:
- aea0015c8abb55b97f81631be68616ccc57a3e3a: same coexistence command (28).
- 3eca87adff6316071a56ac56a54a61eb34ff726d: bun test experiments/durable-follow-up/portable-step-state.test.mjs (40; 40 also with challenge-allsettled-other-record.patch).
- 995edafcbdaa4506c9e9073273ba8d74f70ccf8f: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (29).

allSettled wire and local any, detached under ~/projects/.esm-proof-audit:
- 2aac8c524af057fddcf851ec807cd144ab68b6d0: same coexistence command (28).
- 5e964a983133594caaf18c2d909bac48580cc7bf: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (30).
- fb017c24ab1eeea66d036fefe73fdb4672b46db0: bun test experiments/durable-follow-up/portable-step-state.test.mjs (41; 41 also with challenge-any-premature-aggregate.patch).
Subsequent 96fae9486e2209c1bf4a853aa7e0da6a73c27b6e under same audit root: same coexistence command (28; includes bounded any).

Shared aggregate reducer under ~/projects/.esm-proof-audit:
- 3aca490882a660077ec32f6260d4f377629b34dd: bun test experiments/durable-follow-up/{settled-aggregate,linked-ring,linked-capability,reference-scc}.test.mjs (31).
- 1b54851ddac7a57e357099f7305a9153c4a968c6: bun test experiments/durable-follow-up/portable-step-state.test.mjs (43).
- From ledger: bun challenge-aggregate-native-alt.mjs ~/projects/.esm-proof-audit/{3aca490,1b54851} (28 cases).

Shared aggregate mixed wire 723dac58e76142f97d4db4ae42864d9aea56cb47,
detached under ~/projects/.esm-proof-audit/723dac5: same coexistence
command (28; 28 also with challenge-wire-aggregate-domain.patch).

Pending race lifetimes under ~/projects/.esm-proof-audit:
- 64f17aaa4d02529554af8b838c9daf771fbc865c: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (32).
- 1222a8168b6da2539d6ee2f6565a0d839ca53a4a and 2e1444f8e3b3968ad728f363ed34b3abb6709661: bun test experiments/durable-follow-up/portable-step-state.test.mjs (44/45; 45 at 2e1444f with challenge-detached-second-winner.patch).
- cfc21a0c64fca0690a7208ceab5419923194def8: same coexistence command (29).

Terminal race audit wire and pending any under ~/projects/.esm-proof-audit:
- 61bc52f550174a48cd83e05b2dd073a33a9d41ea: same coexistence command (29).
- 6c201fb391a4928100c69bab7effc6bb36b45025: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (33).
- ac4ca50d920ebea5438a0d491708350765a8546d: bun test experiments/durable-follow-up/portable-step-state.test.mjs (46; 46 with challenge-pending-any-arrival-errors.patch).

Pending any wire and pending all local under ~/projects/.esm-proof-audit:
- 9d60d84e6eaaaffbf4e79e1912f39bbccb2fe0c2: same coexistence command (29).
- c3d39cfe9cb861a8561546ce4b3e97440e3fdd0c: bun test experiments/durable-follow-up/portable-step-state.test.mjs (47; 47 again with challenge-pending-all-wrong-slot.patch).
- 6dee48b20133f35f6ddb11dcaeaf4cfdcfac085e: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (34).

Pending all and allSettled under ~/projects/.esm-proof-audit:
- f2a0105981a5c6f49686402fdb06dd64d5abcf68: same coexistence command (29).
- 30ca42ae20645f5a83dc7b7edc1228900b5211e9: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (35).
- a0f71cb0691f6c16fc8284c09f7d0b0bfa0e32da: bun test experiments/durable-follow-up/portable-step-state.test.mjs (48; 48 again with challenge-pending-allsettled-status-slot.patch).
- 5ad0c12b6f56159a4d29a67ce529f8ad9863404c: same coexistence command (29).

Shared pending state and bounded count under ~/projects/.esm-proof-audit:
- 83ca633eaa4b8b572ebb610e4b8989e859508a49: same coexistence command (29; 29 also with challenge-pending-prefix-domain.patch).
- 56d16e7054d6224a5ff7b555509eda8e15fc31fe: bun test experiments/durable-follow-up/portable-step-state.test.mjs (49).
- 5d585ee16b031aa20c680173599643993eabca47: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc,settled-aggregate}.test.mjs (38).

Bounded-count Function and Module recheck:
- caeecc9e5706bd10c7b2dc3485b305871b638ccd at ~/projects/.esm-proof-audit/caeecc9: bun test experiments/durable-follow-up/portable-step-state.test.mjs (50; 50 again with challenge-pending-three-skipped-input.patch).
- Module 5d585ee16b031aa20c680173599643993eabca47: exact four suites above rerun (38).

Bounded-count wire and sequential Function under ~/projects/.esm-proof-audit:
- aa0942f48f78006d55e6e440906b2a661361038f: same coexistence command (29).
- 5bc46a5f1b8a52d753fbb7aa2227562a121daba4: bun test experiments/durable-follow-up/portable-step-state.test.mjs (51; 51 also with challenge-sequential-pending-history.patch).

Sequential Module and Values wire, under ~/projects/.esm-proof-audit:
- 22b941bf472d2391202be982c1b9757ebcc7e586: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (37; linked-ring 32 with challenge-sequential-old-loser-group.patch).
- 159f6694ab4628d2e6fc9f8c62bcd93f9878800f: same coexistence command (29).

Sequential combined and overlapping Values, under ~/projects/.esm-proof-audit:
- c0ca0ebb4a7cb746ac348f6067cfcd52ba785823: same coexistence command (29).
- 9d3b770f3db52bdefe213ae6bde9d2a37ba72f7c: bun test experiments/durable-follow-up/portable-step-state.test.mjs (52; 52 again with challenge-overlap-future-substitution.patch).

Overlap under ~/projects/.esm-proof-audit:
- e8a1e3d644e9f133978380170e61aeeeafee2fdb: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (38; linked-ring 33 with challenge-module-overlap-early-late-resume.patch).
- ab283d8196af6f4251adace50b87b1d5e0f9144e and 603f779e4d80906066667b539e82ec0914d9c579: same coexistence command (29 each, Values-only then combined overlap).

Supervised early overlap rejection under ~/projects/.esm-proof-audit:
- cd64c3b3bc16e5ce8f6e6069929a21fcd0fbe355: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (39); also node --unhandled-rejections=strict --max-old-space-size=32 experiments/durable-follow-up/ring-esm-fixtures/native-pending-groups-rejection.mjs.
- f2018c6636ff41c1de0b47b16f45ab39491e9858: bun test experiments/durable-follow-up/portable-step-state.test.mjs (53, also 53 with challenge-overlap-rejection-reason.patch).

Supervised overlap wire and bounded heap under ~/projects/.esm-proof-audit:
- b1842407b1be1337476d2b2a543713b540eab5a0: same coexistence command (29).
- 5010113f5c7c0f20117f1540af831f803981d6df: bun test experiments/durable-follow-up/portable-step-state.test.mjs (54; 54 with challenge-heap-split-alias.patch).

Heap checkpoints under ~/projects/.esm-proof-audit:
- 49bd02237be140b368a2fc7a98ebc94b87b14830: same coexistence command (30).
- 4855f428f01e22397b45b9411c42fb0b72fb7240: bun test experiments/durable-follow-up/portable-step-state.test.mjs (55; 55 again with challenge-heap-equal-valued-retarget.patch).

Awaited cell binding and heap wire under ~/projects/.esm-proof-audit:
- b89e15a510b6f4404e81063335a19ac9e6c01c4c: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (40; linked-ring 35 with challenge-await-binding-early-write.patch).
- 7837993b07b7a2a7efab4848a524c0243e5c7393 and 71d1e6605bfb1cf505695b29f66984873ec9cd18: same coexistence command (31 each, two-object then awaited-binding mixed).

Awaited chain and cyclic heap under ~/projects/.esm-proof-audit:
- 89eaba44dcc40416b6b94c57727155de4c9c85b5: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (41).
- 0bd76ce2d138c2dbbe2e9b0654b78b2422fdd59b: bun test experiments/durable-follow-up/portable-step-state.test.mjs (56; 56 with challenge-heap-cycle-renaming.patch).
- 7a6075a851e70d2cca6bafbfabb1a4d45fd6280b: same coexistence command (32).
Subsequent ce3e5d79a8c0dfbe45f0d7d1608f0de51f774d27 under same root: same coexistence command (32).

Computed target and adopted binding under ~/projects/.esm-proof-audit:
- b11a484f909f16a849a0ac45f1564f57ad95b52e: bun test experiments/durable-follow-up/portable-step-state.test.mjs (57).
- 1dba5de5b1636961b611fdd1c782549a4a042616: same coexistence command (33; 33 with challenge-heap-prekey-operand.patch).
- 9ef6c704ada9d724b0d2e66611cfd69e1e6148b7: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (42).

Adopted binding/computed heap wire and presence under ~/projects/.esm-proof-audit:
- 7a2c1395e420139ebd73e1aab12f5db2be61c749: same coexistence command (34).
- eb58dd0a5f9b23d914618027bfb0206f98c27d08: bun test experiments/durable-follow-up/portable-step-state.test.mjs (58; 59 with challenge-heap-premature-absence.patch).

Aggregate projection/recreation under ~/projects/.esm-proof-audit:
- a3443ffe23c497f89c90b26d82e0da96a9f2c8bd: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (43).
- 09d4c6707cfd0d81f8ee1d7ad1d4a10f8d22115e: bun test experiments/durable-follow-up/portable-step-state.test.mjs (59; 59 with challenge-heap-remove-recreated-field.patch).
- 16b5cba78aae29d596cced40ce6273467021a012: same coexistence command (35).

Array hole and allSettled field projection under ~/projects/.esm-proof-audit:
- 07463631c55d0694f4457a1c6b602b739d4191f7: bun test experiments/durable-follow-up/portable-step-state.test.mjs (60; 60 with challenge-array-hole-index.patch).
- d8eea06d47ea54e744dc6399afdcc344ccd9ce4a: same coexistence command (36).
- 7e240168f9e0bba98b141cd054e20d08dfb2b92d: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (43).
Subsequent 8ed4cb963e3ba2e4efed9b0ad797f2ea5549b63b under same audit root: same coexistence command (36).

Truncate/regrow and Module string port under ~/projects/.esm-proof-audit:
- 0743814c165b3c2f26dbd2c5dea84159618e7fdd: bun test experiments/durable-follow-up/portable-step-state.test.mjs (61; 61 with challenge-regrown-tail-null.patch).
- 4a0c1d4016d1bbbce89cc6848e96afcdf78e3a3c: same coexistence command (37).
- 05fff5b577fc7ea9288289eba48a9f3a00bb911a: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (43).

Typed string port and dynamic length under ~/projects/.esm-proof-audit:
- e99685b65cb8d741f83b0514ce494ea75efcd860: same coexistence command (37).
- a4fb8964549d913922055a50f0025186be263f90: bun test experiments/durable-follow-up/portable-step-state.test.mjs (62; 62 with challenge-length-cap-after-await.patch).

Boolean conversion and typed routing under ~/projects/.esm-proof-audit:
- e50d056f2fca538c3be7c699af69bfb93b1342f1: bun test experiments/durable-follow-up/portable-step-state.test.mjs (63; 63 with challenge-boolean-length-rhs-reject.patch).
- 167f00c392b327ab2da0432fc0e726457f2dac7a and fa820d2adc93a53a9436ea5b35b76eaf5e5d757e: same coexistence command (37 each).

Versioned raw Boolean and null lifecycle under ~/projects/.esm-proof-audit:
- a31896ad95acd3faee8f675504102b8dd2972b11: same coexistence command (37).
- 518c027c1e8054bdc993b2614602c04375daca71 (directory 518c027): bun test experiments/durable-follow-up/portable-step-state.test.mjs (64; 64 with challenge-bool-assignment-numeric-substitution.patch).
- bd86e43c94317570227450e6efcf607466954784: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (44).

Nullable scalar and canonical length strings under ~/projects/.esm-proof-audit:
- db6d7a9868fd801fdc068aa21c13172d99893532: same coexistence command (38).
- cdfa4cac908bde99d2c2caf89741e8c72e936882: bun test experiments/durable-follow-up/portable-step-state.test.mjs (66, also 66 with challenge-null-omitted-reply.patch).
- d1d139d5a11bf74d82b6eeb44521d02ce8dde2f4: same Values command (65).

Cyclic re-export static baseline e6c7d898e8349379a726be7034b86d4d8017cd07,
detached ~/projects/.esm-proof-audit/e6c7d898:
bun test experiments/durable-follow-up/reexport-esm.test.mjs (2; 3 with
challenge-reexport-unique-star-no-fallback.patch).

Finite linker model: node checked-bounded-export-precedence.mjs from the
durable ledger experiments/inline-program directory. No Lean/Lake, Coq, or
Z3 executable found on PATH or Lean shims; no dependency install.

Canonical synchronous open SCC 9acd0a4b9825b4b4f2a5375146206659695de3a4,
detached ~/projects/.esm-proof-audit/9acd0a4b:
bun test experiments/durable-follow-up/{reexport-esm,linked-capability,linked-ring,linked-stepping}.test.mjs
(45; reexport-esm alone 2 with challenge-sync-open-cycle-root.patch).

Type-only cycle b4cc538e3de352c5d3e2c18e19fa592dfa82d555,
detached ~/projects/.esm-proof-audit/b4cc538e:
INLINE_PROGRAM_FIXTURE_ROOT="$HOME/projects/.esm-proof-audit/bb8a779/experiments/inline-program" bun test experiments/durable-follow-up/{typescript-frontend,typescript-static-linker}.test.mjs
(22; linker alone 7 with challenge-erased-type-module-diagnostic.patch).
Pinned linker object 929d8174ded22f919832c1468a6b0929e9b9bdbb.

Canonical one-await open SCC fafecf5851ce6b1e31b74eef483887f07cf4eda9:
detached ~/projects/.esm-proof-audit/fafecf58.
bun test experiments/durable-follow-up/{linked-ring,linked-capability,linked-stepping,reference-scc,reexport-esm}.test.mjs
(50; linked-ring 40 with challenge-async-open-parent-wait.patch).

Typed nullish and two-await open SCC under ~/projects/.esm-proof-audit:
- 13f8dce182777e13349569774e90c6bd6203ed78: bun test experiments/durable-follow-up/typescript-nullish-port.test.mjs (1).
- 363bc7f501417be9210598a87367509ab5389355: bun test experiments/durable-follow-up/portable-step-state.test.mjs (67).
- f4c7462fa7c26d60d6616ff8505c3291bcee2851: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (46; linked-ring 41 with challenge-open-scc-second-owner.patch).

Open SCC wire and independent sibling local under ~/projects/.esm-proof-audit:
- 9ab5941cfecd89c73bc1839487d55b8eb82c9548: same coexistence command (39).
- 7121ee9ef4bbebf4f9a8b6783b87223ad6cd7d82: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (47; linked-ring 42 with challenge-open-sibling-initial-queue.patch).

Concurrent sibling wire and optional ports under ~/projects/.esm-proof-audit:
- 93c1589fd8fe77e77a7f2893a37f04814c3c8dc6: same coexistence command (39; 39 with challenge-sibling-valid-reader-wrong-plan.patch).
- c85476de2e528a6ba14392c1269e9ad72ccd85c6: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (1).
- fb3094c0d47500f63a72d606c9819c6e86fbfa70: bun test experiments/durable-follow-up/portable-step-state.test.mjs (69).

Short-circuit continuation abstract model: ShortCircuitContinuation.md.
Run node bounded-continuation-native.mjs (60) and
node symbolic-short-circuit.mjs (27). Tool inventory located /usr/bin/swift
but no Lean/Lake, Coq/Rocq, Agda, Isabelle, Idris, ACL2, OCaml, Z3 or cvc5
on PATH; no identified theorem kernel in local toolchain directories.

Open DAG and grouped optional access under ~/projects/.esm-proof-audit:
- 9f27400f477d6a5d4b636bb93bd3be7a16ff8d5a: same coexistence command (39).
- 40039d493aa57c308cc607ef705239e1e8be17c0: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (48).
- 24151ca1a01bc79b543066ae111cbef2bbf6f4c4: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (3).
- db309929a835d9b7e1ee9f1090b2070a39bb83e1: bun test experiments/durable-follow-up/portable-step-state.test.mjs (70; 70 also with challenge-optional-error-tag.patch).

Dependent open DAG and typed paused completion override (same detached-worktree root):
- 08ccb0ce5bae1f96c2d50faa89f88d9e36f4ee46: same Cap’n Web coexistence command (39).
- 691780897854fe66513277488e211671c1ed2946: bun test experiments/durable-follow-up/{linked-ring,linked-capability,reference-scc}.test.mjs (49).
- 56690a8074732b776453b77076a85e3641647c0c: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (4).
- 3bc00dc80c9bfb6409c88ce2be64fc21512ab053: bun test experiments/durable-follow-up/portable-step-state.test.mjs (71; also 71 with challenge-loop-completion-kind.patch applied).

Bounded escaped closure environment audit:
- f796adcd2fbbb5619bfda7651669348b8e3f9c9b: bun test experiments/durable-follow-up/portable-step-state.test.mjs (72, pristine and with challenge-closure-aligned-adjacent.patch).
- e42310972f46c8bf812295180915aecbfc770ad4: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (5).

Caught dynamic import and bounded for-let gates (detached worktree root unchanged):
- e21a0d99786ae65dff294861abb4ab3cb18f183a: same coexistence command (40).
- 10133956d193fc06e665cda63b4d27573034eda4: bun test experiments/durable-follow-up/linked-dynamic.test.mjs (2).
- 4c5b3f1fd2a611c0d35f0c81b4f2ceaaae163fb3: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (6).
- d09dfef8b83a28355ab8b138564d056277503e5f: bun test experiments/durable-follow-up/portable-step-state.test.mjs (73, also 73 with challenge-iteration-owner-order.patch).

Joined import and optional direct call detached gates:
- aeb05c2430437d15b90f09a47ba4325b6d2b1a32: same coexistence command (40).
- 14bc4ffcf1e29afbe8aaa75e4c4d94277bd1943d: bun test experiments/durable-follow-up/linked-dynamic.test.mjs (3, also with challenge-joined-request-state.patch).
- 71f99e039ceadecdcbf132d0ed7311908f214a85: bun test experiments/durable-follow-up/portable-step-state.test.mjs (74, also with challenge-optional-argument-reject.patch).

Independent importer ownership and member receiver gates (detached):
- f4574ff32044cf3fbeaa56065f24c7d05a93dc5b: bun test experiments/durable-follow-up/linked-dynamic.test.mjs (4, also 4 with challenge-importer-cell-order.patch).
- 50184a813abd175bc1f355e8a3a6bccad7da4e1d: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (8).
- 6b17ea31ec32470712ea56b94d5e1592eaf363e7: bun test experiments/durable-follow-up/portable-step-state.test.mjs (75).

Scoped lexical and namespace reflection gates (detached):
- 93d3261db3ca5ffbab210a5b249787d1b13d0ddc: bun test experiments/durable-follow-up/namespace-esm.test.mjs (2, also 2 with challenge-namespace-explicit-over-star.patch).
- 86cd1ca06d44b79129e71dacdcb0fa3448370d72: bun test experiments/durable-follow-up/portable-step-state.test.mjs (76).

Logical metadata, namespace mixed wire and ordered destructuring gates (detached):
- 9cd28f7f710a47dd1f0109c83e26ba53a84ce22d: bun test experiments/durable-follow-up/import-meta.test.mjs (1, also with challenge-import-meta-sibling-url.patch).
- 58756a409a5dcc91a0b1da252b16e5f7e732ab5f: same coexistence command (41).
- 915f7575f9058ba4694aefc4075e5c71d6031043: bun test experiments/durable-follow-up/portable-step-state.test.mjs (77).

JSON attributes / scoped object rest detached gates:
- 9994e3ad4f2aeee207a3509aa7151bd2531d283d: bun test experiments/durable-follow-up/json-import.test.mjs (1, with challenge-json-missing-tag.patch).
- d82b5510950d9e88109c4e94c6e7b3edff9b1170: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (11).
- 4dcf50ac32993586565f3865838ecd7270689ec7: bun test experiments/durable-follow-up/portable-step-state.test.mjs (78, with challenge-rest-recopy.patch).

Canonical JSON provider, mixed wire and array iterator detached gates:
- 5bb0b10034595e3f37e29490ec351cde57b623f2: bun test experiments/durable-follow-up/json-import.test.mjs (1, also with challenge-canonical-json-provider.patch).
- 158a942dc5c7d48ec48aafa1454f78577656f47f: same coexistence command (42).
- c2e26d9d41c78adcdf862613ee9e7d2f0ec0d3ba: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (12).
- c079c0efcd0eca874b7bbf47be8883c27f9ee485: bun test experiments/durable-follow-up/portable-step-state.test.mjs (79).

Receiver registration, earlier mixed policy, and array rest gates (detached):
- 88f14773c373ab640f5ddfc44df057554fe1a1a4: same coexistence command (42 with challenge-registration-structural.patch).
- 7f92984f7ea57ad19481d9e2472bd5f6019de989: same coexistence command (42).
- 8588a6cb1825815e9dd64f2b8dcdf245a56e539b: bun test experiments/durable-follow-up/portable-step-state.test.mjs (80).

IteratorClose and separate typed array rest detached gates:
- e1cdff16e729301204bbdd8f871e3e4b3507abfc: bun test experiments/durable-follow-up/portable-step-state.test.mjs (81 baseline and with challenge-iterator-exhausted-abrupt.patch).
- 3f7b5cb8f23038d81d3f796ae05b68383ac1d1a4: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (13).

Blocked dynamic wait and typed IteratorClose detached gates:
- 2208d24c6153705be1ebf01a5cb5538aca2bb726: same coexistence command (43).
- a77a39b2560d4d62494bb16980fed48bf5c84b25: bun test experiments/durable-follow-up/linked-dynamic.test.mjs (5 with challenge-wait-cycle-rotation.patch).
- 458c7485fd7df124f714cb21c56b829aed62c05d: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (14).

Formal artifact (ledger): ShortCircuitEffects.lean, candidate only.
No executable Lean located. With an authorized existing Lean 4 installation:
run lean ShortCircuitEffects.lean, then run on a scratch copy ending in
`#print axioms ShortCircuitEffects.preserve`; do not infer production proof.
Verified existing finite evidence independently with
`node bounded-continuation-native.mjs` (60) and
`node symbolic-short-circuit.mjs` (27 + three mutant rejections).

Default function instantiation and bounded for-of detached gates:
- c09305ae8caa5a81d7bc9d20a0d28ad463c42a15: same coexistence command (44).
- 0b06a3defac5b8197447e8eb70785041671a14ed: bun test experiments/durable-follow-up/default-callable.test.mjs (1 with challenge-default-name.patch).
- c58ed3f84d384a1cbd17c604f26924958988c3ee: bun test experiments/durable-follow-up/portable-step-state.test.mjs (82 baseline and with challenge-for-of-rejection.patch).

Canonical default hoisting and generator detached gates:
- 926509005f87eeceab751645ff885750c9f57ba7: same coexistence command (44).
- 43b7d6600f20540cef134a725ba9fe908efa12e3: bun test experiments/durable-follow-up/default-callable.test.mjs (1).
- 27cbfcbb391c3e008c960486e16da7ca480d9139: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (1).
- aedacc78ddcb308fe03529de751cd3d0146d16e6: bun test experiments/durable-follow-up/portable-generator.test.mjs (2 with challenge-generator-entry-status.patch).

Owned generator caught throw detached gates:
- a737f92d29c361c71b29c8096d80dcbea974e4f1: bun test experiments/durable-follow-up/portable-generator.test.mjs (3 baseline and with challenge-generator-caught-cell-swap.patch).
- 37d145f7cc1950d5463ee5b17189fd8eccf70480: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (2).

Owned generator wire and live module callable detached gates:
- 25bb66be3b7f4bcafa2ea6b762d34a826b1b8290: same coexistence command (45 with challenge-generator-foreign-terminal-ticket.patch).
- a6e0742fe127bdfc70c31d547ef9e2af12f4c738: bun test experiments/durable-follow-up/default-callable.test.mjs (1 with challenge-callable-rebind-heldout.patch).

Canonical namespace and delegated generator detached gates:
- c19c768be4cf8bc3727b34c0370dca017d8377da: same coexistence command (46).
- 161f7422e3274a80456ee9148ddcf6535b1aa588: bun test experiments/durable-follow-up/exported-namespace.test.mjs (1).
- 823c85ff9d2ade41f123a6f5b7c46b50e088171f: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (3).
- 6fb908b5e9653b2cd0eedebc244654c8ff388f3d: bun test experiments/durable-follow-up/portable-generator.test.mjs (5 with challenge-delegate-real-pending-frame.patch).

Delegated throw and mixed-wire detached gates:
- e504b19bbc9ad1fd8475c7323b14fe415bfb80f6: same coexistence command (46 with challenge-delegated-wire-sibling-frame.patch).
- 485671cf9c14d53cac5cba748328ab03ac923d5c: bun test experiments/durable-follow-up/portable-generator.test.mjs (6 with challenge-delegated-other-catch.patch).
- 63a76bd56d48846e631e34e3cbe945a6b7e66d65: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (4).

Async generator request queue and quoted export detached gates:
- f17063d6b33cdf0169decb2474d2e80f9b8c79c2: bun test experiments/durable-follow-up/portable-async-generator.test.mjs (1 with challenge-async-generator-alternate-queued-request.patch).
- 08a4772018de295423a1ee6d08305bf25df84821: same coexistence command (47).
- aaee9bc1ff8510a73393dcc319fa0f0cc42c146c: bun test experiments/durable-follow-up/quoted-export.test.mjs (1).

Owned asynchronous generator typed and wire detached gates:
- c813be74c0d59893dcd3af5650c2c217fe27db7f: same coexistence command (48 with challenge-async-generator-right-before-release.patch).
- f17063d6b33cdf0169decb2474d2e80f9b8c79c2: bun test experiments/durable-follow-up/portable-async-generator.test.mjs (1 pristine).
- 4d29e3d2a097bbf19d858652610646a926c1584e: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (5).

Unicode names and async-generator rejection/return detached gates:
- 62182c7c618909797d5b37beeec2564bc26f8908: same coexistence command (49).
- 4b038cc5043d8150f4e3d4c36dbe02e958d1e230: bun test experiments/durable-follow-up/quoted-export.test.mjs (2 with challenge-unicode-native-integer.patch).
- 45a4e49cc896925b9f35eea4c17956053b073eeb: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (6).
- 2321a22a30e4c8d4951cc0bb6ab9157bdf7cb6c9: bun test experiments/durable-follow-up/portable-async-generator.test.mjs (3 with challenge-async-generator-early-cleanup.patch).

Composed namespace/callable and async catch owner detached gates:
- 43250d431a3310e297c1f8ea8dde58966892d94b: same coexistence command (50).
- 3e79c79f4a425496b6138fe37ef32bdf9612e086: bun test experiments/durable-follow-up/namespace-callable.test.mjs (1).
- a3d8aeea7f108f9f112659f762ca8b88c4afe858: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (7).
- 41000d5edf0738e475dbe52f83bbec317d430d34: bun test experiments/durable-follow-up/portable-async-generator.test.mjs (4 with challenge-async-catch-same-reason-owner.patch).

Async namespace, for-await, and async catch wire detached gates:
- c585185c92715fc95098d2607d87bc1188ae4122: bun test experiments/durable-follow-up/namespace-async.test.mjs (1 with challenge-namespace-async-eager-real-value.patch).
- 1a1fd1623fba82ce0f152f50e3731a3aaae8cea2: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (8).
- 19f646e931d1ee2f6ca267335d9d383e1f3af82e: bun test experiments/durable-follow-up/portable-for-await.test.mjs (1).
- da0e3e68e0f3eab628e22ff822ac820ea777329b: same coexistence command (51).

Async namespace fanout and abrupt close detached gates:
- a6bd5625de845640a7f87a324e28a32867c1dec3: bun test experiments/durable-follow-up/namespace-async.test.mjs (2 with challenge-namespace-fanout-init-order.patch).
- b919015ce22bd9fc357270f7de496c38e84ad300: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (9).
- a7964c29f76e5791d9ab5af28a3b1ed26e17883b: bun test experiments/durable-follow-up/portable-for-await.test.mjs (2).

Scoped for-await wire gate: 2d1ecd95d9a1a6d455bbd0515edba439abfcb3f7, same coexistence command (53 with challenge-for-await-cross-close-owner.patch).

Common namespace descriptor and initial bounded class detached gates:
- 09b635980425a0ca64568f715381bc7b68a4ecfd: same coexistence command (54).
- c0c7e0a35f3faee7ed6fa1d6dfb2c57413552244: bun test experiments/durable-follow-up/namespace-async.test.mjs (3 with challenge-namespace-same-type-foreign-producer.patch).
- 2711f37f1cc9a4813e49e32813a4d9260a861f20: bun test experiments/durable-follow-up/portable-class.test.mjs (1).

Base/derived typed class and base wire detached gates:
- 5c907cf0f3941a45d02ae00c83b39625d9523bd5: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (10).
- 376f6edeb42a2648f2a745d4fccc03dba2971128: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (11).
- 2c939c025a34c008722c03cda02583d2c9f45e50: bun test experiments/durable-follow-up/portable-class.test.mjs (2 with challenge-derived-super-shift.patch).
- deac93bc799ce3f2888a831ec71fc083d2e3961f: same coexistence command (55, base only).

Parallel namespace, private classes, earlier derived wire detached gates:
- d33c1ab6e91e9308abdf54a8f6430b75f0bd6322: bun test experiments/durable-follow-up/namespace-async.test.mjs (4 with challenge-namespace-await-postreject-owner.patch).
- 05a64b95181eea7f4089a8a5606d9a390260a419: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (12).
- 1e9952762d53609ef82bbdac484c3f739cab9eb7: bun test experiments/durable-follow-up/portable-class.test.mjs (3).
- be2662512b6b0dd9ae87a70f2a25fec17efcd7e6: same coexistence command (55, derived class wire, no private claim).

Private brand and parallel namespace mixed wire detached gates:
- 28d428be5f292de1cd0f1c3ae884eab60606e8d1: same coexistence command (56 with challenge-brand-valid-alternate.patch).
- 35d3cc136c7165c6be09e22c793f6afaed359d3d: same coexistence command (56 with challenge-namespace-reverse-foreign-ticket.patch).

Dependent namespace, inherited private slots, and preceding super wire detached gates:
- 12f9e2456204818cfe368405fe7958b38519219d: bun test experiments/durable-follow-up/namespace-async.test.mjs (5).
- 35a91e60e7fdd4eff7fb3211e97b5081ea9ac26a: bun test experiments/durable-follow-up/portable-class.test.mjs (5 with challenge-inherited-private-equal-values.patch).
- fcbb2a743ea55b37d1528ef1428312dbdc457462: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (14).
- 77328d6d16845bdf47454992a79ba57c0e6984ba: same coexistence command (56; prior super receiver wire).

Inherited class wire, dependent namespace wire, and static class detached gates:
- 9528b418ca4777e42651bfd5a2732b1c72102a3e: same coexistence command (56 with challenge-inherited-equal-artifact-wire.patch).
- 64627601e13d49ce6831023e44e628fa4c6f0367: same coexistence command (56).
- 4fd9f867be62a138a88b0bbb21189082e1c53046: bun test experiments/durable-follow-up/portable-class.test.mjs (6).

Static class wire, composed host JSON, and bounded numeric detached gates:
- 8547791e1a21ba0862128d8f0412b73b5265a10f: same coexistence command (56).
- 52176e2c06ee98ad33c2b4fc34e322ee771d5e0e: bun test experiments/durable-follow-up/namespace-async.test.mjs (6).
- a6c4f486e3066d647632ed8b8c1a998b3281aa74: bun test experiments/durable-follow-up/portable-numeric.test.mjs (2 with challenge-generated-negative-zero-roundtrip.patch).
- 0a8741f2bd695bb0d218e52d5b305c9fb18553eb: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (16).

Actual numeric wire detached gate: e0774583f718ffbc9c08ddb96e430a854412a34e, same coexistence command (57 with challenge-wire-opposite-zero-registration.patch).

Source mapping, transitive JSON wire and numeric v2 detached gates:
- b05b8b7d37169eee56dc3f5f77ef5daf5c48d465: bun test experiments/durable-follow-up/linked-source-manifest.test.mjs (1 with challenge-source-site-real-foreign-span.patch).
- 991fee5e32dc88acc5245c762741257fea7e32e8: same coexistence command (58).
- 4dd0ef64c321ea231eadd1795950b94d99772b57: bun test experiments/durable-follow-up/portable-numeric.test.mjs (4).
- be34f87a8c34ee69fbf424ad629d172c3c14a18a: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (17).

Primitive v2 wire and Symbol local/typed detached gates:
- 4f0e6827d1e37f8de0ed258ac3d7c7da27518f55: same coexistence command (58 with challenge-wire-hex-mixed-primitive.patch).
- f4a91fa46a75bc393d952ed260777ac9bdc783fe: bun test experiments/durable-follow-up/portable-symbol.test.mjs (1 with challenge-symbol-empty-key.patch).
- 1b4931e9399bf48ea131567ded89da6c1b746921: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (18).

Symbol wire, source evidence boundary, and literal callable graph detached gates:
- ebafb4ef805ca8435dd0aaf5052712e3e2567f88: same coexistence command (60 with challenge-symbol-equal-outcome-registration.patch).
- dd604a73b95ee72a7be297c3551197dc8714854b: same coexistence command (59 with challenge-shifted-evidence-not-authority.patch).
- 585bbb69bf1b6c74a45bb13c3fb7fc4d0c1d94ba: bun test experiments/durable-follow-up/{linked-namespace-callable,linked-source-manifest}.test.mjs (2).

Lexical callable capture and mixed registered wire detached gates:
- ec78a827312b05c5518fe3b69dcfe8da0fc48bed: bun test experiments/durable-follow-up/lexical-callable.test.mjs (1 with challenge-lexical-equal-capture-cross.patch).
- 6769a40635fca0b7c0dccefe8cfeab1c1e2e7af3: same coexistence command (61).

Canonical parameter factory detached gates:
- f19fae0653a40b396fd2c180d1738ced105c66b1: same coexistence command (62 with challenge-factory-equal-capture-alias-registration.patch).
- 0d1df6b8c5a903de870fb0e1ebfb3858cf78674e: bun test experiments/durable-follow-up/lexical-callable.test.mjs (3).

Mutable closure factory and initial RegExp detached gates:
- f9480f3de5581070672e5e0762373151744933b4: same coexistence command (63 with challenge-mutable-factory-equal-reorder.patch).
- c8c5b40f750dddd324bfc59279402fa9584b676a: bun test experiments/durable-follow-up/lexical-callable.test.mjs (4).
- bf2c094dbd585cfb317a0f5f4be5079c7cac5245: bun test experiments/durable-follow-up/portable-regexp.test.mjs (1; no RegExp wire claim).

Suspended mutable capture, accessor, earlier RegExp wire detached gates:
- 890bdd55bf5d9159124ac277de174114b7b35f1c: bun test experiments/durable-follow-up/lexical-callable.test.mjs (5 with challenge-mutable-pause-owner-swap.patch).
- 61aa6f0b817cfa15fe3c6ee35c9d89ccb78f7956: bun test experiments/durable-follow-up/portable-accessor.test.mjs (1 with challenge-accessor-premature-setter.patch).
- 9dc3513da1a423a8e9a0e3a520c8cb27a7e9c835: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (20).
- 79b951d39c8df13fcddfe329c8fa890c307676d8: same coexistence command (64).

Async closure guard, logical accessor typed/core and earlier accessor wire detached gates:
- 78fa4791030b90009fd63eb561495c1641547468: bun test experiments/durable-follow-up/lexical-callable.test.mjs (6 with challenge-async-closure-publish-before-caller.patch).
- b90ce8784b4ba7c365671aa0696dc3e2fd3b4b1a: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (21).
- c814cc79aaea24fdced856e4f80ba1f60f33bdc1: bun test experiments/durable-follow-up/portable-accessor.test.mjs (2).
- 1366d4d4ae27fd38379f140d22e38f491c2ce758: same coexistence command (66; earlier accessor reader).

Async body/caller wire, logical accessor wire, parallel closure detached gates:
- 62a9d21779917e7751702a5943da006a2ccf9adc: same coexistence command (67).
- 9c2433f2b6142efac6e7126116c38fcdd50e5833: same coexistence command (67 with challenge-logical-accessor-skip-foreign-receipt.patch).
- 0a4721eb8abe42ff25706244121d985757dc56cb: bun test experiments/durable-follow-up/lexical-callable.test.mjs (7 with challenge-parallel-async-closure-phase-swap.patch).

Same-turn queue and scoped computed read detached gates:
- 8fba1d83a9c5e993d89a2336faee8465cfedd107: bun test experiments/durable-follow-up/lexical-callable.test.mjs (8 with challenge-same-turn-queued-order.patch).
- b2a48cb813bbe443f880c4935e6f166e5fa31080: bun test experiments/durable-follow-up/portable-accessor.test.mjs (3).
- c7379744ea85468c8df0ee9adc53c25fe46dd837: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (22).
Computed compound write engine diagnostic: node and bun each run computed-compound-order-native.mjs; see COVERAGE for intentional exclusion.

Same-turn wire and standards computed compound write detached gates:
- 194a0bc66e23db506216462251671f0e19810f9c: same coexistence command (68 with challenge-same-turn-foreign-receipt.patch).
- f4db5863ec2a248d584ed03851395e57af77fb0a: bun test experiments/durable-follow-up/portable-accessor.test.mjs (4 with challenge-computed-key-lookalike-receiver.patch).

Computed compound assignment wire detached gate: 111236be6528bca23b8fb5d7a445d7bbf447e8e3, same coexistence command (69 with challenge-computed-wire-read-write-receipt.patch).

Shared closure transition gate: 7f2d5c83cb0107a430b8b2a63d0f611b45c84028.
bun test experiments/durable-follow-up/lexical-callable.test.mjs (9,
with challenge-closure-argument-swap.patch), plus node
check-closure-addition-boundaries.mjs here (180 + four controls). Candidate
ClosureAddition.lean has not been elaborated or kernel-checked.

Owned scalar reply, prior argument wire, and descriptor detached gates:
- b6c54c0648872678ff12b42c7b11b7c9fcf3c502: bun test experiments/durable-follow-up/lexical-callable.test.mjs (10 with challenge-closure-real-replies-crossed.patch).
- 8f6056686757999694feed7126eba4352c5ea2c7: same coexistence command (70; older argument wire).
- 39f655d0246867a8b5f8bd916f2361f3da57f799: bun test experiments/durable-follow-up/portable-accessor.test.mjs (5).
- 2796c537e8f43fb97c436d988ad2986c78898689: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (24).
Reply seam independent oracle: node check-closure-reply-boundaries.mjs (189 + 4 malformed controls).

Owned scalar reply wire and strict object integrity detached gates:
- 798c34a58e3d34410448110894179a67edda8141: same coexistence command (72 with challenge-scalar-reply-cross-reject-lane.patch).
- ad56b94afd3972f508577ba57a82aa12c2cc7616: bun test experiments/durable-follow-up/portable-accessor.test.mjs (6 with challenge-integrity-equal-value-write.patch).
- bf24c686fbadf46a5059811aa593cbe0dd4f1735: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (25).

Common numeric IR, composed object state and earlier integrity detached gates:
- 5ad5df27028d7a5d1f3f7e9c3067faa89d89a132: bun test experiments/durable-follow-up/lexical-callable.test.mjs (11 with challenge-closure-expression-grouping-boundary.patch).
- 8b50af42ebdaf579e96b6edb21e680f5109860f0: bun test experiments/durable-follow-up/portable-accessor.test.mjs (7).
- bdb7ebe040236311e4a2b9fd19db2c10e673cca0: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (26).
- 2cc626c0cc2e457e002076f21110ec05e9a1b5af: same coexistence command (73; earlier integrity wire).

Common conditional IR and adjacent grouped/own-state detached wire gates:
- 20ce96f7c93412a7ac194339521b29d94d4a76a3: bun test experiments/durable-follow-up/lexical-callable.test.mjs (12 with challenge-conditional-dormant-valid-arm.patch).
- 1fac33d0c29b4e9a7ea18b985ab2696ac8fbca5f: same coexistence command (75 composed own-state).
- 357c51d20436fa91af66597135d16122328e0a32: same coexistence command (74 grouped expression).

Scoped local control, conditional wire, and frozen accessor detached gates:
- a4b0da64ad73e3b41123e2342290ef3ed1a80ef1: bun test experiments/durable-follow-up/lexical-callable.test.mjs (13 with challenge-scoped-local-dormant-reassignment.patch).
- 22a152143483b321876c1aa5cdc9706169c82f49: same coexistence command (76 conditional wire).
- a97649f9f990ca14ae5072e75d5d9ee4b5b8e035: bun test experiments/durable-follow-up/portable-accessor.test.mjs (8).
- 30ecd957346845b8091d53d617bea5ce2117041f: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (27).

Pre-await retained local and frozen computed setter detached gates:
- 3b6d17144ba0077dae66d4d24f2d9a5f0f2a79f7: same coexistence command (79).
- c7bab2964043da331df3184afc32d9fdf10ba455: bun test experiments/durable-follow-up/lexical-callable.test.mjs (14 with challenge-pre-local-future-value.patch).
- 4208f1fe3e5de29aa82f4ac2c7075cfa57d39daf: bun test experiments/durable-follow-up/portable-accessor.test.mjs (9 with challenge-frozen-premature-setter.patch).
- d7a6835feb559ae097c819e413dd5b28db4fba18: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (28).

Frozen own setter wire and nonconfigurable SameValue detached gates:
- de3667affc79df0abae798a0f7f9101bf68f4ebd: same coexistence command (80).
- 0e5b06d6fed0813a49bb331d5d37c4570b10bacd: bun test experiments/durable-follow-up/portable-accessor.test.mjs (11 with challenge-same-value-sign.patch).
- d8b59ae37aee7039fb25465d1a1e90c0336fd4cc: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (29).

Sequential closure and OwnPropertyKeys detached gates:
- c156b876b9d5f417de335d85c9db4fcff42ec7a9: same coexistence command (81).
- 4d0537dada7288c83828493d2394595a91a2ef23: bun test experiments/durable-follow-up/lexical-callable.test.mjs (15 with challenge-staged-premature-capture.patch).
- 39bbc640eb6f065c6aef61028bf8f161f669f95c: bun test experiments/durable-follow-up/portable-accessor.test.mjs (11 with challenge-own-keys-signed-index.patch).

Bounded three-stage derivation and own-key wire detached gates:
- 6248ede7619e83263e8da07791c4fefaa808f55b: bun test experiments/durable-follow-up/lexical-callable.test.mjs (16 with challenge-stage-third-as-second.patch).
- c156b876b9d5f417de335d85c9db4fcff42ec7a9: predecessor coexistence (81); the two-stage case also passes in the newer core and wire suites.
- dc1a527a99628ca2baa42f6718d38f5740c2a739: same coexistence command (82).

Guarded closure, ordered three-stage wire, and inherited receiver detached gates:
- e7a0f2c12a4bdc04e1af22c7c62648b76bcdea01: bun test experiments/durable-follow-up/lexical-callable.test.mjs (17 with challenge-guarded-await-equality.patch).
- 4159c4b95457e5651420f22a34ed2a0eb0ccd225: same coexistence command (84).
- 0d3bd60839216c59bc7b8f453a192d608204b6e3: bun test experiments/durable-follow-up/portable-accessor.test.mjs (12).
- 099787c8761e88c41c1cb2660c4783f99005a85e: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (31).

Guarded join/guard wire and Reflect lookup detached gates:
- f257ed6546d124d3718b73e6479811ff3da4dfea: bun test experiments/durable-follow-up/lexical-callable.test.mjs (18 with challenge-join-same-payload.patch).
- 381562ee19586f85c3cc5f28e1c2be1483269290: same coexistence command (85).
- 3b0b6533684dbe401dbab932d6654edfb43dfee3: bun test experiments/durable-follow-up/portable-accessor.test.mjs (13 with challenge-reflect-get-swapped-sources.patch).
- 6404841c41a5c75e6d2fee7a02151587bcdc4e61: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (32).

Backward source loop, joined wire and Reflect write detached gates:
- bed85574fbbe4f317b19f248e3c883986c63a2aa: bun test experiments/durable-follow-up/lexical-callable.test.mjs (19 with challenge-loop-later-fuel.patch).
- bf9a340c283f3dbe52f5e3ce8ccda640312838f7: bun test experiments/durable-follow-up/portable-accessor.test.mjs (14).
- f191a989506e7978e07c1a654ef73400516b2a0b: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (33).
- f665b45b82e59cff22fe8cef9e296787b0240052: same coexistence command (87).

Loop branch control, backward-loop wire, Reflect.set wire detached gates:
- 89da83d56c14b6dad67d04809c0491a0f5711352: bun test experiments/durable-follow-up/lexical-callable.test.mjs (20 with challenge-loop-control-equality.patch).
- 56b83c3714f1cbdd0287bef9c2476a771b7dc768: same coexistence command (89).
- 8c2f123476e287d2eac1eddc88a686592d1cbe1c: same coexistence command (90).

Awaited cleanup, loop control wire and prototype identity detached gates:
- fd4244257f1f9f4375d799e9e792bc897f9155e6: bun test experiments/durable-follow-up/lexical-callable.test.mjs (21 with challenge-finally-terminal-cause.patch).
- 9a9ee4adfa2cf0a8222e085fcce40b5847bf1ebf: bun test experiments/durable-follow-up/portable-accessor.test.mjs (15 with challenge-nonextensible-prototype-lookalike.patch).
- 0941ccad5a97f4f48118c408bd17f4f7eae06e76: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (34).
- 1bb7b07a3df4dc6a0064e943d2801eb3545717cd: same coexistence command (91).

Pending numeric return and Map detached gates:
- 5db81769b0318fc112ba9e935beb5ea002345115: bun test experiments/durable-follow-up/lexical-callable.test.mjs (22 with challenge-finally-early-override-value.patch).
- a20d5544062690cb88540cf7e9aa11a0c9c14b4b: bun test experiments/durable-follow-up/portable-map.test.mjs (2 with challenge-map-zero-payload-update.patch).
- 3b95768f940105c7b228009b69a287701315f7e0: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (35).
- 07a3e56223b37531615db0965f97aab0631901e9: same coexistence command (94).

Source throw vs equal return, and local Map object identity:
- ec383c94d16673f41238c30fabbd72665a540f13: bun test experiments/durable-follow-up/lexical-callable.test.mjs (23 with challenge-equal-scalar-completion-kind.patch).
- 2eb518c1a8e5d4f7431fbed6325f34d372e8b24b: bun test experiments/durable-follow-up/portable-map.test.mjs (2 with challenge-map-alternate-identical-key.patch).
- 88256849689f9819a484eb31dc8d4fe7c482b96f: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (36).
- d5b5701215454ec9bedf0526e82e003083ecc2ec: same coexistence command (95).

Awaited source catch, Map object keys and live Map iteration:
- 6b54d657928b55a9e152d74adde42156b3436964: bun test experiments/durable-follow-up/portable-map.test.mjs (3 with challenge-map-later-cursor.patch).
- dffc7417bc27a94421f39db9fc03ba6eea0f4a8d: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (37).
- 71fb50e69fa4e36ce4be5e19a189801d9af2dc6b: same coexistence command (97).
- 86f8f9016d3d8e49ba7acb83b93b98fc264cc509: same coexistence command (98).

Composed catch/finally, live Map transport and overlapping byte views:
- 90d82923df10a3246aabb3c75f00de1b30443e57: bun test experiments/durable-follow-up/lexical-callable.test.mjs (25 with challenge-catch-finally-cross-occurrence.patch).
- dec3e4f3ea35f6206e546818db1ed4c0317536a1: bun test experiments/durable-follow-up/portable-byte-view.test.mjs (1 with challenge-byte-view-overlap.patch).
- 5d7c69652b000d05ed7cedc560326e9ab297c754: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (38).
- 33b1657b2f6d3438b8974bdf0af580cb91ceb887: same coexistence command (99).

Nested awaited handlers and bounded DataView:
- ba0622d2ee5cae853dcf28de3c32fd67a19ab429: bun test experiments/durable-follow-up/lexical-callable.test.mjs (26 with challenge-nested-same-error-origin.patch).
- 914ec30e939bc90a56d282f7deefe1a77c4ab9fe: bun test experiments/durable-follow-up/portable-byte-view.test.mjs (2 with challenge-dataview-negative-input-endian.patch).
- 062a4058c3da42cf602e0e2481a6bb7d7dbae6dd: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (39).
- 9a13e051fd6f40b9a2a322ba5515e3897736f515: same coexistence command (102).

Bounded handler stack and checker-only resizable declarations:
- 9cade32709c1b2689f3d300bc011b1ba5d26e7a9: bun test experiments/durable-follow-up/lexical-callable.test.mjs (27 with challenge-outer-finally-prior-stack.patch).
- 25b17a584e299cc3c4c3c247abc8db94cfc3bb24: bun test experiments/durable-follow-up/portable-byte-view.test.mjs (3 with challenge-resize-history-bytes.patch).
- e82ecbd75a27189d48d917fcc4524356aefab57d: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (40).
- f1474abe5bf9c635d3dcb4e55196b7abe32659a2: same coexistence command (103).

Loop control across awaited finally and corresponding predecessor/resize wire:
- 0447633ecb748d712f5332b0828c080d52909897: bun test experiments/durable-follow-up/lexical-callable.test.mjs (28 with challenge-loop-finally-genuine-continue.patch).
- 7ed292882524436264d131a5cebed06cd818120e: same coexistence command (104).
- d5ce2f12e8d5cb71fcb0e64e2307b4e911dce970: same coexistence command (105).

Owner-neutral bounded graph, loop-finally wire and object spread:
- adc76281ee1460a0234caec88e494f1d98fd2bb4: bun test experiments/durable-follow-up/lexical-callable.test.mjs (29 with challenge-control-graph-full-fuel.patch).
- e960daa423b439eb1991af47fc85366badf6dce4: bun test experiments/durable-follow-up/portable-accessor.test.mjs (16).
- d00de08af3b96350925fc8511ba1a351181c42c6: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (41).
- 308893b0bf28981a1e8ca0ca337300d30ff42b37: same coexistence command (106).

Continuation graph handler integration and sparse array spread:
- ae5012517e819c95105f2bdeac921ff6120c942b: bun test experiments/durable-follow-up/lexical-callable.test.mjs (30 with challenge-continuation-real-inner-stack.patch).
- 2452b83a1d82b2f019573194abe048ce635983ca: bun test experiments/durable-follow-up/portable-array-spread.test.mjs (1).
- e16fd965579105be5c60b67dbf0102c0bb278646: same coexistence command (107).

Legacy bytes compatibility, unified owned handler wire and sparse spread:
- 13676e9c7db8c73e455eba731e404df6932058dd: bun test experiments/durable-follow-up/lexical-callable.test.mjs (31).
- 07237fc0dccfcff0e3a9c8d97b9e5d104f32bbde: same coexistence command (109).
- cbbb24099217c01c02854bab357b835dc85867ac: same coexistence command (110).

Independent bounded source-rule oracle:
- From this directory: bun compare-closure-source-reference.mjs ~/projects/.esm-proof-audit/13676e9c (5 model/target/native triples, 3 deliberate mutants detected). RPC pin 13676e9c7db8c73e455eba731e404df6932058dd. node --check closure-source-reference.mjs validates ESM syntax without dependency installation.

Independent bounded loop/guard oracle:
- From this directory: bun compare-closure-loop-reference.mjs ~/projects/.esm-proof-audit/13676e9c (4 model/target/native triples, 16 target non-delivery/non-observe steps projected away, stale ordinal refusals). Same RPC pin 13676e9c7db8c73e455eba731e404df6932058dd. Original handler harness remains green (5 triples, 3 deliberate mutants).

Direct async/mixed initiation independent source model:
- f504628135b3b719a63ee36f3af6480b75c8dbae: bun test experiments/durable-follow-up/lexical-callable.test.mjs (33). From this ledger: bun compare-closure-initiation-reference.mjs ~/projects/.esm-proof-audit/f5046281 (4 source/target/native triples). Previous loop and handler harnesses remain 4 and 5 triples.
- 42cacbeca48a851cf6eb96213bddbe40133fa623: same coexistence command (112).

Independent source grammar integration:
- node --check closure-source-parser.mjs; rerun compare-closure-source-reference.mjs and compare-closure-loop-reference.mjs on 13676e9c, and compare-closure-initiation-reference.mjs on f5046281. All 13 triples still pass using independently parsed actual producer text (sync side fixture remains a manual reference). Additional source drift, malformed expression, and trailing statement controls in source harness.

Nested closure allocation and source-owned choice wire:
- f132dda46f2df158d2704ce13a13699287d0e71d: bun test experiments/durable-follow-up/lexical-callable.test.mjs (35 with challenge-nested-allocation-equal-payload.patch); from this ledger bun compare-closure-allocation-reference.mjs ~/projects/.esm-proof-audit/f132dda (3 independent parser/model/linked projections).
- f0e1d31e958b551cc8f98456d6778910c64618f2: same coexistence command (114).

Retained reply-local callable and bounded spread symbols:
- 2425f5ce03072c41a113ad98b867ab679f1e7f17: bun test experiments/durable-follow-up/lexical-callable.test.mjs (36 with challenge-retained-callable-same-reply-ordinal.patch). Independent oracle: bun compare-closure-allocation-reference.mjs ~/projects/.esm-proof-audit/f132dda ~/projects/.esm-proof-audit/2425f5ce (3 direct and 3 retained projections).
- 04ce3e812d4765a1c42b46dbf9e3522131419d3b: bun test experiments/durable-follow-up/portable-accessor.test.mjs (17).
- c4e46249bf70de17f84d937ee7c11e9c28378e6a: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (43).
- a2207790e3522787c14c3f01e988346edf1ce2eb: same coexistence command (115).

Bounded recursion, retained closure and Symbol spread wire:
- 0ac8696e8a507b224285cb9d560156a4a5207e19: bun test experiments/durable-follow-up/lexical-callable.test.mjs (37); from ledger bun compare-bounded-recursive-reference.mjs ~/projects/.esm-proof-audit/0ac8696e (6 independent recursive reductions; native baseline external observation only).
- 1028ed1281c5ac637db0c61791ea4fe47e844913: same coexistence command (116).
- aad71e7fae7a76f9db2aa36d1d8a22bdb1271908: same coexistence command (117).

Bounded recursive wire, ordinary source call and Array.values:
- 6d41610abe0c0928c2af8ec68f0d2509ac397c9a: bun test experiments/durable-follow-up/lexical-callable.test.mjs (38 with challenge-ordinary-genuine-callee-switch.patch).
- 23c56c4a8f2b8a6a417ea8b45918773ccea8c3a1: bun test experiments/durable-follow-up/portable-array-spread.test.mjs (2 with challenge-array-sticky-done-and-hole.patch).
- 5cd088d25fe5916293e5bc14aa30ebc10ff2d450: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (44).
- 4d6cd5ad451073248aa5d269f570ce423be76fbc: same coexistence command (118).

Ordered observable ordinary call effects:
- f80eb9eb4d94331ef9d8b6a34701de484897c0c1: bun test experiments/durable-follow-up/lexical-callable.test.mjs (39). From ledger bun compare-observed-calls-reference.mjs ~/projects/.esm-proof-audit/f80eb9eb (2 actual-source independent model/target/native triples).
- 4ba4078ef0e6cd62a46bafc0ce76c46fb3cee038: same coexistence command (119).

Bounded call DAG, observable call wire and argument spread:
- 29fbf9bce81f900c58d17396442a5318696556fd: bun test experiments/durable-follow-up/lexical-callable.test.mjs (40); from ledger bun compare-observed-calls-reference.mjs ~/projects/.esm-proof-audit/f80eb9eb ~/projects/.esm-proof-audit/29fbf9bc (2 observed-call and 2 DAG independent source-model/target/native triples).
- abce727a49f083bee9044a6482308f5b68a088c2: bun test experiments/durable-follow-up/portable-array-spread.test.mjs (3 with challenge-trailing-push-before-spread.patch).
- b4b6511103ae8111f4dceebc671a64413b99af22: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (45).
- ef2e1f83e2ed4989e05fa1e3670870370b70d4d6: same coexistence command (121).

Paired sibling calls and previous DAG wire:
- 4de9485c4b38979576443e9199def1591885c614: bun test experiments/durable-follow-up/lexical-callable.test.mjs (41). From ledger: bun compare-observed-calls-reference.mjs ~/projects/.esm-proof-audit/f80eb9eb ~/projects/.esm-proof-audit/29fbf9bc ~/projects/.esm-proof-audit/4de9485c (2 independent triples per profile).
- 125b45acad05f4cc0a9cde67a93e30f0a94db8c5: same coexistence command (122).

Conditional calls and paired-call transport:
- 2685a34b761e394ad90883b10e53d82e0756f9d0: bun test experiments/durable-follow-up/lexical-callable.test.mjs (42); add ~/projects/.esm-proof-audit/2685a34b as fourth pin to compare-observed-calls-reference.mjs from preceding command (2 new triples, 8 total).
- 9641cc4c9948266911ecbe0d3ae622802c73e2e1: same coexistence command (124).

Typed expression tree normalization, conditionals on wire, sparse defaults:
- 6739d92fd781640a893fd6dfe9e69e7b63480565: bun test experiments/durable-follow-up/lexical-callable.test.mjs (43); fifth optional pin to compare-observed-calls-reference.mjs (2 further native/model/target triples; 10 total).
- a662ecb5de1c62fa94d4055b2cb75fdd97ecbf7a: bun test experiments/durable-follow-up/portable-array-spread.test.mjs (4 with challenge-defaults-presence-vs-payload.patch).
- b10da6b9fb4220e66d030ce5504a8a0e5cf8333d: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (46).
- ac60514aa34cdfdaa35a4f12a07dfef9141ab7e4: same coexistence command (125).

Ordered lexical binding and normalized expression wire:
- d688d758cbbef656b7854e9f61d3181465d7ee52: bun test experiments/durable-follow-up/lexical-callable.test.mjs (44); add this worktree as sixth optional pin to compare-observed-calls-reference.mjs (2 new independent triples, 12 total).
- 7715c4965ff9cf0fb61ca88135c8959caabd487f: same coexistence command (126).

Ordered local writes and strict sparse defaults wire:
- 6a0ffb339c1259946e8bdffd8a58b01ea94a9dac: bun test experiments/durable-follow-up/lexical-callable.test.mjs (45); add this worktree as seventh pin to compare-observed-calls-reference.mjs (2 new independent triples, 14 total).
- d688d758 remains independently checked above (44 linked/native), not yet a lexical-init wire pin here.
- b4dd9c39008233566ac0dfdd681b1f0584b3e4fb: same coexistence command (127).

Nested lexical shadow, initializer and write transport:
- 18dfc2a105f9f0515d733d5db090f0de2a5a7424: bun test experiments/durable-follow-up/lexical-callable.test.mjs (46); add as eighth pin to compare-observed-calls-reference.mjs (2 new native/model/target triples, 16 total).
- 6e76c0916c4ceacfe613857bf2565cd0464b5303: same coexistence command (128).
- c37d1b6685ab2ee085c34954e0ed88f3f3649d1a: same coexistence command (129).

Caught runtime lexical TDZ and nullish destructuring:
- 619bd35cb147caf984c1d41422af900a078049c3: bun test experiments/durable-follow-up/lexical-callable.test.mjs (47); ninth optional pin to compare-observed-calls-reference.mjs (2 additional independent triples, 18 total).
- 42a5a66918a061ddaffdf81ce118e79783808fe3: bun test experiments/durable-follow-up/portable-accessor.test.mjs (18).
- 31d633878e482dd204828aecde97f086dde90e54: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (47).

Caught const-write and TDZ wire:
- 3f77277e8ee74640a6bdc37a706f97f1c18c6451: bun test experiments/durable-follow-up/lexical-callable.test.mjs (48); tenth optional pin to compare-observed-calls-reference.mjs (2 new source/model/target/native triples; 20 total).
- 49657ad3a2fd9e6daf60468b9875227ebe8de999: same coexistence command (131).

Scoped caught number and both lexical error wire profiles:
- 9d31890831eb2225ade2b6d0933a05ab7a44ba39: bun test experiments/durable-follow-up/lexical-callable.test.mjs (49); eleventh pin to compare-observed-calls-reference.mjs (2 new source/model/target/native triples, 22 total).
- 50a9f8e8da13020a3916eb229fad85f46955fd62: same coexistence command (133).

Synchronous numeric unwind and UTF-16 iteration:
- 4db2c53791f4799b5af85b75921e8de06ea6a068: bun test experiments/durable-follow-up/lexical-callable.test.mjs (50); twelfth pin to compare-observed-calls-reference.mjs (2 new source/model/target/native triples, 24 total).
- 6184103bc3c274e56696cc712150a5e890f853c5: bun test experiments/durable-follow-up/portable-string-iterator.test.mjs (2, with challenge-string-iterator-boundary-triples.patch and 216 additional native cases).
- c742304025e91c4268c5d48cf9280982d98990a5: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (48).
- afbb19190b5f009a9487251a747c561c3e98b253: same coexistence command (134).

Synchronous finally and previous numeric call-unwind wire:
- 39baadef5febb6b93394f232fc7191409826956a: bun test experiments/durable-follow-up/lexical-callable.test.mjs (51); thirteenth pin to compare-observed-calls-reference.mjs (2 additional source/model/target/native triples, 26 total).
- 92184008c731b83d9749187e14169408c2247f20: same coexistence command (135).

Shared finally selector and UTF-16 String wire:
- b9f640d30b5c8207daad77bc8d43a098700ba791: bun test experiments/durable-follow-up/lexical-callable.test.mjs (52); from ledger bun check-finally-completion-table.mjs ~/projects/.esm-proof-audit/b9f640d3 (36 kind pairs, 3 deliberate mutant selectors).
- 840c573d8018e1b0a2370ec83e0f65bb38efb650: same coexistence command (136).

Shared numeric catch selection, rethrow origin and previous finally wire:
- cd71f2290e0b65cca916988864cba8534aeda4df: bun test experiments/durable-follow-up/lexical-callable.test.mjs (53); from ledger bun check-catch-selection-table.mjs ~/projects/.esm-proof-audit/cd71f229 (27 policy/record pairs), fourteenth optional pin to compare-observed-calls-reference.mjs (2 rethrow triples, 28 total).
- 8a0b4c71de998770b0ac6342c2a433fe1cc3c30b: same coexistence command (138).

Dependency-free queued delivery model:
- From ledger: node check-bounded-queue-simulation.mjs (243978 exhaustive finite source/target input pairs and 3 deliberate mutants discriminated).
- BoundedQueueSimulation.lean is a small, unchecked Lean candidate, not an implementation theorem. Lean, Lake, Elan, Rocq/Coq, Agda and Z3 are not available on this Mac PATH (no new installation or network). Exact assumptions and observable relation in ContinuationMachineProofPlan.md.

Canonical fixture bridge from bounded abstract queue:
- From ledger: bun compare-queued-frame-receipts.mjs ~/projects/.esm-proof-audit/2425f5ce (2 canonical success tapes, 4 invalid tape endpoint distinctions, 1 equal-payload replay mutation). Exact RPC pin 2425f5ce03072c41a113ad98b867ab679f1e7f17.
- Queue model extracted to bounded-queue-model.mjs without runtime dependencies; node check-bounded-queue-simulation.mjs still passes all 243978 comparisons and 3 mutant controls.

Explicit ordered two-argument calls:
- 11279efdbf101ef4e6eafd6d9f5234373bd7b1db: bun test experiments/durable-follow-up/lexical-callable.test.mjs (54); fifteenth pin to compare-observed-calls-reference.mjs (2 new independent source/model/target/native triples; 30 total).
- 6a94bda9992c8adf32b755a5b1b63fbf863adb94: same coexistence command (140).

Bounded scalar tuple defaults:
- a2d29c94b2ad6d8451490f740ce9dc337b105ca4: bun test experiments/durable-follow-up/lexical-callable.test.mjs (55); sixteenth pin to compare-observed-calls-reference.mjs (2 new independent triples, 32 total).
- node check-bounded-queue-simulation.mjs rerun (243978 finite input pairs, 3 mutant controls). No available proof kernel on PATH, no Lean check.
- f0043ae29fb43d5a5672f7c816b520be4aca9eb6: same coexistence command (141).

Parameter TDZ and array-destructuring checker boundary:
- 1c9d3475aeb4541a8ce33258c93f711ca14eda53: bun test experiments/durable-follow-up/lexical-callable.test.mjs (56); seventeenth optional pin to compare-observed-calls-reference.mjs (2 new independent parsed-source/model/target/native triples, 34 total).
- 2bdba9242673d39137aae41a13b8e834636505f2: bun test experiments/durable-follow-up/portable-array-spread.test.mjs (5).
- a33448c73259132834f8db8e35350f8033120f5c: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (49).
- 15a525cc2762aab3b508a2fe86b04a82c18b6916: same coexistence command (142).

Standalone lexical array-binding defaults:
- a54b328d18435e44c5311a7ec72bb68e3863cb00: bun test experiments/durable-follow-up/portable-array-spread.test.mjs (6); additional native/portable standalone [9,13], a,b markers and self-read refusal.
- 0dcb42a4445f4db7890cf372e86e1d290e4d6534: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (50).
- b0659ac35997703b7ce939edfd09379eaf61a774: same coexistence command (143), including checked standalone and earlier raw-JS forward paths kept distinct.

Nullable tuple defaults:
- bf85692847d314f495c51416655eefb46dacb474: bun test experiments/durable-follow-up/lexical-callable.test.mjs (57); from ledger, bun check-nullable-default-control.mjs ~/projects/.esm-proof-audit/bf856928 (held-out false default and preserved supplied slots).
- b564a700a8a4d864833382963ef7e59ee04add51: same coexistence command (144).

Canonical ordinary Boolean/null returns:
- 87775ce8daf9e611b3111abbc247a77c11a609ad: bun test experiments/durable-follow-up/lexical-callable.test.mjs (58); from ledger, bun check-present-scalar-control.mjs ~/projects/.esm-proof-audit/87775ce8 (independent uninitialized → present null; wrong output type refuses).
- 6c58785c004bb970e24ffd84ed3e6e2f6aebd0a8: bun test experiments/durable-follow-up/typescript-static-linker.test.mjs (8). No new wire result in this checkpoint.

Canonical typed-call consumption and earlier scalar-output wire:
- 8cb0472f390edea0e2844c7bf15f2f2f6ee833e6: bun test experiments/durable-follow-up/lexical-callable.test.mjs (59); from ledger, bun check-strict-scalar-call-control.mjs ~/projects/.esm-proof-audit/8cb0472f (independent supported Boolean branch and mismatched null guard).
- 3e52595014aef36482631ffac8a4d2c0985f64b1: same coexistence command (145). Scalar-output lane pins 87775ce8; not 8cb0472f consumption.
- 6413c9ea40dff15679df9f26c39960be6f92c841: same coexistence command (146). Independent additional check (1 targeted) in check-cross-scalar-receipt.patch, paths relative to experiments/durable-follow-up; apply only in a disposable copy of this exact revision for rerun. Restore the original test afterwards.

Exact UTF-16 string output/consumption and scalar reply v2:
- 9c4af1e6e509817b958da8fa51788e45889e7613: bun test experiments/durable-follow-up/lexical-callable.test.mjs (60).
- 2a2c937a0af2accbaf2d6fd81aa6ffee9e4dc6d7: bun test experiments/durable-follow-up/typescript-static-linker.test.mjs (9).
- 6d78982b4cd3d86f569359d2e66d6113134f6b3a: bun test experiments/durable-follow-up/portable-step-state.test.mjs (83); ledger bun check-undefined-same-result-control.mjs ~/projects/.esm-proof-audit/6d78982 (3 extra same-result native controls).
- 576cbb55bd04b3b9de0960f829b1e41926823925: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (16).

Owned undefined ESM and earlier scalar-reply/2 wire:
- ff285011913900efbeaea436a2e02bb3f426307f: bun test experiments/durable-follow-up/lexical-callable.test.mjs (61); ledger bun check-undefined-export-replay.mjs ~/projects/.esm-proof-audit/ff285011 (three final cell counterfactuals and shadowed source).
- 5833fe24db48853c8907c3f20d811de70fe244cc: bun test experiments/durable-follow-up/typescript-static-linker.test.mjs (10).
- 0172a9b6f65cd4a75c195b598d93a02d907914f5: same coexistence command (149); tagged fixture undefined, not canonical ESM undefined.
- 33386a1722c922d31cc890bd978c8e77422ed24f: same coexistence command (150); independently patched case passed (1) using check-ready-undefined-wire.patch relative to experiments/durable-follow-up in disposable exact revision. Canonical ready undefined→scalar/2; same label/ordinal cross-lane receipts rejected, no publication before correct settlement.

Independent closed typed-port model/bridge:
- node check-typed-port-publication.mjs (25 input pairs vs native, 50 unavailable, 3 malformed, 2 deliberately killed mutations).
- In disposable exact 33386a1722c922d31cc890bd978c8e77422ed24f checkout, apply trace-typed-port-wire.patch relative to experiments/durable-follow-up, run coexistence with normal local fixture staging (optionally add bun test -t 'ready ESM undefined feeds'), capture both streams to a log; from ledger, node compare-typed-port-wire.mjs LOG (five projected real wire lanes, asserted pending rejection, actual ready tagged result). Observation logging only. Restore original fixture afterwards; neither process adds host authority.

Raw rest and adjacent BigInt checkpoint:
- 559ec184f4638b89541779bfc8a9b44cdc0cbdc0: bun test experiments/durable-follow-up/lexical-callable.test.mjs (63); ledger bun check-rest-count-raw-control.mjs ~/projects/.esm-proof-audit/559ec184 (return-equals variant and native raw rest observation).
- d822905452c19135f72b607a145e3a03e32c83d0: same coexistence command (151); actual checked BigInt wire output; rest wire not established at this revision.
- node check-typed-port-publication.mjs rerun (25 native, 50 unavailable, 3 malformed, 2 killed mutants; unchanged finite scope).

Indexed raw rest and partial ArraySetLength failure:
- eb58dc84caef0a5aebd8f95bc225100e3ab46661: bun test experiments/durable-follow-up/lexical-callable.test.mjs (64); from ledger bun check-rest-presence-control.mjs ~/projects/.esm-proof-audit/eb58dc84 (independent read-equals/presence-differs).
- cca0598c26733a6e84d96d4e495bb15940905da6: same coexistence command (152; previous raw counts, not indexed presence).
- d992ea7adbf00aa110f0f82f77976dc764734689: bun test experiments/durable-follow-up/portable-array-spread.test.mjs (7); from ledger bun check-protected-array-partial-control.mjs ~/projects/.esm-proof-audit/d992ea7 (changed payloads retained/deleted and both lock choices).
- 051734683180c75cf63fcb653bd79cfba9bcd98a: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (51).

Strict named arguments and earlier feature wire:
- 7b5ee0c79642b3e38ce3b58cbc489e7503707453: bun test experiments/durable-follow-up/lexical-callable.test.mjs (65); ledger bun check-strict-arguments-native-control.mjs ~/projects/.esm-proof-audit/7b5ee0c7 (held-out mutation and alternate callers).
- 70be1d12408efb4888dce253885bacd0f33b5481: same coexistence command (153; indexed rest).
- dd0d2b35469e702eb4f011f3a45ffe0592336eb6: same coexistence command (154; adds protected array partial deletion; neither wire contains the new strict arguments feature).

Owned rest forwarding and array indexed definitions:
- 08107dcb5ec982df44c43a33ff78016b0bb991e5: bun test experiments/durable-follow-up/lexical-callable.test.mjs (66); ledger bun check-rest-forward-native-control.mjs ~/projects/.esm-proof-audit/08107dcb (independent shadow/name and evaluated prefix).
- aa39d3bbbb01b588ce86029ff68da113c8d8efa7: bun test experiments/durable-follow-up/portable-array-spread.test.mjs (8).
- 644699aa8fa51e9ced6abca8bd25c4378d181c9c: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (52).
- b6b6b7e0dde9df1decbbca41b4ee5674a391f169: same coexistence command (155; adds earlier strict original argument slots, not the new rest forwarding or indexed array definitions).

Common parameter frame and prior wires:
- 1fee9476cf0526d20f2ed3c841506644c4ab4bbe: bun test experiments/durable-follow-up/lexical-callable.test.mjs (67); ledger bun check-common-parameter-frame-control.mjs ~/projects/.esm-proof-audit/1fee9476 (independent native alpha-renamed raw/default event projection).
- 4cf2c951c33d5e31f1bbce79b3118a8809f10c6e: same coexistence command (156; prior rest forwarding).
- 18f3a7528d59aba7db800d378abb0e6cecdbf9f9: same coexistence command (157; prior indexed array definitions and lock, not the new frame).

Named early return, prior common-frame wire, and bounded conversions:
- b3931eac4b074ece7c473d80d86c7c4ce67c5be8: bun test experiments/durable-follow-up/lexical-callable.test.mjs (68); ledger bun check-same-return-scope-control.mjs ~/projects/.esm-proof-audit/b3931eac (same result and distinct effect/scope).
- 91fbcf6ed56e32c8dcf23dcdfc59f144ebc22c26: same coexistence command (158; prior common parameter frame, not named early return).
- 02ac9f9150358a906eff56d2b83617c534ba168f: bun test experiments/durable-follow-up/portable-numeric.test.mjs (5).
- 18d30473c176ecc8bbeb57a42bb3d750a7525793: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (53).

Local standards breadth inventory:
- Node v26.9.0 and Bun 1.3.4 available; no Lean, Lake, Elan, Coq/Rocq, Agda or Z3 on checked PATH. No vetted Test262 corpus or metadata surfaced in bounded local repository/dependency scan; recorded reference bc82ccc not locally resolved. No installation or network.
- See STANDARDS-FIXTURE-MATRIX.md. Ledger `node ecma-fixture-matrix.mjs --verify > /tmp/esm-standards-matrix.json` reran eight closed local coverage rows, not official Test262. Explicit normative anchor hints, exact local checks, phase/exclusion list and no-proof boundary.

Fallthrough write and earlier early-return wire:
- 6dc984c79b1ac25291ff5a13467f7a385a102938: bun test experiments/durable-follow-up/lexical-callable.test.mjs (69); ledger bun check-fallthrough-equal-result.mjs ~/projects/.esm-proof-audit/6dc984c7 (same result/different write and absent-target negative).
- 36130ab0afa9f54d44783d2a6337ac76be13fde1: same coexistence command (159; prior scoped early return, not fallthrough).
- node ecma-fixture-matrix.mjs --verify (9 authored rows, no official Test262).

Counted-loop independent source and previous wire:
- cbb241cda6a0de99e25fba0cc86e3fb3e2851634: bun test experiments/durable-follow-up/lexical-callable.test.mjs (70); ledger bun check-counted-loop-equal-result.mjs ~/projects/.esm-proof-audit/cbb241cd (equal return, ordinal counts 0/3/3/1, excluded scope read).
- 916df2fb582239a1d39ecf4466f106fb9b26836b and 64fc50864dc14c35be586f9c873af22974dea7aa: same coexistence command, prior fallthrough and checked primitive conversion respectively; not counted-loop wire.
- node ecma-fixture-matrix.mjs --verify (10 authored rows; no official Test262).

Synchronous controlled loop and bounded primitive truthiness:
- 27c09e15c04bc01e23bfd32e93d2fc5f65d41592: bun test experiments/durable-follow-up/lexical-callable.test.mjs (71); ledger bun check-controlled-loop-equal-result.mjs ~/projects/.esm-proof-audit/27c09e15 (same return, alternate threshold and native control ordinals, bad init).
- 83b2ce77482b62fe116b77f09b118ac3595ad6a3: same coexistence command (162; prior counted loop only).
- 1cf3a0796f6df02a3ee78e99cbe998b775f23bdc: bun test experiments/durable-follow-up/portable-numeric.test.mjs (6).
- eee0d7cde2df3e4cd470f2604a1a474d11a9de25: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (54).

Shared bounded for/while, prior control and truthiness wire:
- c80cee808a8886f3a0247fc77f97a73ef6d56816: bun test experiments/durable-follow-up/lexical-callable.test.mjs (72); ledger bun check-loop-order-separation.mjs ~/projects/.esm-proof-audit/c80cee80 (equal outputs, reverse effect order, native counters).
- c4fa192c173384bd1aa0706d47819feab863f7a9: same coexistence command (163; prior synchronous break/continue).
- 2e0c744c897d4517bb3d17f42df9a7a7ffa7d293: same coexistence command (164; adds checked primitive truthiness/typeof alongside earlier wire; no while).

Post-test zero threshold and lexical typeof:
- 6f8f509a66bf6787cb67cad9fbcb94a71c5c6b16: bun test experiments/durable-follow-up/lexical-callable.test.mjs (73); ledger bun check-zero-post-test-control.mjs ~/projects/.esm-proof-audit/6f8f509a (equal return; while skips and do-while performs actual 0→−1).
- ec865e39e3dc0dde401d494238ad50b2f4a67263: same coexistence command (165; prior while, not do-while).
- 95d585130cb8d2979d296ef3e6559736ea8838cc: bun test experiments/durable-follow-up/portable-values.test.mjs (15).
- 012c251e6ba5709c581284d315f99ebb6b770c70: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (55); comparing local Node and Bun stdout for typescript-typeof-native.control.mjs yields byte identity.

Switch with earlier lexical typeof/post-test wire:
- 06f4a0f77f34a49ef5ff23ed9100e4c7f17ac58d: bun test experiments/durable-follow-up/lexical-callable.test.mjs (74); ledger bun check-switch-equal-result-control.mjs ~/projects/.esm-proof-audit/06f4a0f7 (equal output, differing effect/case, once-only discriminant).
- 64f37811415410b98c27e977f442deac46f8e046: same coexistence command (167; closed lexical typeof).
- d668579f06ca6cfc1dd52bd2a338fc48067fd048: same coexistence command (166; earlier do-while). No new switch wire at these revisions.

Effectful switch selection and typed scalar Boolean operators:
- 5810ae09b0a912ccdc812ad8e6d052c8d689f0dd: bun test experiments/durable-follow-up/lexical-callable.test.mjs (75); ledger bun check-effectful-switch-control.mjs ~/projects/.esm-proof-audit/5810ae09 (independent same-return test/body matrix).
- c22cf0adfe252999d5109a0b6318e68ef011908b: bun test experiments/durable-follow-up/portable-step-state.test.mjs (84).
- d12f38a494571d7b0096b71f6d0cde826a702e68: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (17).
- 6b96a2ae635546dbf50aa13afe8e04fe9da39555: same coexistence command (168; earlier simple switch only).

CaseBlock TDZ and previous effectful-switch/logical wires:
- aee69b248802fbfc12c22e3e4bd4dd42e60c21b3: bun test experiments/durable-follow-up/lexical-callable.test.mjs (76); ledger bun check-caseblock-shadow-control.mjs ~/projects/.esm-proof-audit/aee69b24 (native shadowing gap plus portable alpha rename, preceding effects, failed output).
- 50899940f374b133a1fa190eaad09ca078eaa061: same coexistence command (169; prior effectful case tests).
- 102579d2a1f0d8e49ecdcc30aa29df2fd3c75bb8: same coexistence command (170; adds typed logical operands). No CaseBlock wire claim.

CaseBlock shadow/Scalar/3:
- 7f7e6a3486ab9958c6942323d558c767af25db3e: bun test experiments/durable-follow-up/lexical-callable.test.mjs (77); ledger bun check-caseblock-discriminant-control.mjs ~/projects/.esm-proof-audit/7f7e6a34 (outer x in discriminant/post-switch, inner x TDZ at search with prior successful output).
- cc4b47b7a694e0e7749067265859d3b35dc9004b: same coexistence command (171; earlier non-shadowing CaseBlock wire).
- 14c622e6198e7dfbe8ce78ad57e4ab98a22c9618: bun test experiments/durable-follow-up/portable-step-state.test.mjs (86).
- 1df50be496a0a440fef2de11ed16e3f521266b59: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (18; Scalar/3 tags, not new wire).

Labeled switch and exact special Number wire:
- 8e3839253e574f4e62cbb1f7df1e3bf93a586a9c: bun test experiments/durable-follow-up/lexical-callable.test.mjs (78); ledger bun check-labeled-switch-equal-result.mjs ~/projects/.esm-proof-audit/8e383925 (same result, distinct effect suffix, rename/bad target).
- aae3e76044a134bedbcd8e594356a5b68dad9d34: same coexistence command (172; prior same-name CaseBlock).
- c09b06d46252cbf2d685dc806c737a815ff30203: same coexistence command (173; actual Scalar/3). Ledger bun check-exact-number-presence.mjs ~/projects/.esm-proof-audit/14c622e (additional stepped missing vs NaN and signed zero representations). No labeled wire claim.

Labeled continue through switch:
- f7e7386e5244697234d5be29884ecd56795288d0: bun test experiments/durable-follow-up/lexical-callable.test.mjs (79); ledger bun check-loop-label-suffix-control.mjs ~/projects/.esm-proof-audit/f7e7386e (held-out renamed same-result, different native effects and profile restriction on alternate arm).
- Earlier 8e3839253e574f4e62cbb1f7df1e3bf93a586a9c is labeled **block break**, not loop continue; ledger check-labeled-switch-equal-result.mjs reran at that pin. No new wire in this checkpoint.

Exact later-arm loop-owner closure:
- 3fa5601062742f0af82bfceebd07f90a0aba4255: bun test experiments/durable-follow-up/lexical-callable.test.mjs (80); independent ledger bun check-loop-label-suffix-control.mjs ~/projects/.esm-proof-audit/3fa56010 --later-arm. Same script without --later-arm at f7e7386e still reproduces bounded admission gap.
- 65b453013b6728255cecc8ab2cf7c7ed867597d0: same coexistence command (174; earlier lexical-block break, not loop-owner labels).

Cross-family current evidence and per-case owner wire:
- 756f61f94fdb395f78d166584910b55585d8f3a6: same coexistence command (176; current per-case loop owners, earlier owner continue and lexical block break co-resident).
- node ecma-fixture-matrix.mjs --verify (14 locally authored exact rows; no official Test262). CURRENT-COVERAGE.md distinguishes historical gaps vs currently closed subsets, unavailable/outside scope, source/transport/reference evidence and unchecked theorem candidates.

Owned target through awaited finally and prior nested wire:
- 400371a1b6fb9db16c76b8297ea787f4c621cfe1: bun test experiments/durable-follow-up/lexical-callable.test.mjs (82); ledger bun check-async-loop-pending-transfer.mjs ~/projects/.esm-proof-audit/400371a1 (real rival completion and genuine stale frame, both directions, no completed result).
- 119df77b2160a47361d49e74f17629033859efb4: same coexistence command (177; prior synchronous nested inner/outer targets, not new async cleanup).

Nested async coordinates and equality:
- e1c868ec9e8910260adabba56d6e3aba83712101: bun test experiments/durable-follow-up/lexical-callable.test.mjs (83); ledger bun check-nested-async-coordinate-control.mjs ~/projects/.esm-proof-audit/e1c868ec (real earlier lexical coordinates, same-site/current occurrence and pending target, rejected).
- e7d19c44d37156f347a61ba0cecfddacbcf985fe: same coexistence command (178; previous single labeled async cleanup).
- 04c64e93244bb33a4d6447cabfd273bfaee80e53: bun test experiments/durable-follow-up/portable-numeric.test.mjs (7).
- d3b4dd4852e09f64c5ca45389b1091409b89c2ac: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs (56); separate exact Number presence ledger control reran unchanged. Neither current nested async nor shared equality is implied on wire here.

Fresh per-iteration captures and prior nested async wire:
- ae2b7a00e8cb93f98cb1cf8c50c04caaa90c4ecc: bun test experiments/durable-follow-up/lexical-callable.test.mjs (84); ledger bun check-iteration-capture-freshness.mjs ~/projects/.esm-proof-audit/ae2b7a00 (three calls, two private captured counter values, native observations).
- 8756cbe7d13ca221d19fbe27fdc41f9fc2dac85a: same coexistence command (179; bounded nested async wire; not iteration capture).

Owned iteration scope and earlier equality/capture wire:
- 870454c83a18a4030c43d992580b132192c81cb4: bun test experiments/durable-follow-up/lexical-callable.test.mjs (85); ledger bun check-iteration-await-scope-control.mjs ~/projects/.esm-proof-audit/870454c8 (identical reply/same site, actual stale allocation replay refusal).
- 09c99e6b9258105c128e0a5b60989b3b6487cb99: same coexistence command (180; actual equality wire).
- ca3ee7bf863fc7a6d1de09a0a593d68b5b0bb205: same coexistence command (181; earlier synchronous capture wire). Neither adds current async capture.

Retained private iteration pair and Scalar/4:
- 0313ced2aba786cee85da8b1bab27b1b28a88c16: bun test experiments/durable-follow-up/lexical-callable.test.mjs (86); ledger bun check-retained-pair-private-slots.mjs ~/projects/.esm-proof-audit/0313ced2 (slot-value swaps before success/reject).
- 5b254af6b8a51ffb70cfd51d59aa9888bc4c75fb: same coexistence command (182; earlier one-at-a-time capture).
- 324450020e28edb5301299fc172b866da2635e2e: bun test experiments/durable-follow-up/portable-step-state.test.mjs (87); ledger bun check-bigint-zero-presence.mjs ~/projects/.esm-proof-audit/3244500 (native 0n truthiness, nullishness, strict comparison and absence).
- 17dc9877b8a46e77c0ee110e8c4a3f6a8b73d28b: bun test experiments/durable-follow-up/typescript-optional-port.test.mjs (19). No retained pair or Scalar/4 wire at these particular pins.

Ready BigInt/4 actual wire and three retained captures:
- ff70189276d8fe855b80945b0c089f426c7405b4: same coexistence command (184; genuine checked ESM BigInt → Values). Ledger bun check-bigint-equal-output-branches.mjs ~/projects/.esm-proof-audit/3244500 (independent equal result, 0n vs 0 tapes, positive direct skip).
- 61efcc626b459b29ac81514b29af5d753eae9ec8: bun test experiments/durable-follow-up/lexical-callable.test.mjs (87; three captures).
- 93197bd707a5da0b9463f81742313340ac1c8f26: same coexistence command (183; earlier pair wire, not three).

Shared var and prior private three wire, plus safe bounded fromEntries:
- ec2cc45d543c41be72828eb4d7437105f667e3c0: bun test experiments/durable-follow-up/lexical-callable.test.mjs (88); ledger bun check-var-let-owned-capture.mjs ~/projects/.esm-proof-audit/ec2cc45d (native [2,2] vs [0,1], genuine opposite plan swap rejected).
- f1c5f52465e5abc60dc465fd54b030f83c72aa65: same coexistence command (185; prior two and three private captures).
- ce79d9ea04ca7328f5cc6959e5b76adb3388583c: bun test experiments/durable-follow-up/portable-accessor.test.mjs -t 'Object.fromEntries consumes bounded' (1).
- 362ee97da386b7f211506362497e9bc73d155979: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs -t 'typed Object.fromEntries emits unchanged' (1). No fromEntries/var wire at these pins.

Braced var and prior capture wire, fresh-object enumeration:
- 80970872eeedaefb601c488f1e704ceb80de11ad: bun test experiments/durable-follow-up/lexical-callable.test.mjs (89); ledger bun check-braced-var-hoist-control.mjs ~/projects/.esm-proof-audit/80970872 (native shared prefix then hoisted undefined vs TDZ/no publication).
- a2a405edc74820bd574ea95e8dde9656e8045d8c: same coexistence command (186; actual old var-vs-let closure wire).
- e7bee8a1eb0c7569e9d9dafb17f46c1939e51fea: bun test experiments/durable-follow-up/portable-accessor.test.mjs -t 'snapshot own strings' (1).
- 99b10e2e80ffb74cd3af5a6a34485130567c1966: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs -t 'snapshot keys but consult' (1). No new enumeration/ordinary hoist wire here.

Authored checker, admission, runtime and publication negatives:
- 31df528119006d2383d044b6ab18a7becc0ed9bd: same coexistence command (188; ordinary hoist and lexical TDZ).
- 7a4e9a6fb10ec144b9d4bb41ef8216d24874c85e: same coexistence command (189; adds live own enumeration).
- node ecma-phase-negative-matrix.mjs --verify-wire-logs reran four checker/lowering/runtime rows and checked two freshly collected exact wire-suite logs; --verify-wire instead runs full suites again. See PHASE-NEGATIVE-MATRIX.md for bounded phase distinctions, exact recipes and artifact references. No official Test262 or theorem.

Live captured let and prior hoist-vs-TDZ wire:
- 46a1863e94d880d5979a834e0c9fc443ff6b6623: bun test experiments/durable-follow-up/lexical-callable.test.mjs (91); ledger bun check-live-hoisted-capture-control.mjs ~/projects/.esm-proof-audit/46a1863e (same values/different effects, real prior invocation read replay rejected).
- ceccc4f389a05735c9cc31a9947a54b03b631153: same coexistence command (190; earlier private nested function hoist vs lexical TDZ). No new captured-write wire claim.

Captured vs callable TDZ, previous live-cell wire and fresh-object coercion:
- a4de5f0af007b837b261f3a9d959b9117d784d43: bun test experiments/durable-follow-up/lexical-callable.test.mjs (92); ledger bun check-two-tdz-entry-controls.mjs ~/projects/.esm-proof-audit/a4de5f0a (native equal prefixes, model-only entry distinction), also in expanded phase matrix.
- b0cc398c49bc1e61e15e80cd31216bdf3da35a3f: same coexistence command (191; previous live capture, not new captured TDZ).
- 64473a119b8204fa468c9af74fbf3fc7b59c9f19: bun test experiments/durable-follow-up/portable-accessor.test.mjs -t 'ordinary ToPrimitive fallback' (1).
- 1472c16990ef824c7381e9bfe03bf42f171e1e3e: bun test experiments/durable-follow-up/typescript-generator-port.test.mjs -t 'typed ordinary coercion observes' (1).

Recovered captured TDZ and earlier failure wire:
- 3c17baf094e95bd2be3afe7258fb41e0942d42ee: bun test experiments/durable-follow-up/lexical-callable.test.mjs (93); ledger bun check-captured-tdz-recovery-control.mjs ~/projects/.esm-proof-audit/3c17baf0 (varied offsets, retained prior effects and exactly one helper return; also a phase matrix row).
- 4ff7ebca2b45e9006468e579fd31ceac806b29f4: same coexistence command (192; previous captured vs callable TDZ, not recovery).

Exact recovery wire and independent translator challenge:
- f2686e444d79bad09ecda14afd01bba262a804f1: same coexistence command (194); recovery pins 3c17baf094e95bd2be3afe7258fb41e0942d42ee; f70ed39397fcf34ed900f08b608ab8f8b22621de is previous bounded ToPrimitive lane at 64473a119b8204fa468c9af74fbf3fc7b59c9f19 and 1472c16990ef824c7381e9bfe03bf42f171e1e3e, observed co-resident in the exact f2686e4 run (not an independently rerun full f70ed39).
- Ledger bun check-captured-tdz-recovery-control.mjs ~/projects/.esm-proof-audit/3c17baf0 (one modeled instantiation per activation and wrong-phase genuine entry replacement refused); node ecma-phase-negative-matrix.mjs --verify-wire-logs rechecks all eight rows (six local and two exact earlier wire logs).
- e3366ce141567bc5decc9bd49286b5acb36fc0ff: bun test experiments/durable-follow-up/ordinary-translation-witness.test.mjs (1); ledger node check-expression-translation-challenges.mjs (5 independent finite same-result counterfactuals) and bun check-ordinary-witness-counterfactuals.mjs ~/projects/.esm-proof-audit/e3366ce (all 5 actual emitted structural challenges and declaration-only scope control). No source eval, formal compiler proof or execution authority.

Pending independent repetition: witness/2 59aade0027b82f1341b1b8d065c1ce264f4e14 separate source/target projections, and 893578dbfb0e7acc17bab5c3e5d501870ab01ac0 witness/1 receiver fixture. Do not equate structural or model evidence with proof; full wire check running.

Independent abrupt translation challenge:
- 59aade0027b82f1341b1b1b8d065c1ce264f4e14: bun test experiments/durable-follow-up/ordinary-translation-witness.test.mjs (2).
- Ledger node check-abrupt-translation-obligations.mjs (128 native terminal controls, four killed model mutants); bun check-abrupt-translation-obligations.mjs ~/projects/.esm-proof-audit/59aade00 (two real witness/2 artifacts with equal public outputs and distinct pending throws).
- 893578dbfb0e7acc17bab5c3e5d501870ab01ac0: same coexistence command (195; actual witness/1 before separately registered wire admission). New witness/2 is not transported here.
- ABRUPT-TRANSLATION-OBLIGATIONS.md has exact model/relation preconditions and sequencing obligations; no proof kernel, parser/runner correctness, or arbitrary semantics theorem claim.

Next async witness audit prep:
- Ledger node check-continuation-substitution-model.mjs (12,800 source/target finite transition comparisons, 704 accepted, 5 killed mutants). ASYNC-CONTINUATION-SUBSTITUTION.md defines capture-avoiding owner/activation/site/occurrence relation, cleanup precedence and prefix obligations; no proof or runtime/admission claim.
- 14550bec6e2eec19ca6fba9cd1aaec41157a8785 detached exact witness/2 wire: same coexistence command (196).

Direct async selected-owner structural witness:
- d044e387e440bcff19e54fcd5c2016dd1bc028a8: bun test experiments/durable-follow-up/async-translation-witness.test.mjs (1); ledger bun check-async-witness-selected-owner.mjs ~/projects/.esm-proof-audit/d044e387 (equal-result dormant mutation, active divergence, wrong owner/site/lexical selector, actual stale receipt, unaffected sibling scope).
- node check-continuation-substitution-model.mjs reran (12,800). ASYNC-CONTINUATION-SUBSTITUTION.md now specifies the shortest live commuting-square proof/bridge step, not a claim it was done. No new wire or formal kernel.

Actual direct-async commuting bridge and finite decision:
- d044e387e440bcff19e54fcd5c2016dd1bc028a8: ledger bun check-direct-async-commuting-square.mjs ~/projects/.esm-proof-audit/d044e387 --certificate > /tmp/esm-direct-async-certificate.log. Checks 111 real scripted runs (110 closed-domain + replay control), six projected transitions each, exact before/after frame/cell/owner/read/event observations and stale refusal.
- Ledger node verify-direct-async-finite-table.mjs /tmp/esm-direct-async-certificate.log confirms all 110 finite scalar projections and rejects four table mutants. Not proof/authority; no arbitrary schedule or activation identity claim. Integration branch still precedes the async witness at this check.
- fb0d5ebb58be6e048b3207648d5256219516e36a: same coexistence command (197; actual optional direct async witness beside independently registered receipt lanes). Targeted instrumentation check-direct-async-wire-projection.patch (1 additional pass); node compare-direct-async-wire-projection.mjs SOURCE_LOG WIRE_LOG compares three real outbound terminal/observation/delivery checkpoint projections with independent source predictions (both branches/rejection). See ASYNC-CONTINUATION-SUBSTITUTION.md for exact rerun flags and separation of evidence.

Pending extracted sibling intrinsic Promise seam audit:
- Ledger node check-sibling-promise-source-model.mjs runs independent authored source-level FIFO and native controls (four visible cases and two deliberate mutants). Expected sibling visible order [1,2,22,11,99]. Actual reducer/SCC pin is pending; no new registration or wire evidence until separate exact checks.
- 4f6db663770fcf73710165774f46244bed52dfb5: bun test experiments/durable-follow-up/intrinsic-reaction-interleave.test.mjs (1); ledger bun check-sibling-promise-reference-bridge.mjs ~/projects/.esm-proof-audit/4f6db663 (3 source-lowered reference compositions, exact FIFO/stage/scalar projection, native success/reject/recover). Ledger node check-sibling-promise-source-model.mjs reran (4 native-observable controls, 2 killed mutants). No new linked wire; earlier 4caea3f and 863f125 retain their separately tested scope.

### Linked intrinsic sibling DAG (independent exact audit)

- RPC pin `24d0b2bd66075a6718b10281f91c289797d3a0c4`, detached at `~/projects/.esm-proof-audit/24d0b2bd`: Bun `experiments/durable-follow-up/intrinsic-reaction-interleave.test.mjs` **2/2**, including actual local Cap'n Web HTTP batch with in-memory fetch plus native and prefix replay. Earlier `227bbf2` remains historical negative evidence, not present profile status. Full combined integration pin not audited here.
- From this ledger folder run `bun check-linked-intrinsic-dag-frontier.mjs ~/projects/.esm-proof-audit/24d0b2bd`: independent source-derived stage tapes, 24 jobs and entry pending counts, both initial owners ready; success remains pending 2 until right settles, then 1 until left settles and publishes 100. On right rejection 42, entry stays unpublished while already-reachable left completes its suffix. Five admission negatives cover fixture-reply options, added sibling dependency changing initial readiness, and competing double rejection outside profile.
- Evidence covers this bounded closed linked profile, not arbitrary Promise/ESM SCC schedules, durability, runtime authorization delegated by a static descriptor, or formal proof.

### Competing internal sibling rejections

- Exact detached `d6c8b0a473b33b6a6c05051b7f40008cfe67c29a` at `~/projects/.esm-proof-audit/d6c8b0a4`: focused `intrinsic-reaction-interleave.test.mjs` **3/3**, including native ESM, linked local Cap'n Web and prefix replay.
- Run `bun check-competing-intrinsic-rejection-order.mjs` for six independent authored native Promise ordering controls (shallower first; equal-depth request order breaks ties), then `bun check-competing-intrinsic-linked-bridge.mjs ~/projects/.esm-proof-audit/d6c8b0a4` for 36 exact scheduled linked jobs across four modes. Compare pre/post latch and independently settled leaf caches; replay cannot substitute the genuine late leaf's complete reason/origin for the entry latch (four failures), and the failed entry never publishes. Prefix replay is not durable storage, authenticated replay protection or proof.
- Earlier consolidated integration `922fe9126ee9939123af984688d39f862b548575`, detached at `~/projects/.esm-proof-audit/922fe912`: exact `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` **199/199**, 0 failures (53.53s suite). Includes linked one-or-zero-rejection sibling DAG and reference-vs-linked admission, not competing rejection profile.

### Intrinsic dependency diamond

- Exact RPC `a1df2c8a205ab3d23fb657f4c7b3ed44d10b1679`, detached `~/projects/.esm-proof-audit/a1df2c8a`: focused `intrinsic-reaction-interleave.test.mjs` **4/4**, including real local Cap'n Web, native and replay.
- Rerun `bun check-intrinsic-diamond-bridge.mjs ~/projects/.esm-proof-audit/a1df2c8a` from this folder. Independent source-only graph/queue model checked 24 scheduled jobs across success, shared dependency rejection, and left rejection: initially only shared ready, successful shared release enables both dependents, shared failure prevents either body, left failure leaves the already-ran right trace intact but suppresses the entry. Three wrong-ready-owner prefix mutations and three source control back edges refused. Bounded authored traces and projected live frontiers; neither scheduler theorem nor general ESM/authority/effect claims.
- Prior consolidated competing-sibling RPC pin `8bae865f3b61927c7cb7fed9db77f4a35806fff3`, detached `~/projects/.esm-proof-audit/8bae865f`: `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` independently **200/200**, 0 failures (52.92s suite); covers /2 competing wire, not newer /3 diamond in the mixed suite.

### Ordered SCC condensation

- Exact `a27859ff928856bed502bc0ab1c509c054f8e3e8` detached at `~/projects/.esm-proof-audit/a27859ff`, focused `intrinsic-reaction-interleave.test.mjs` **5/5**, including local Cap'n Web, native source control and replay.
- Independent `bun check-intrinsic-condensation-bridge.mjs ~/projects/.esm-proof-audit/a27859ff` parses the exact simple source import declarations separately and computes its ordered DFS back edge/root, local early allocation and live read. Matches three real initial readiness/cell/graph projections and terminal traces; accepted tail literal, catchable-language-class ReferenceError in the corresponding uninitialized imported read (no entry export), and same binding initialized under alternate true DFS order. Three prefix rejections when both real component members falsely claim the opposite, otherwise genuine root. Native comparison is on external effects/status; projected machine roots are internal evidence, not native internal observation or a proof. Narrow one-pair condensation, not general SCC admission or durable replay.
- Consolidated diamond exact `37c28150fe893aa894f3c572167389fcde62cbc1` detached `~/projects/.esm-proof-audit/37c28150`: exact coexistence command independently **201/201** (54.15s suite). Includes mixed-wire dependency diamond; its SCC successor was checked focused, not in this consolidated revision.
- Consolidated SCC exact `985bc6de17099e14f01193b690e77667c9c575ef`, detached at `~/projects/.esm-proof-audit/985bc6de`: `PRIMITIVES_REPO=~/projects/primitives.org.ai bash experiments/durable-follow-up/run-coexistence.sh` independently **202/202**, 0 failures (53.64s suite), includes authored order/real root over mixed loopback wire. No production or general scheduler claim.
- See `LANGUAGE-CONVERGENCE.md` for independent design prioritization, minimum proof API, and a separately implementable bounded ordered graph certificate seam. This is a plan, not additional conformance or proof evidence.

### Independent ordered graph certificate (bounded)

- `check-ordered-condensation-certificate.mjs` independently extracts the narrow authored fixture import syntax and verifies a finite enter/edge/leave certificate, including exact per-module request ordinal and UTF-16 source start, correct ancestor edges, full traversal, canonical imported cell, ready set and initial dependency wait. It looks at exact artifact claims and observed initial runtime state only after accepting the separate certificate. This is graph evidence, not certification of other statements or execution permission.
- Exact `a27859ff928856bed502bc0ab1c509c054f8e3e8` worktree and component sources materialized byte-for-byte from `985bc6de17099e14f01193b690e77667c9c575ef`'s `intrinsic-condensation-wire/*` manifest slice each pass **3 source/target certificates and 13 negative checks**. Source pins are the same component, not independent implementations. The held-out alternate root reads newly initialized value 9 and observes `[2,1,3,33,9,11,99]`; original-tail real binding still begins uninitialized. Wrong wait, back edge tagged as seen, wrong live cell, statically different duplicate request (same graph membership), and cross-root certificate are refused.
- Re-run from this directory with `bun check-ordered-condensation-certificate.mjs ~/projects/.esm-proof-audit/a27859ff '@'$HOME/projects/.esm-proof-audit/cert985.9y5ERt/intrinsic-condensation-wire`; second path is the staged exact manifest slice. The earlier exact full-wire evidence remains 202/202; these new certificate checks do not run over RPC and are not installed as enforcement or an independent proof kernel.

### Owned record and unchanged TS emit

- Detached `b8bea54cc97d04168ec71d5bb5682fc9253f62c5` bounded object substrate focused `owned-record.test.mjs` **1/1**. Detached `0a70c75e31d1738fb69f72c42aceaed700e3f2cb`, exact `typescript-static-linker.test.mjs` **13/13**, includes local Cap'n Web through its pinned record runner, exact compiler output bytes and TS classification. This is focused wire, not a consolidated integration rerun.
- Run `bun check-owned-record-relation.mjs ~/projects/.esm-proof-audit/{b8bea54c,0a70c75e}` from this ledger folder: independent authored relation with one private allocation, pre-body ModuleVar undefined vs handwritten lexical TDZ, nested inner assignment before reverse-map write, scalar reads and return; four live projections plus replay/readout rejection. Two valid handwritten programs return/observe the same values while swapping genuine write order; varied actual TS input adds Frozen=33 and unchanged checked output runs directly; default/no-emit TS1294 and checked-but-unsupported emit are separately rejected. No general object semantics, native internal write visibility, whole-TS proof, object capability publication or authority claim.

### Owned alias identity plus consolidated /1 wire

- Detached `e2543880b9d53b589841752b1579b94c14cfab15` at `~/projects/.esm-proof-audit/e2543880`: exact coexistence command independently **203/203**, 0 failures (54.82s). Includes mixed-wire unchanged TS enum and handwritten record /1, not the later alias /2.
- Detached `451db1c4459b9e536d30084422ae49e5e9885a9e` at `~/projects/.esm-proof-audit/451db1c4`: focused `owned-record.test.mjs` **2/2** including actual local Cap'n Web, alias /2 and separate flat TS namespace merge /1.
- `bun check-owned-alias-bridge.mjs ~/projects/.esm-proof-audit/451db1c4` independently checks four joined lexical tape instances. Shared alias vs copied record and collapsed private identities can return identical scalar effects, but diverge in an independent identity journal. Actual legal retarget of one IIFE to an independent equal-valued allocation has equal terminal scalars in a held-out masked pair; the distinct write target is visible in the modeled journal, and swapping exact prefixes fails. The separate two authored native comparisons observe only scalar behavior; the linked journal projects private identity by lexical allocation, not publicly transferable heap handles. No general heap theorem, formal kernel or production promise.

### Nested owned record presence/reopen

- Detached `e452a1bbd5d683a17dda1eb5ac31c94f16edde8e`, focused `owned-record.test.mjs` **3/3** including local wire, native source and replay for /3 nested records and nested emitted namespace. Covers restricted child-ensure/reopen only.
- From here `bun check-owned-nested-bridge.mjs ~/projects/.esm-proof-audit/e452a1bb`: independent identity and own-presence relation, three exact target programs plus two separate native model controls. Removing a real explicit undefined write preserves all scalar outputs while changing child replacement classification from own undefined to missing; replay rejects substitution. Equal-valued children have separate allocations; reopening one keeps identity and writes once; independent held-out sibling value 17 stays untouched. Journal IDs are scoped and projected by paths, not an externally usable capability. Finite evidence only, no heap formal proof or environment additions.
- Prior consolidated alias /2 and TS flat-merge /1 `b498a645b6778e7ee9246128290da77c9dc0dbfb` at `~/projects/.esm-proof-audit/b498a645`: exact coexistence command independently **204/204**, 0 failures (54.85s). Does not yet include nested /3 in mixed suite.

### Owned callable object identity

- Exact `d253bdcbfd7b069dd685d299ee6d007049c9f3ed` at `~/projects/.esm-proof-audit/d253bdcb`: detached `owned-record.test.mjs` focused **4/4** (includes local Cap'n Web, callable /4 and unchanged emitted TS function/namespace fixture). Earlier profiles also pass this focused test. Does not settle general function object properties or calls.
- Independent `bun check-owned-callable-bridge.mjs ~/projects/.esm-proof-audit/d253bdcb`: three live identity and call/write order projections, three authored native model controls, two rejected independent model mutants. Calls before and after ordinary mutation use the original descriptor; two real hoisted equal-result declarations give indistinguishable scalar traces after redirecting exactly one call, but call identity journal differs and a substituted prefix fails. Native controls don't expose internal identity journal. Finite observational/model evidence, not formal implementation proof, artifact provenance or execution authority.
- Prior consolidated nested /3 wire at `c22ab27ba688dbe2dd823e53930fbafba15942a1`, detached at `~/projects/.esm-proof-audit/c22ab27b`: exact coexistence command independently **205/205** (54.62s), zero failures. Does not contain later callable /4 mixed suite.

### Owned ordinary numeric callable frames

- Detached `43fcf54ee14146f36c5881b61ff58075f823296c` at `~/projects/.esm-proof-audit/43fcf54e`: focused `owned-record.test.mjs` independently **5/5**, includes /5 narrow numeric two-arg frames, native, exact lowered TS fixture, local loopback and replay. This is not full argument or execution semantics.
- Run `bun check-ordinary-owned-frame-bridge.mjs ~/projects/.esm-proof-audit/43fcf54e`: three actual source-frame projections, ordered actual argument lists and selected owned read journals. Same scalars but changed legal equal-valued defining-object read yields a different journal and swapped prefix refusal. Early false-arm invocation before any own property exists verifies lazy selection. Separate finite model checks four native lexical-parent returns, refuses an ambient read, distinguishes wrong evaluation order in its log (not a native internal observation) and incorrectly snapshotting parent cell. Target bridge does not claim generic parent lexical cells beyond the exact defining-name field path.
- Prior consolidated callable /4 and byte-exact function namespace merge `41bbbff614a5ee21d90999f5cdaa75d5aa7e32ea` at `~/projects/.esm-proof-audit/41bbbff6`: exact coexistence command independently **206/206**, 0 failures (55.05s). Not the /5 mixed suite. No proof kernel, provenance, production or full parity claim.

### Bounded receiver-bearing references

- Exact `0f981dd1bd4a702f03c32451ab4bd2e071a4f2bb` at `~/projects/.esm-proof-audit/0f981dd1`, focused `owned-record.test.mjs` **6/6** (includes /6 local wire, native and replay). Method slot installation/extraction and strict callable-only raw scopes are still bounded.
- Local independent `bun check-owned-receiver-bridge.mjs ~/projects/.esm-proof-audit/0f981dd1`: four linked cases + five authored native scalar controls of separate reference model. Target and receiver equality partitions separate late slot replacement from extracted callee and current receiver; no strict receiver error unless branch needs its own field. Held-out equal-valued true receiver change preserves scalars but not reference-identity journaling; prefix substitution refused. Capture support is independent model-only (not actual admitted general lexical capture). No kernel theorem, native internal read assertion, authority or durability claim.
- Earlier consolidated owned /5 ordinary numeric mixed wire exact `4e78edc68bbedb822c2d7b91a706439887625e17` at `~/projects/.esm-proof-audit/4e78edc6`: exact coexistence command independently **207/207** (56.02s), 0 failures; not subsequent receiver /6 mixed path.

### Saved member selection before argument effects

- Detached `9c74e56e9f826f9a79c3667f61e0d1aa4eea8bec`, `~/projects/.esm-proof-audit/9c74e56e`, focused `owned-record.test.mjs` independently **7/7**, including /7 native/loopback/replay of saved callable and saved scalar.
- `bun check-saved-member-order-table.mjs saved-member-order-table.json` covers 18 exhaustive combinations of saved old/new/scalar × installed old/new/scalar × argument finishes/throws, with native authored strict member expressions and separate finite tag/decision checking. Lookup before effects, argument-abrupt completion over callability, and callability of saved value only. Mutants relooking up slot, failing callability before arguments and duplicate-domain rows rejected. Table is finite conformance, not universal proof; throwing argument is table-only, not claimed /7 support.
- `bun check-linked-saved-member-order.mjs ~/projects/.esm-proof-audit/9c74e56e` checks four exact target journeys against separate limited source selection/effect interpretation. Held-out pair reverses genuine old/replacement frame order with only identical scalar effect/result; prefix from alternate source refuses. Noncallable saved value still runs own slot install then throws, without publication. Internal receiver/call event identity is target evidence, not native internal observation. No authorization, kernel or durable runtime proof.
- Prior consolidated /6 receiver wire exact `0e80cdfaedf5ac9d13aef59602b09066704508f8`, detached `~/projects/.esm-proof-audit/0e80cdfa`: exact coexistence command independently **208/208**, 0 failures (55.22s); includes member/detached cases, not /7 mixed.

### Shared MemberCall completion and prefix refinement

- Detached `442cd493d4e5fcb41965a17fc0fd73a8bb13192b` at `~/projects/.esm-proof-audit/442cd493`, exact `bun test owned-member-call.test.mjs owned-record.test.mjs` from its follow-up directory **9/9**, including newly real /7 abrupt second argument over local wire with prior mutation and no frame or publication. Earlier ledger “argument throws table-only” is historical to 9c74e56e.
- Independent bounded `bun check-member-completion-refinement.mjs ~/projects/.esm-proof-audit/442cd493`: **340** exact shared reducer event/state/completion traces (four receiver lookup outcomes × all lists of length 0–3 over read/write/throw/write-then-throw); independently defined source first-abrupt prefix oracle. Two held-out real linked abort sources differ in slot-install target but have the same output/status and observed [7]; exact linked replay refuses substitution. Existing deterministic loopback is not durable/authenticated replay.
- General proof obligation (unchecked): assume related reference operations return either related abrupt completions or matching immutable receiver/target pair, each argument operation is deterministic and preserves related states and equal prefix effects up to the first abrupt completion, and equal saved targets imply same IsCallable. Induct on remaining argument syntax, threading mutable related stores and normal returned values while keeping saved pair invariant. Base with normal list evaluates IsCallable on saved target; successful dispatch introduces matching frame with accumulated values in source order. Abort branch returns same abrupt payload/origin with prefix effects and no frame, irrespective of later syntax/runtime state. Lookup abort never enters argument induction. Invocation's own behavior is a separate obligation. Tests check finite instances of this judgment; no Lean or kernel run and no general parser/lowering/authority theorem.
- Prior /7 mixed wire `4928e16044fb4c6dfbde4cfe20601f1dea3e8a1b`, detached `~/projects/.esm-proof-audit/4928e160`: exact coexistence command independently **209/209** (58.84s); includes saved member and same-slot argument effects, not the 442cd493 shared reducer/abrupt extension in mixed wire.

### Data-only ordinary prototype lookup

- Exact `b2936ba07a0e1c36c164173167a6d4cfad29a94c`, detached at `~/projects/.esm-proof-audit/b2936ba0`: focused `owned-record.test.mjs` independently **9/9**, includes /8 native/loopback/replay and successful same-target/different-receiver plus strict detached failure.
- Run `bun check-linked-owned-prototype.mjs ~/projects/.esm-proof-audit/b2936ba0`: 27 independent native/data certificate rows (absent, present undefined, present scalar at each of three objects), three mutation refusals, two actual linked hierarchy routes. Snapshot/alloc topology and reference receiver/target partition match model, not a claim actual internal lookup walk observed. Genuine left→middle→base vs left→base yields identical scalar outcomes, different actual prototype allocation/journal, swapped prefix refused. Lexical own-undefined shadows ancestor; hidden target callable identity and original receiver remain separate. Scope: finite closed, immutable prototype, data-only. No accessor, Proxy, host capability or theorem claims.
- Exact earlier consolidated /7 shared abrupt wire `2c32bb4a0fa2479c80c46f476b5232beda4a5eab`, detached `~/projects/.esm-proof-audit/2c32bb4a`: coexistence command independently **210/210**, 0 failures (56.81s), not the later /8 mixed suite.

### Owned descriptor-aware inherited getter

- Exact `c6b136d317eb8abdc14cc414a1c2ee24d468f155` at `~/projects/.esm-proof-audit/c6b136d3`: detached focused `owned-record.test.mjs` independently **10/10** with local Cap'n Web, native and replay. Covers bounded descriptors only.
- `bun check-linked-owned-getter.mjs ~/projects/.esm-proof-audit/c6b136d3` independently checks four target projections and two separately authored native descriptor controls. Getter original receiver and actual holder distinct; two genuinely different holder graphs preserve scalar result/trace and fail swapped prefix. First argument installation precedes tagged getter throw 42, with no new ordinary caller frame/publication; getter-only write rejects without invoking getter. Own undefined shadows inherited data and absent projects the same scalar as undefined where selected. Independent model compares only observations and projected target identity partitions, no native internal route assertion, generalized accessors or proof theorem.
- Prior exact mixed /8 prototype wire `33764b1a1b88597e9fd37252d4dd354e3ce7979b`, detached at `~/projects/.esm-proof-audit/33764b1a`: exact coexistence command independently **211/211**, 0 failures (56.89s); does not include later /9 mixed.

### Owned setter dispatch and preserved prethrow store

- Exact detached `f583bd5eec2c94712c87ea21bf9f7c17fbc84651` at `~/projects/.esm-proof-audit/f583bd5e`: focused `owned-record.test.mjs` **11/11**, including local Cap'n Web, native, replay and getter-only negative.
- `bun check-linked-owned-setter.mjs ~/projects/.esm-proof-audit/f583bd5e`: five exact linked lifecycles plus twenty finite native/source-relation outcomes. Bounded extensible/writable data slot path vs inherited descriptor dispatch; RHS getter completes exactly once before setter, receiver distinct from descriptor holder and consistent through write. Assignment evaluates to original RHS despite differing normal setter returns. Tagged setter throw 42 retains receiver's earlier raw write; no subsequent scalar publication and alternate valid earlier write (9 vs 31) cannot substitute prefix despite equal terminal results. Getter-only assignment raises TypeError without invoking getter. Checked queue/effect projection means ordered target signals and terminal absent export, not native internal queues or a state persistence theorem.
- Earlier consolidated /9 getter mixed wire exact `21151670e842cb1c5c7dc1c603e0e493668bf840` detached at `~/projects/.esm-proof-audit/21151670`: coexistence command independently **212/212** (57.34s), 0 failures. No /10 in that mixed revision. No full OrdinarySet or formal theorem claim.

### Single Reference compound update

- Exact `07dbf0c9d5b3bb8f6c6dc0b8bcd09a4057ee3cfd` at `~/projects/.esm-proof-audit/07dbf0c9`: focused `owned-record.test.mjs owned-member-call.test.mjs` independently **14/14**, including /11 local wire/native and direct stage reducer.
- `bun check-compound-update-refinement.mjs ~/projects/.esm-proof-audit/07dbf0c9` independently matches **256** finite shared-reducer traces from an ordered first-abrupt relation (all failure masks across five callbacks × two receivers × two operand pairs), and five exact linked projections. Actual Get/RHS/Set each stops correctly, setter receives original receiver, returned sum 8/13 differs from store 18/23. Distinct prethrow writes 8 and 18 give same failure/trace/no export but swapped replay refuses. Reference/Add failures in finite direct model only; not broad /11 coercion claims. `OWNED-MEMBER-REFINEMENT.md` consolidates runnable /8–/11 checks, explicit observer projection and model-to-code vs unchecked proof obligations.
- Prior mixed /10 setter exact `69a0a6eb333e87a607cba77b6c5bdea78900c2d4`, detached `~/projects/.esm-proof-audit/69a0a6eb`: exact coexistence command independently **213/213**, 0 failures (59.80s); no /11 mixed claim at this revision.

### Base construction model and compound mixed wire

- Exact detached /11 mixed `10a5b3b22de8b8818b74806341a77bc93395cb72` at `~/projects/.esm-proof-audit/10a5b3b2`: exact coexistence command independently **214/214**, 0 failures (57.14s), actual mixed bounded compound update and abrupt behavior.
- `bun check-class-construction-model.mjs`: independent **32** finite modeled and native source outcomes (ready/TDZ, throwing field initializer, throwing constructor after private write, argument values, ordinary method using the original instance). Compare exported binding availability and explicit effects with native; terms for allocation, initializer, writes and receiver/method-holder are model-only. Construction abort never publishes/opens later method, yet does not erase observed side effects. No new linked class implementation covered by this check, no broad derived/super/class protocol claim, no formal theorem.

### Linked base Construct

- Exact `7efe575dba3e8f3dc16d62827a4095d26c4829ee` at `~/projects/.esm-proof-audit/7efe575d`: detached focused `owned-record.test.mjs` **13/13**, including actual local wire /12, native and replay; not a consolidated mixed audit.
- `bun check-linked-base-construction.mjs ~/projects/.esm-proof-audit/7efe575d`: independent earlier 32 native/finite model controls plus four live graphs. Class binding starts uninitialized; fresh instance receivers share one distinct prototype, and subsequent methods preserve target/receiver partition. Two distinct primitive constructor returns give the same public result as intended; genuine prethrow writes 9 and 19 yield identical prior visible trace / typed failure/no binding, but distinct journal and replay refuses substitution. Broader field initializer/TDZ execution not claimed for /12; explicitly scoped model. Composition checklist in `OWNED-MEMBER-REFINEMENT.md`. No formal implementation, authority or durable replay theorem.

### Derived one-super Construct

- Exact detached `5dfcac2d776117c4bd26596030e0d9692f61405d` at `~/projects/.esm-proof-audit/5dfcac2d`: focused `owned-record.test.mjs` independently **14/14**; local Cap'n Web, native, replay, and narrow two-module emitted fixture.
- `bun check-linked-derived-construct.mjs ~/projects/.esm-proof-audit/5dfcac2d` runs four actual projections plus 32 owned-independent native source controls. Matches actual invoked Base vs retained Derived newTarget, original prototype, stable receiver through super/this/final bind and inherited method call. Pre-super this read/write case rejects progression without Base; real Base writes raw11/14 under derived newTarget then throws 42, preserving effect prefix and neither derived this nor final instance/export. Identical scalar outcome but altered real prior write fails cross-prefix. Only one-level/one-successful-super profile; no generalized initialization or theorem.
- Prior consolidated /12 base Construct wire exact `8f11951f9e19fb0a465fbfe3c3f61ed2ee9c2cfa` at `~/projects/.esm-proof-audit/8f11951f`: exact coexistence suite independently **215/215**, 0 failures (57.55s), not subsequent /13 mixed.

### Closed super method Reference

- Exact detached `954112f33dd5ef662eb04cec9f4219fea2d2be98` at `~/projects/.esm-proof-audit/954112f3`: focused `owned-record.test.mjs` independently **15/15**, including /14 actual local Cap'n Web, emitted TS and native/replay.
- `bun check-super-property-reference.mjs ~/projects/.esm-proof-audit/954112f3`: four real projected Super cases and sixteen independent native controls. Original receiver differs from HomeObject, start is lexically bound parent's prototype and actual Base target distinct from override. Detachment preserves HOME/lookup start but supplies undefined receiver; base method that ignores receiver succeeds, base actual receiver read fails TypeError without publication. Held-out genuine equal-valued receiver swap preserves scalar outputs but changes exact prefix, so replay refuses. Closed parent lookup/one-level graph; no arbitrary super mutation, accessor or formal proof.
- Prior exact /13 mixed `69d7c3c2e114a0073f82c0c14b81381e16204af2` at `~/projects/.esm-proof-audit/69d7c3c2`: coexistence command independently **216/216**, 0 failures (60.88s), actual derived newTarget/this over mixed wire; not later /14 mixed.

### Consolidated lexical super

- Exact /14 mixed `b2cc651b2cbccbfc70316e6eb5d09870a198b9d4` detached at `~/projects/.esm-proof-audit/b2cc651b`: exact coexistence command independently **217/217**, 0 failures (66.39s). Confirms local mixed lexical super, not /15.

### Lexical private class brand

- Exact detached `abb0ea5b92a71dad3cc64d33b35daa7f4e0b2192` at `~/projects/.esm-proof-audit/abb0ea5b`, focused `owned-record.test.mjs` independently **16/16**, including /15 supported local wire and native/checked-emitted examples.
- `bun check-linked-private-brand.mjs ~/projects/.esm-proof-audit/abb0ea5b`: four actual source/linked cases and sixteen independent native controls. Lexical declaration token, not private spelling or public/selected scalar equality, distinguishes class brands. Matching borrowed receiver works; wrong brand and an unbranded object with inherited method produce outer effects then TypeError/no publication. Held-out matching-class substitute produces same exact prior trace yet succeeds; old prefix cannot substitute. Target selected journal has no private value field and snapshot no private key, not a general confidentiality or noninterference claim. No formal proof, generalized brand reflection or cross-platform release.

### Multiple lexical brands on one derived receiver

- Exact detached `69c6f68a9ba6034607c0a5defd238f0b396f6493` at `~/projects/.esm-proof-audit/69c6f68a`: focused `owned-record.test.mjs` independently **17/17** including /16 local wire, native, typed fixture and replay.
- Independent `bun check-derived-private-phases.mjs ~/projects/.esm-proof-audit/69c6f68a`: five exact linked cases plus sixteen authored native brand probes that only examine their own local fixture objects. Distinct same-spelled equal-valued lexical brands on same receiver, Base install/write before derived-this then Derived install/write, Base-only borrowed method reject. Base writes then aborts with original Derived newTarget and no Derived brand/this/publication. Changed genuine prethrow input (11 vs 14) does not change scalar failure but invalidates old prefix. Checks projected private event schema suppresses value, not general confidentiality. Model does not establish full language, proof kernel or runtime authority.
- Prior exact /15 mixed wire `4f6ead60e33fedca75f9867d7cb3c8435d4d0c94` detached at `~/projects/.esm-proof-audit/4f6ead60`: coexistence independently **218/218**, 0 failures (62.87s). Does not include later /16 mixed.

### Mixed derived private and native property key controls

- Exact /16 mixed `fe01c6bd2d740241e2df6b2b9ccfd1f1016a1ded` detached at `~/projects/.esm-proof-audit/fe01c6bd`: exact coexistence command independently **219/219**, 0 failures (60.40s), includes mixed dual lexical brands and partial Base abort. No /17 mixed claim.
- `bun check-property-key-source-model.mjs`: 100 finite authored native pairs for Number/string aliasing and allocation identities of two equal-description Symbols, plus one captured receiver/key conversion control. Uses native strict *simple assignment* and a modeled private symbol token; no claim arbitrary coercion or compound-update behavior. /17 target support pending independently verified pin.

### Owned property key identity

- Exact detached `fabe18a195656d257fa3ae3db933cee5d073a23f` at `~/projects/.esm-proof-audit/fabe18a1`: focused `owned-property-key.test.mjs owned-record.test.mjs` independently **19/19**, including /17 local wire, native and replay.
- Independent `bun check-linked-property-key.mjs ~/projects/.esm-proof-audit/fabe18a1`: 100 exact direct equivalence checks limited to admitted safe integers/strings and two local identical-description Symbols, four unsupported direct numeric values refused. Three actual linked programs verify distinct Symbol identities, numeric/string overwrite on one canonical property, same receiver and once-saved key across argument mutation vs next lookup; held-out same scalar retarget to an equally returning alternate method fails prefix replay. Snapshots carry no raw Symbol descriptions. Earlier 101 separate native controls include conversion object in simple assignment; that one is not admitted /17 behavior. Further key/descriptor/ordering invariant checklist in `OWNED-MEMBER-REFINEMENT.md`. No generalized coercion, host or proof claim.

### Bounded ordinary OwnPropertyKeys projections

- Exact detached `49771df9ec5335c1a8c0bb5d85a32b44e8513cd3` at `~/projects/.esm-proof-audit/49771df9`: `owned-property-key.test.mjs owned-record.test.mjs` independently **21/21**, includes /18 local wire and native.
- `bun check-linked-own-key-order.mjs ~/projects/.esm-proof-audit/49771df9`: **33** finite native/independent expected/actual helper rows with index boundary through `4294967294`, exact other strings, same-description distinct ordered Symbols, overwrite idempotence and delete/reinsert; **28** exact linked Boolean queries across two valid programs, query publishes index and match not raw keys. Held-out query slot 10 vs 9 yields same complete scalar trace but distinct journal and cross-prefix refusal. Inherited property absent from own query. No generalized Reflect/array return, ambient tokens, Proxy or theorem claim.
- Prior exact /17 mixed `8e84697f06f00abab21d47e1ea9b4a1992a206ca` at `~/projects/.esm-proof-audit/8e84697f`: exact coexistence command independently **220/220**, 0 failures (62.78s). Not /18 mixed.

### Consolidated own-key ordering

- Exact /18 mixed `b1be5777f461ab64f5d7e7731ed9cb9940da9f3a` detached at `~/projects/.esm-proof-audit/b1be5777`: exact coexistence command independently **221/221**, 0 failures (61.15s). Not /19 mixed.

### Bounded data descriptor transitions

- Exact detached `7ac9e4e96e3cce338348b51d809795c90355482c` at `~/projects/.esm-proof-audit/7ac9e4e`: focused `owned-record.test.mjs owned-data-descriptor.test.mjs` **21/21**, includes /19 local wire+native+replay.
- `bun check-linked-data-descriptor.mjs ~/projects/.esm-proof-audit/7ac9e4e`: **520** direct normalized descriptor helper rows vs independent model (including SameValue signed zero/NaN/undefined; that breadth is helper-only), **268** authored native define/strict mutation controls, **6** actual linked projections. SameValue redefinition differs from strict write refusal; own nonconfigurable delete fails, inherited delete succeeds without removing parent; prior effects/data unchanged after refused operations. Denied redefining value or enumerability yields identical public outcomes and byte-identical projected replay prefix. Replay accepts the common projection under either independently supplied envelope; not artifact identity/provenance. Strict Set reason yields a different prefix rejected on replay. No arbitrary descriptor coercion/ambient Object operations/formal proof claim.

### Owned integrity and extensibility

- Exact detached `b152ba0465e2d6e2c904922fca7b5ccf9d9f7718` at `~/projects/.esm-proof-audit/b152ba04`: `owned-record.test.mjs owned-data-descriptor.test.mjs` independently **23/23**, includes /20 actual local wire, native and replay.
- Run `bun check-extensibility-refinement.mjs ~/projects/.esm-proof-audit/b152ba04`: **56** finite composed native/model/exact-helper cases plus **8** linked source projections. Own descriptor existence controls admissible define; absent own slot never created on nonextensible receiver, including writable inherited slot via assignment. Existing writable update and configurable delete occur before tighter flags; re-add on nonextensible object fails without undoing delete. Seal tightens own configurability only; freeze additionally tightens own writability; parent remains extensible with untouched descriptor. Number-index order composed with descriptor membership in finite native/control rows. Matching projected errors/prefixes for failed new-own vs inherited Set may validate a common replay observation, not source provenance; actual pre-rejection deletion changes replay evidence. Bounded data-only checks, not a generalized integrity theorem.
- Prior exact /19 mixed `7d718369d47efcce68d93745fee57a62ac2c098f` at `~/projects/.esm-proof-audit/7d718369`: exact coexistence command independently **222/222**, 0 failures (63.68s); not subsequent /20 mixed.

### Independent finite ArraySetLength source oracle

- `bun check-array-length-source-model.mjs`: **2,917** bounded independent/native shapes, including sparse indices, every 4-index combination of absent/configurable/nonconfigurable, smaller/equal/larger lengths, old writable state and omitted/false/true requested writable flag. Check Reflect Boolean vs strict Object.defineProperty TypeError and final own-key shape; order of individual deletes is a model obligation, not native internal audit.
- Deletion proceeds downward until first actual blocked index; prior deletions remain, lower slots are untouched, length resets to blocked index+1, and requested writable=false applies on failed shrink. The held-out 7→1 case rejects wrong remaining length, restoring removed slots, failing to apply final writable=false, and reversing projected delete order. No target evidence from either Values or owned ESM in this model-only checkpoint, no coercion/array exotic completeness or formal proof.
- Exact prior /20 mixed `c252a7a85efcc5bad59b0351c00bfbed85094115` at `~/projects/.esm-proof-audit/c252a7a8`: exact coexistence suite independently **223/223**, 0 failures (68.14s). Covers bounded ordinary integrity, not newer array-exotic work.

### Shared array-exotic length and two adapter projections

- Exact `523690cc8eeeaa95b1d70b3567d60cc78a1401b1` detached at `~/projects/.esm-proof-audit/523690cc`: `owned-record.test.mjs owned-array-length.test.mjs` independently **23/23** incl /21 actual local wire/native/replay. Separate exact old Values `aa39d3bbbb01b588ce86029ff68da113c8d8efa7`: `portable-array-spread.test.mjs` independently **8/8**.
- `bun check-array-length-cross-adapters.mjs ~/projects/.esm-proof-audit/{523690cc,aa39d3b}` verifies **2,916** directly admitted core descriptor/delete-plan rows, **100** old Values protected-length artifact adapter rows, **3** actual closed ESM source projections, and rechecks **2,917** authored native source rows. Old Values artifact second stage represents strict assignment: read-only same-length assignment still rejects, unlike SameValue redefine by ESM Reflect. Therefore compare initial recurrence and corresponding downstream surface, not assert same raw schemas or broadened Values lowerer acceptance. Old source-lowering coverage remains its original fixture shapes.
- ESM Reflect returns false but continues with committed deletion/lock; ESM strict terminates with TypeError and same retained state shape. Genuine alternate strict blocker at index2 changes surviving keys and length while preserving terminal visible trace/error; prefix swap refused. Target reducer emits a descending delete plan; native observations attest final own state only. No cross-target general parity/proof/durability claim.

### Mixed array-exotic and independent cursor model

- Exact /21 mixed `95e082f74d365714f4b81b41f506ba9803d96270` detached at `~/projects/.esm-proof-audit/95e082f7`: exact coexistence command independently **224/224**, 0 failures (64.29s). Includes partial shrink/lock through actual mixed local wire, not /22.
- `bun check-array-cursor-source-model.mjs`: 35 bounded authored native/source-model cases. Ordered numeric cursor, current length check following partial shrink/lock; hole and explicit own undefined yield equal values while presence remains distinct; an already exhausted cursor is not revived by regrowth. Native spread forms values in order and supplies undefined; proposed bounded numeric exact-arity call gate may separately reject that result. Target /22 not inferred from model and no arbitrary iterable/host or verification theorem.

### Shared array cursor and bounded call spread

- Exact `f540e8d8fc44d5af2b1953ed56a89a418e312271` at `~/projects/.esm-proof-audit/f540e8d8`: detached `owned-record.test.mjs` **23/23** incl /22 local wire, native and replay.
- `bun check-linked-array-cursor.mjs ~/projects/.esm-proof-audit/f540e8d8`: sixteen independent actual default own-slot vs trusted internal-Get cursor ABI rows under shrink/exhaustion/regrowth, log each required numeric read once; four actual linked journeys plus thirty-five independent native oracle cases. Hole densifies to own undefined in copied array; spread hole into bounded numeric call triggers scoped frame admission Error, not JavaScript spread semantics. Prior expansion before real trailing getter throws 42, preserves observations and prevents callee frame/export. Same scalar result with alias-vs-direct array source yields distinct cursor cell journal and replay rejects substitution. Carefully equated hole vs own undefined originals in this single synchronous whole-step trace, after overwrite makes snapshots equal, have same projected history (not artifact provenance). No custom iterator, arbitrary inherited index, host or theorem claim.

### Array spread into raw ordinary default frame

- Exact detached `55523904689a199a1df87999646a6b42b0c7a76b` at `~/projects/.esm-proof-audit/55523904`: focused `owned-record.test.mjs` independently **25/25**, includes /23 local Cap'n Web, native/replay, and emitted typed fixture.
- `bun check-array-spread-default-refinement.mjs ~/projects/.esm-proof-audit/{55523904,f0eec222}`: independent abstraction tracks raw actual vector and argc separately from initialized formals. Fourteen actual JS frame entries and modeled default events agree; zero never defaults, holes and explicit undefined both form present actuals while absent tail doesn't increase argc. The second default uses already initialized first value. Genuine [4] vs [undefined] raw argument on the same fixture yields identical scalar result/observation and argc but differs in default journal; cross-prefix refused. Independently re-emit exact TS source at pinned `f0eec2223fef24ecba4c4e7d729d17e9a365402b` TS 5.9.3 explicit profile, bytes match checked fixture and all 4 exports/typed raw frames agree. /22 numeric frame behavior remains narrower; /23 not arbitrary params/rest/coercion or proof.
- Earlier exact /22 mixed `a26f1cf16a11fa3321931c9ee47dfd40b2e87dfe`, detached `~/projects/.esm-proof-audit/a26f1cf`: exact coexistence command independently **225/225**, 0 failures (68.11s). Includes actual array aliases and trailing getter effect boundary, not later /23 mixed.

### Mixed spread defaults and independent binding order

- Exact /23 mixed `71a813375ba0d3744a45686fe3f04a698c97c019` at `~/projects/.esm-proof-audit/71a81337`: coexistence command independently **226/226**, 0 failures (63.29s). Includes actual mixed raw vector/default frame, not subsequent /24.
- `node check-iterator-binding-source-model.mjs` and `bun check-iterator-binding-source-model.mjs`: **24** finite authored native cases per runner, independent source vector vs cursor model covering elision advancement, earlier-dependent defaults, terminal rest/drain, close and abrupt initializer. The controlled custom iterator exposes a native divergence: Node does not read the result's instrumented value for elision; Bun reads it while producing equivalent scalar outcomes and other ordered effects. This is an engine observation, not a claim about normative edition or target custom iterator support. Artifact /24 uses builtin cursor only; no custom IteratorClose inference or proof claim.

### Builtin array binding live projection

- Exact detached `8a4cad855050a73362c2af98c6468540d232aa87` at `~/projects/.esm-proof-audit/8a4cad85`: focused `owned-record.test.mjs` independently **26/26** includes /24 local Cap'n Web, native and replay.
- `bun check-linked-array-binding.mjs ~/projects/.esm-proof-audit/8a4cad85`: two actual linked cases and three independently authored builtin array native projections. Elision advances over original 99 without binding it, zero bypasses default, later default reads initialized first binding, dense rest owns undefined, exhausted rest empty and source remains untouched. In a genuine alternate source an exhausted input becomes a present undefined without changing complete visible outputs; default exhausted flag and source shape differ, so replay refuses substitution. Previous custom native elision observation is separate and not target semantics. No custom IteratorClose or broad proof claim.

### Bounded owned Array for-of live cursor

- Exact detached `4012ac94ca985fe421862662c6cbd5994d2f0ce1` at `~/projects/.esm-proof-audit/4012ac94`: `owned-record.test.mjs` independently **27/27**, includes /25 local wire, native and replay.
- `bun check-owned-for-of-refinement.mjs ~/projects/.esm-proof-audit/4012ac94`: independent per-read length/index/store/completion model and two authored native controls vs two actual linked loop executions. Pre-next write changes next yielded value, shrink cuts suffix, growth creates a hole then visible new value, empty doesn't enter. Two genuine break-vs-continue sources return the same scalars; added continue causes exactly one more numeric Get before a later break, logged and rejected if prefix substituted. Native-only own getter instrumentation confirms earlier break prevents that Get; target itself admits ordinary data arrays, not element accessors/host/custom IteratorClose. Rejects nonarray source, unmodeled member expression, and lexically shadowing head **at admission**, not claiming runtime TDZ support or execution authorization.
- Earlier exact /24 mixed `5f8200fad5307509ba5c7bae5de1216ec921f84b` at `~/projects/.esm-proof-audit/5f8200fa`: exact coexistence independently **227/227**, 0 failures (64.67s). Includes array binding defaults/rest, not /25 mixed.

### Mixed live for-of and independent IteratorClose model

- Exact /25 mixed `cb04bf7e3dbbc55fb4ce7b2a23a569383d4a6ae9` detached at `~/projects/.esm-proof-audit/cb04bf7e`: exact coexistence command independently **228/228**, 0 failures (61.48s), includes live array writes and break avoiding later reads, not /26 mixed.
- `node check-iterator-close-source-model.mjs` and `bun check-iterator-close-source-model.mjs`: **24** finite authored native controls on each. Normal exhaustion/step failure do not look up return, break observes lookup and callable result checks, pending body throw still performs required return effects but wins over getter throw, noncallable, throwing return or primitive result. These are isolated native/source-model controls; no arbitrary iterator evaluation, proof theorem, or target /26 claim.

### Bounded private IteratorRecord and close

- Exact detached `8556095ed9a90172d5374cee7b1fdeecc766af89` at `~/projects/.esm-proof-audit/8556095e`: focused `owned-record.test.mjs` independently **28/28**, includes /26 local Cap'n Web/native/replay.
- `bun check-linked-iterator-close.mjs ~/projects/.esm-proof-audit/8556095e` checks six actual linked histories against independent method-order model, plus 24 native cases. Fresh records, single break close, no close after exhaustion/next failure, original body numeric or failed strict Set retained after owned return throws. A held-out break close throwing 42 and original body throwing 42 preserve the visible scalar trace/error value but carry different completion origins and fail prefix substitution. Native model's noncallable/missing/dynamic getter or primitive return controls are not admitted owned protocol claims. Reuses a bounded IteratorRecord/IteratorClose structure from Values precedent; no exact arbitrary-shape parity, host evaluation, or proof.

### Owned generator for-of bridge

- Exact detached `885acecdaeba58143a74d38c9dd3e3ae5052aafe` at `~/projects/.esm-proof-audit/885acecd`: `owned-record.test.mjs portable-generator.test.mjs` independently **33/33**, includes /27 actual local loopback and original Values unit cases. Independently byte-compared portable generator reducer and test against `9e8b4b1ce81140789143d294da41082cfe0e67a7`, both exact.
- `bun check-linked-generator-cleanup.mjs ~/projects/.esm-proof-audit/885acecd`: nine actual Values control tapes vs independent authored native generator, three actual linked /27 loop projections. Independent source state matches two yields, break return, natural exhaustion, pending body throw retained; exactly one finally observe per opened active generator. Genuine alternative loop continues to second yield before break while omitting its value from observations, same total scalar result but distinct exact prefix/refusal. The protocol frame/pc evidence is target only; native compares return/yield/explicit effects. Reuse is not arbitrary generator parity, externally supplied controls, arbitrary return, yielding cleanup for this profile, or theorem.
- Prior exact /26 mixed `1a73b408bf18a49accabb9fdfd5f9bc08816ccbe` at `~/projects/.esm-proof-audit/1a73b408`: coexistence command independently **229/229**, 0 failures (65.60s). Covers private IteratorClose, not later /27 mixed.

### Mixed generator for-of and independent direct control oracle

- Exact /27 mixed `2b31d0faa83ff5d7e3010cb5df00f4742fe671fc` detached at `~/projects/.esm-proof-audit/2b31d0fa`: exact coexistence command independently **230/230**, 0 failures (65.84s). Actual mixed Values-kernel reuse, cleanup and pending throw, not /28.
- `node check-direct-generator-source-model.mjs` and `bun check-direct-generator-source-model.mjs`: **99** separate authored native control tapes each. First next input ignored, resumed value used, omitted vs explicit undefined equivalent native value but separate source raw form, null retained, active return/throw performs one finally courtesy of stage, closed next/return/throw don't rerun cleanup. Model includes general native behavior not admitted by /27, /28 exact target comparison pending. No host or formal theorem.

### Tagged linked direct generator controls

- Exact detached `f0c76a5ba6e109998bd77baaa6f76e668da9571b` at `~/projects/.esm-proof-audit/f0c76a5b`: focused `owned-record.test.mjs portable-generator-v2.test.mjs` independently **31/31**, includes /28 actual local wire, native and replay.
- `bun check-linked-direct-generator.mjs ~/projects/.esm-proof-audit/f0c76a5b`: 64 actual tagged kernel next/return tapes vs separate authored native/source model and 3 real linked cases. Initial next input ignored, resume stores undefined/null distinctly, finally observes current cell once when active, closed next/return differ and do not rerun cleanup. Wrong-tag state substitution tested against exact reconstructive runtime. Linked skipped vs explicit undefined has identical admitted wire-normalized prefix (not integer/host identity or raw-argc preservation); closed next vs omitted return exposes same scalar value/done but distinct method journal, mismatched prefix refused. Prior 99 broader native controls include throw; not /28 direct throw scope. No arbitrary external controls or formal theorem.

### Mixed tagged direct generator and independent async native queue controls

- Exact /28 mixed `d05822d3a4b8135960ad19b17f032f05b02d22fb` at `~/projects/.esm-proof-audit/d05822d3`: exact coexistence independently **231/231** (65.73s), zero failures; no later async mixed claim.
- `node check-async-generator-queue-source.mjs` and `bun check-async-generator-queue-source.mjs`: five authored bounded controls each. A queued next/return/next combination remains pending before body gate; actual first yield then cleanup gates later requests, then return and subsequent next settle in order. Four for-await break/body throw × normal/failing cleanup controls observe pending close at native microtask pulse and original body throw precedence. Logs only source-visible observations, not native internal queue representation or equal duration guarantees. Native-only forecast; no inferred async-generator linked/runtime coverage, authority, or theorem.

### Intrinsic async-generator FIFO close

- Exact detached `3305ab8791bf25f563a8d26ca57307a1855ed7f8` at `~/projects/.esm-proof-audit/3305ab87`: focused `owned-record.test.mjs portable-async-generator-intrinsic.test.mjs` independently **32/32**, includes /29 real local Cap'n Web, native, replay and refusal of external receipt for this intrinsic profile.
- `bun check-linked-intrinsic-async-generator.mjs ~/projects/.esm-proof-audit/3305ab87`: independent bounded source FIFO/control calculus matches **3** real linked programs' full projected requested-job order, each reachable ready queue and scalar traces, with **5** separately authored native queue/cleanup controls reused only as native model context. Intrinsic await→yield→consumer→return-await→consumer with pulse chain; after cleanup break continues and publishes, pending source body throw 42 preserved and no export. Genuine moving first synchronous observation before pulse registration preserves every visible scalar/time order at observed granularity but changes internal enqueue/observe event ordering, mismatched prefix refused. Native earlier failure-in-cleanup cases are not target /29 support. No general async iteration, injected host delivery or proof.

### Intrinsic async generator natural completion

- Exact detached `4427483fcf293d4c51bae7e1c3ef4205cdff5c63` at `~/projects/.esm-proof-audit/4427483f`: focused `owned-record.test.mjs portable-async-generator-intrinsic.test.mjs` independently **34/34** incl /30 actual local wire, native/replay and scoped kernel return-pending state.
- `bun check-async-generator-natural-return.mjs ~/projects/.esm-proof-audit/4427483f`: two independent authored native controls and three real linked FIFO traces. Second ordinary next yields; third next waits on natural return before exactly one cleanup, then consumer done; no explicit close job. Direct native already-completed fourth next returns undefined without running cleanup again. Match projected queue after each linked job and all scalar pulses, never equate VM ticks to native engine internals. Same visible outcomes but genuine reorder of first sync pulse registration rejects substituted event prefix. No arbitrary host/custom closure/general async parity or theorem.
- Prior exact consolidated /29 `17188f2bd4f147b6091df5a4d93d4570a53e4250` at `~/projects/.esm-proof-audit/17188f2b`: coexistence command independently **232/232**, 0 failures (67.88s); includes actual early cleanup, not /30 mixed.

### Queued direct async generator

- Exact detached `b9363845e39fa03e7bd33370832f7a6d51e0d700` at `~/projects/.esm-proof-audit/b9363845`: focused `owned-record.test.mjs portable-async-generator-intrinsic.test.mjs` independently **36/36**, includes /31 actual local wire/native/replay and pure kernel.
- `bun check-linked-queued-async-generator.mjs ~/projects/.esm-proof-audit/b9363845`: three actual linked cases with exact depths 1→2→3, no settlement at setup, next yield→return-await settles return then queued closed next, then three distinct delivered consumer tickets. Independent source FIFO predicts selected values/settlement and six separate authored native cases (including next/next/return and null are native-only beyond admitted fixed /31 request pattern). Exact linked alternate moves synchronous observation before enqueuing requests, same scalar result and observation trace, different event history rejected. Numeric return input variant also checked. No native internal job identity, arbitrary host receipts, request reordering or proof claim.
- Prior mixed /30 exact `10e124ad5d2309dbd4bef90e9b417a9a6c0d733a` at `~/projects/.esm-proof-audit/10e124ad`: exact coexistence command independently **233/233**, zero failures (66.83s); not /31 mixed.

### Generalized bounded async-generator request tapes

- Exact detached `e7bebe97b59d231a80694a74560d5b21441ab954` at `~/projects/.esm-proof-audit/e7bebe97`: focused `owned-record.test.mjs portable-async-generator-intrinsic.test.mjs` independently **37/37** incl local in-memory Cap'n Web, native/replay and scoped kernel.
- `bun check-linked-async-request-tapes.mjs ~/projects/.esm-proof-audit/e7bebe97`: two real /32 tapes share scalar publication 23 but settle/consume `(4,false),(23,true),(undefined,true)` vs `(4,false),(5,false),(23,true)`; queue depths 1→2→3 distinct from await progression, second yield occurs only in latter; transplanting genuine former history into latter replay rejects. This is not arbitrary request tape support.
- `node check-async-generator-request-tapes.mjs` and `bun check-async-generator-request-tapes.mjs`: two independent native-only four-request tapes show earlier next(s) settle while cleanup is held, one cleanup, later requests preserve FIFO and 0 vs null. Second return, four requests and null return are **not** claimed for /32. Finite source projection only, not a compiler theorem or host authority claim.
- Prior exact consolidated /31 `afc8f3a663dab8bdd14859e874faecf195db92b9` at `~/projects/.esm-proof-audit/afc8f3a6`: exact coexistence command independently **234/234**, zero failures; includes queued direct async-generator wire, not /32 mixed.

### Dynamic import cache with intrinsic top-level await: native control

- `node experiments/inline-program/check-intrinsic-import-cache-source.mjs` (26.9.0): three authored successful requests through two separate importer modules share one namespace identity and one intrinsic-await evaluation; four failed requests verify cache reuse of the same rejection object and a distinct error for a different module with the same message. All import promises distinct. This tests the native source observation, not the portable target or host receipt path.
- Bun 1.3.4 on this exact fixture instead fulfills both the second concurrent failed-module request and the later repeat, while rejecting the other two requests. The script reports the failed expectation; this is a measured engine discrepancy, not a portable-language rule. No network, remote corpus, install, proof kernel, or production claim.
- Prior exact consolidated /32 `b967835657b0348b2402fee682051ea15e93c2d9` at `~/projects/.esm-proof-audit/b9678356`: exact coexistence command independently **235/235** (67.80s), including both async-generator request tapes on actual local mixed wire, not this new import profile.
- Exact detached intrinsic cache `e28afacd0a17999e8962e741f30cee9dfcf426bc` at `~/projects/.esm-proof-audit/e28afacd`: focused `linked-dynamic.test.mjs` **6/6** incl scoped local wire. `bun check-linked-intrinsic-import-cache.mjs ~/projects/.esm-proof-audit/e28afacd` checks three exact linked histories. One intrinsic start/resume serves two parked owners and a late reader; all receive independent bindings, shared namespace/cache identity or same cached opaque failure. Failed target publishes neither namespace nor initialized export, but entry catches and publishes scalar 9. Independently accepted alternate entry marker 6 vs 7 retains same scalar 9 yet refuses replay of the original history. Receiver rejects external fixture reply. Different failing target identity and actual JS per-import Promise identity are native-test only, not part of the single-target linked profile. No proof, host receipt, production or mixed-integration claim for this pin.

### Transitive deferred import: separately authored source control

- `node experiments/inline-program/check-transitive-intrinsic-import-source.mjs` on Node 26.9.0 confirms one closed dependency intrinsic start/resume before deferred target body; three requests (two concurrent, one after settlement) each own a Promise, with one namespace for successful evaluation. Dependency failure aborts target body and unrelated module, all three requests reject with the same object as a subsequent direct import of the dependency. This is a separate authored native observation, not a generalized module theorem.
- On Bun 1.3.4 the success control passes, and failure still never enters the target or unrelated body, but request statuses are `rejected, fulfilled, fulfilled`. No claim of native consensus or portable target support from this test.
- Exact detached transitive deferred DAG `c0511f391c6bb70d58a578d03ea369876b97e8c3` at `~/projects/.esm-proof-audit/c0511f39`: focused `linked-dynamic.test.mjs` **7/7** incl scoped local wire. `bun check-linked-transitive-intrinsic-import.mjs ~/projects/.esm-proof-audit/c0511f39` checks three closed subtree programs. Exact kernel jobs and subtree effects agree between direct static invocation and wrapped deferred invocation. Independently move numeric rejection 42 from leaf to relay (valid alternative); same three cache-equality results and entry scalar 9, but ancestor observations and real rejection origin differ. Genuine leaf-prefix substitution fails replay. Failed target export/namespace stays unpublished; irrelevant module unstarted; fixture receipt refused. The static/deferred equality uses shared reducer and compares routing consistency, not independent ECMAScript equivalence. Separately authored Node/Bun source controls above do not establish support for arbitrary failure objects or graph topologies.
- The three transitive programs above also match isolated Node v26.9.0 public trace and output, including the independently relocated relay failure. Native output does not reveal internal job or rejection-origin metadata.
- Exact consolidated single-target intrinsic cache `542eccea737e6485279baa1ad46a500a42fcf565` at `~/projects/.esm-proof-audit/542eccea`: current exact coexistence command independently **236/236** and zero failures; includes single-target intrinsic cache in actual mixed local Cap'n Web, not the transitive deferred DAG mixed gate.

### Two distinct deferred target caches sharing one dependency: authored native control

- `node experiments/inline-program/check-shared-deferred-targets-source.mjs` (26.9.0): one shared base starts and completes its intrinsic await before either child body. Four request promises are distinct. Equal exported sums 9 do not conflate target namespaces; cache reuse preserves identity per target. On base rejection, no child body runs, both concurrent and both later requests reject with the same original base error. A separate failing base with the same error message throws a distinct object. This authored source control does not imply linked admission or arbitrary graph coverage.
- Bun 1.3.4 locally passed the success assertions with varying relative child order; failure observed `rejected,rejected,fulfilled,fulfilled`, with exactly one child-body marker after the shared base start/finish (which child varied across runs). This is observed engine divergence in the authored dynamic import harness, not normative evidence.
- Exact consolidated deferred DAG `ba5cc9668f4c2c5d78b59f54f67449dc35275d83` at `~/projects/.esm-proof-audit/ba5cc966`: exact coexistence command independently **237/237**, zero failures. This proves local mixed evidence only for the single-target deferred subtree, not the distinct-target profile below.
- Exact detached distinct-target shared DAG `616175bc3ec277a303e34a920197c7b8dd8c5535` at `~/projects/.esm-proof-audit/616175bc`: focused `linked-dynamic.test.mjs` independently **8/8**, including scoped local wire. `bun check-linked-shared-deferred-targets.mjs ~/projects/.esm-proof-audit/616175bc` checks four actual linked variants. Switching the late reader to the other genuine deferred target flips successful equality while preserving final 9; if both roots fail from one leaf 42, result is byte-identical despite genuinely distinct late target and cross-prefix replay rejects. One observed shared leaf evaluation; second target starts while leaf awaits, no ancestor body or namespace output on failure, unused module unstarted. Distinct same-message failure identity and raw per-import Promise identity are separate native controls above, not portable graph support.

### Static/deferred router normalization

- Exact detached neutral adapter `0b1c4c252a38ba4b3d6cf60ad1ae78f986489edb` at `~/projects/.esm-proof-audit/0b1c4c25`: focused `linked-dynamic.test.mjs` independently **8/8**.
- `bun check-linked-transitive-intrinsic-import.mjs ~/projects/.esm-proof-audit/0b1c4c25 --normalized` reuses three authored bounded sources and an independent projection over runner-emitted events and public before/after snapshots. Compares each associated static/deferred job, ordered transition, local observe/init/write effect and every owned subtree cell value before/after. The projector does not import the normalizer or compare the outer importer cache. Deliberately changing an emitted effect owner while preserving computed output fails equality. This is stronger than comparing terminal results but compares routes through one shared reducer; not a portable semantics theorem, formal proof, or general source certificate.
- Exact prior distinct-target mixed `58e79bb497aee1a0bf052e2274da8d244662a6dd` at `~/projects/.esm-proof-audit/58e79bb4`: coexistence command independently **238/238** and zero failures; includes distinct deferred roots over mixed local Cap'n Web. Does not cover mixed wire with the subsequent normalization ref.

### Closed small dynamic cycle: source-level certificate staged

- `node experiments/inline-program/check-closed-import-cycle-certificate.mjs` (Node 26.9.0): 4 authored native cases across both roots and initialized numbers 0/9, 12 rejection checks on shifted root/omitted edge/changed lexical import alias. Standalone cycle certificate captures ordered request positions, defining symbol and alias, active-stack back edge and first DFS root, separate from bounded event projection for uninitialized read vs initialized 0/9 and publication after completion. Wrong-root cached failure repeats with the same ReferenceError; correct root namespace identity repeats with one binding read. No portable runtime or general SCC theorem yet.
- Bun 1.3.4 on this exact negative native fixture rejected the first TDZ import but fulfilled its repeat; that engine discrepancy is not taken as a rule. Body grammar, uncontrolled object/host effects and general asynchronous semantics are outside this narrow source model.
- Exact detached dynamic SCC `d3a06b9555b28aa3e04ca45838a0caa6751e2e57` at `~/projects/.esm-proof-audit/d3a06b95`: focused `linked-dynamic.test.mjs` independently **9/9** incl scoped wire and native fixture controls. `bun check-linked-closed-import-cycle.mjs ~/projects/.esm-proof-audit/d3a06b95` independently extracts ordered request positions/bindings from the four source modules and verifies actual runtime DFS order, first SCC root and parked cell status, then links terminal status to selected cache publication. Four true admitted shapes cover both roots with original binding 7 and alternate 0: live-read root observes 0; failing root leaves cell TDZ, reports ReferenceError at right, and publishes neither target cell nor namespace. Entry catches and publishes 300 in all. 17-row exact replay resumes matching snapshots; substitution from actual value-7 run into value-0 run refused. This is an executable finite structural/runtime check, not a proof for arbitrary SCCs/bindings or later cutoff. The separate direct Node/Bun controls above do not imply portable generality.
- Exact previous normalized mixed `3608461752afc8ff7f4f50a390300704f213f3b7` at `~/projects/.esm-proof-audit/36084617`: exact coexistence command independently **239/239**, zero failures. Actual normalized static/deferred adapter in mixed local Cap'n Web, not the later dynamic SCC mixed gate.

### Eager/deferred attachment to an active intrinsic graph

- Exact detached `309abe8feb24469ed567b953d4da5b72090bde71` at `~/projects/.esm-proof-audit/309abe8f`: focused `linked-dynamic.test.mjs` independently **10/10** incl scoped local Cap'n Web and Node public traces.
- `bun check-eager-deferred-active-attachment.mjs ~/projects/.esm-proof-audit/309abe8f`: separate bounded source request relation and three live runner traces (success, valid shared export 0 instead of 8, shared reject 42). Eager parent edge precedes request, second actual parent is added while leaf remains active/awaiting and both named cells remain uninitialized; cache-hit or scalar result alone cannot establish this. Both roots receive original leaf rejection 42, no namespace/entry output; successful alternate preserves entry 50 but changed real source and replay of old prefix refused. No external fixture reply. Observed reducer events and snapshots are not native loader internals, host scheduling claims, arbitrary attachment, or a proof.
- Exact previous deferred SCC mixed `e21bca54d6afe9d90711372cd5ee1e217a58a2e2` at `~/projects/.esm-proof-audit/e21bca54`: exact coexistence command independently **240/240**, zero failures. Actual deferred condensation mixed wire, not the later eager/deferred shared-active mixed gate.

### Finite neutral intrinsic frontier certificate

- `node experiments/inline-program/check-neutral-frontier-certificate.mjs`: exhaustive reachable domain **22 states, 32 legal edges, 144 denied edges, 5 rejected certificate mutations** for fixed closed acyclic dependency graph (leaf→relay→eager/deferred), two numeric rejection reasons, serial owner finish and one attach per outer owner. Declarative guard enumeration is separate from the reducer's next-state construction. Invariants: each owner executes at most once, only frontier head finishes, required cell ready before own success, only true waiting parent edges receive original leaf rejection, no premature cell. Active attach and cache-settled late attach can end in exactly the same state but have different checked tapes. Wrong owner/order, early publication, duplicate start and wrong same-domain reason/provenance rejected.
- `bun experiments/inline-program/check-eager-deferred-active-attachment.mjs ~/projects/.esm-proof-audit/309abe8f --frontier`: three actual cases agree at selected causal cuts (before/after deferred attach, early released relay cells, ordered parent release or ordered rejection traversal, and settled cells). The comparison intentionally coalesces Promise microsteps and synchronous direct bodies; it neither proves target queue/state bisimulation nor authenticates transcripts. Abstract settled-cache attach branches are not claimed to be separately admitted by the active test profile. No Lean kernel or general source-to-implementation theorem.

### Authored Thenable resolution controls

- `node experiments/inline-program/check-thenable-resolution-source.mjs` on Node 26.9.0 and `bun` 1.3.4 independently **10/10** fixed native authored tapes. Getter called once synchronously, callable receiver retained and invoked in later job, first scalar resolve/reject wins even when opposite/repeated callback or synchronous throw afterward, throw before settlement rejects. A throwing getter rejects without a then-call job; noncallable getter fulfills original object without then-call. Marker pulse distinguishes once-only outcome (same value with differing callback/effect history) from once-only call counts. Arbitrary thenables, external jobs and kernel-certified semantics are not inferred.
- Exact active join mixed `1836e7dd4255c18c6d53e6673f58d321d2d5302f` at `~/projects/.esm-proof-audit/1836e7dd`: exact coexistence command independently **241/241**, zero failures. This is eager/deferred active attachment over mixed local Cap'n Web, not a Thenable wire claim.
- Exact detached owned-thenable `791cec645010d60ae95691753fcfdae4d37e8725` at `~/projects/.esm-proof-audit/791cec64`: focused `intrinsic-reaction-interleave.test.mjs` independently **6/6** incl scoped local wire. `bun check-linked-owned-thenable.mjs ~/projects/.esm-proof-audit/791cec64` compares independently read fixture numeric method body with **5** genuine linked and isolated Node cases. Once-only synchronous owner Get, receiver-aware delayed adoption, sibling reaction then owner resume, no published result before own resume, conserved scalar zero, owner rejection origin. Authored throw-before and reject-before-throw both reject with the same 42 and owner but different effects; translated/runtime prefixes are distinguishable and substitution refused. Fixture receipt and arbitrary callback operation refuse; not receiver authority or arbitrary host thenable support. Native-only getter-throw/noncallable cases above do not extend this target.
- `node check-thenable-first-settle-law.mjs`: **1,554** modeled action words and **1,548** bounded appends (six operations, length≤4). Precise induction opportunity is an absorbing latch: first action followed by prefix holds outcome, append before synchronous throw extends trace without changing latch, append after first throw is unobservable. Finite checks only, no Lean kernel or source-to-implementation theorem.
- Exact detached owned property `3826423837d54624a987f5eaf81513d7adfefa87` at `~/projects/.esm-proof-audit/38264238`: focused `intrinsic-reaction-interleave.test.mjs` independently **7/7** incl scoped local wire. `bun check-linked-owned-then-property.mjs ~/projects/.esm-proof-audit/38264238`: four genuine linked/isolated Node projections. One synchronous own Get, getter effects precede sibling registration; lookup and later callable preserve original receiver as observed through its populated field (own holder=receiver, no distinct inherited holder inferred). Getter throw 42 never enqueues then-call, noncallable data never calls; it admits only scalar read, not raw object export. Independently authored noncallable result 7 equals callable result 7 but owner events differ and replay refuses substituted history. No authority/provenance or arbitrary accessor/thenable proof.
- Exact prior owned thenable mixed `1b73549b139eb9d107d88882d339ba2df19cfb8c` at `~/projects/.esm-proof-audit/1b73549b`: exact coexistence command independently **242/242**, zero failures (73.30s). This includes actual thenable once-only wire, not later owned property /2 mixed coverage.

### Nested owned thenable adoption

- `node experiments/inline-program/check-nested-thenable-source.mjs` (26.9.0) and Bun 1.3.4 independently **8/8** authored native controls. Outer resolve commits adoption rather than terminal fulfillment; inner getter synchronous within that call, while the inner callable job follows already queued pulse. Inner resolve/reject or synchronous lookup failure survives later outer reject/throw. Noncallable inner object control is native-only at this pin.
- Exact detached `fad46cdd9bfb3879f352880cea15bacf381ec4c8` at `~/projects/.esm-proof-audit/fad46cdd`: focused `intrinsic-reaction-interleave.test.mjs` independently **8/8** incl scoped local wire. `bun check-linked-nested-thenable.mjs ~/projects/.esm-proof-audit/fad46cdd` independently projects exact fixture numeric/owned source statements and **5** runner/isolated Node histories. Inner getter observation inside outer job, cell remains uninitialized, no early settle for callable return, sibling job precedes actual distinct owned occurrence 2, receiver 0 retained. Genuine inner callback rejection and inner Get throw both produce same reason 33 and owner, but only one calls the inner job; exact-prefix transplant refused. No fixture replies, arbitrary thenables, general promise proof, or mixed /3 claim.
- Exact prior owned property /2 mixed `ed1337973d1bf6ca3b236e2b21929c9c2fdeb113` at `~/projects/.esm-proof-audit/ed133797`: exact coexistence command independently **243/243**, zero failures. Actual then property wire, not nested thenable /3 mixed coverage.

### Indexed asynchronous Promise.all source controls

- `node experiments/inline-program/check-promise-all-indexed-source.mjs ~/projects/.esm-proof-audit/fad46cdd` and Bun 1.3.4: **48** native authored tapes each (3 owned input positions, all six actual delivery permutations × all eight reject sets). Explicit authored promise gates and reaction pulses; no timer ordering guesses. Fulfilled result uses input-index order, first rejection uses delivery order, each later loser can run effects without a second aggregate settlement; zero preserved.
- Same harness compares **192** exact current `reducePendingAggregate('all',...)` helper prefixes (including empty) against independently computed slots, arrival order, latch and completion edge. This is a helper-level alignment only; no evidence here for compiling arbitrary Promise.all or for the incoming intrinsic owned-source adapter. Previous distinct verified implementations pinned above include literal settled Module+Values (c2c271d/6cd6154, wire ebb341f), distinct pending host fixture profiles (6dee48b/c3d39cf, wire f2a0105), common pending and bounded count (83ca633/5d585ee/caeecc9). No inference from a helper test to host cancellation, durable custody, ECMAScript parity or proof.
- Exact detached computed `Promise.all` `972a56de55fb4533f3825f565d04f2248f2c4bb8` at `~/projects/.esm-proof-audit/972a56de`: focused `intrinsic-reaction-interleave.test.mjs` independently **9/9** incl scoped wire. `bun check-linked-computed-all.mjs ~/projects/.esm-proof-audit/972a56de` independently computes two admitted additive stage chains (one marker per stage, no nested or external continuation), predicts arrival [1,0] and compares per-prefix indexed slots, latch, one owner resume and isolated Node trace for **5** actual compile/run shapes. Genuine changing loser reason 43→42 leaves public result byte-identical but fails transplanted replay; changing later loser marker leaves winner 42, shows a late effect, and fails exact replay. This is separate from native gates/all permutations and not a general Promise.all semantics proof, arbitrary input iterable, or mixed computed-wire assertion.
- Exact prior nested thenable mixed `6466948483b1875c757522342d49d08fd8c93872` at `~/projects/.esm-proof-audit/64669484`: exact coexistence command independently **244/244**, zero failures. Actual nested adoption wire versus prior modes, not the later computed aggregate mixed gate.

### Indexed aggregate policy convergence: source-only plus adapter helper

- `node experiments/inline-program/check-indexed-promise-policies-source.mjs ~/projects/.esm-proof-audit/972a56de` and equivalent Bun: **96** independently authored native gated tapes per runtime, two policies × six arrival orders × eight rejection masks on three positions. `race` publishes the first arrival exactly once even while losers later emit; `allSettled` waits for all and preserves input order of distinct status/value vs status/reason records, including zero. No timer guesses or arbitrary thenables.
- **384** matching exact existing helper prefixes observed against independently projected arrival list, indexed slots, and transition-only completion. This is the underlying pending policy helper, not proof of either incoming computed source adapter, absence of outstanding durable work, or general ECMAScript parity.
- Exact detached computed policy convergence `5986800b7ae8754c915ce9265ae1af997fafc1e9` at `~/projects/.esm-proof-audit/5986800b`: focused `intrinsic-reaction-interleave.test.mjs` independently **10/10** incl scoped local wire. `bun check-linked-computed-policies.mjs ~/projects/.esm-proof-audit/5986800b` independently reads exact scalar chains and projections, aligns **6** actual linked/Node cases. Two genuine policies project the same scalar 21 and emit identical public traces, but owner resumes before the second input reaction only for race; allSettled retains rejected slot 0 reason/status while input-index 1 supplies 21. Same winning 42/owner after runner-up changed to 42 also has byte-identical public result and incompatible replay. Native trace cannot show internal job frontier. No mixed new policy coverage or proof claim at this pin.
- Exact prior computed all mixed `1381f147cb8f683bbe3e35e1c392ffbf8468b242` at `~/projects/.esm-proof-audit/1381f147`: exact coexistence command independently **245/245**, zero failures. Actual computed Promise.all mixed wire, not mixed computed allSettled/race.

### Computed Promise.any with private AggregateError projection

- `node experiments/inline-program/check-indexed-promise-policies-source.mjs ~/projects/.esm-proof-audit/f0852125 --any` (+ Bun 1.3.4): **48** authored gated native tapes each and **192** exact shared helper prefixes (three positions × all six arrival permutations × all status sets). First success wins if any; rejection cannot publish until all inputs reject, preserves distinct input-reason order, zero and late loser drain.
- Exact detached `f08521253d626794cfb53f0402e314cb085f939a` at `~/projects/.esm-proof-audit/f0852125`: focused `intrinsic-reaction-interleave.test.mjs` independently **11/11** incl scoped wire. `bun check-linked-computed-any.mjs ~/projects/.esm-proof-audit/f0852125` compares **6** real linked/isolated Node scenarios against separate exact admitted chain projection. First rejected slot 1 stays pending; final all-fail catch has no raw payload, only scalar projection to continuation. Raw error/array and unadmitted false-brand comparator refuse. Genuine private indexed reason change 43→0 preserves byte-identical true-brand public result but rejects swapped prefix; scalar reason 0 separately passes. Not a general Promise.any proof or mixed-any assertion.
- Exact prior computed allSettled/race mixed `941a51bfe87e429166f57ec99a00f89c0c41bf1d` at `~/projects/.esm-proof-audit/941a51bf`: exact coexistence command independently **246/246**, zero failures. Actual computed aggregate policy mixed wire prior to computed any.

### Authored native Promise.finally cleanup modes

- `node experiments/inline-program/check-promise-finally-source.mjs` (26.9.0) and Bun 1.3.4 independently **28/28** controlled native tapes: original fulfillment/rejection × normal scalar, synchronous throw, fulfilled/rejected cleanup Promise, fulfilling/rejecting cleanup thenable, throwing cleanup thenable Get × scalar 0/42. Callback checks zero parameters; held microtask gate establishes no outer settlement before awaiting cleanup; fulfillment ignores the cleanup value, abrupt cleanup replaces original. Cleanup-return 0 vs 42 yields identical public outcome/trace for an original reject 7. No arbitrary source, object exposure, or target/host inference. Prior exact simple intrinsic Finally checks remain at aligned `0e5e9429` (wire), `b4f1cff` (Values), `f45eb8c` (Module); separate from incoming computed-source cleanup.
- Exact detached computed finally `a57566a1b568c7b4d8299336653829741dff704e` at `~/projects/.esm-proof-audit/a57566a1`: focused `intrinsic-reaction-interleave.test.mjs` independently **12/12** incl scoped wire. `bun check-linked-computed-finally.mjs ~/projects/.esm-proof-audit/a57566a1` compares **7** actual linked/isolated Node routes against separate bounded authored source extraction and original-vs-cleanup outcome relation. Normal/pristine-promise cleanup has queued thunk/adopt/forward and following callback after sibling marker 24; synchronous throw skips those jobs and runs rejection callback sooner. Changing fulfilled cleanup 99→0 leaves original reject 43 and entire public result identical but transcript substitution fails; synchronous throw 42 and promised reject 42 retain equal exported scalar, differ in timing/jobs and also reject swapped prefix. Includes any private catch route. Thenable cleanup/accessor or arbitrary callbacks from broader native corpus are not inferred. No mixed computed-finally or proof claim here.
- Exact prior computed any mixed `ea9f1e5c2841ba9854646ca06a484293bcb576c2` at `~/projects/.esm-proof-audit/ea9f1e5c`: exact coexistence command independently **247/247**, zero failures. Actual private ordered any projection over mixed Cap'n Web, not the later computed finally mixed profile.

### Private Promise constructor vs queued thenable

- `node experiments/inline-program/check-executor-v-thenable-source.mjs` (26.9.0) and Bun 1.3.4: **10** authored native cases each (same five tapes in executor vs thenable phase). First resolve/reject/throw selects the same scalar result, duplicates ignored without suppressing subsequent pre-throw observations, but constructor starts synchronously and its already-settled reaction precedes marker pulse, while the owned thenable runs after creation and its reaction follows pulse. Scoped synchronous, private, immediately settling fixtures only.
- Exact detached constructor `7e79cfafa27efaa5a3a7996bb3e34d6242980ef5` at `~/projects/.esm-proof-audit/7e79cfaf`: focused `intrinsic-reaction-interleave.test.mjs` independently **13/13** incl scoped wire. `bun check-linked-computed-executor.mjs ~/projects/.esm-proof-audit/7e79cfaf` compares **6** genuine exact fixture source/native/linked projections. Both executors' first latches and effects precede reaction FIFO; owner cell uninitialized at enqueue. Genuine throw-before/explicit-reject-first42 retain same final scalar but distinct synchronous side effects and incompatible prefix. Initial 0 produces 1 after real Then. Escaped resolver and nonsettling body refuse. Existing thenable exact `791cec64` contrasted with separately recorded delayed body; no inference of host/external support or eventual pending execution. No computed-executor mixed assertion at this pin.
- Exact prior computed finally mixed `45888940fdf626d682fbc2b015c2b51e42d6cf33` at `~/projects/.esm-proof-audit/45888940`: exact coexistence command independently **248/248**, zero failures. Actual computed cleanup continuation mixed wire, not current executor mixed coverage.

### Private async return thenable vs native await

- `node experiments/inline-program/check-async-return-thenable-source.mjs` (26.9.0) and Bun 1.3.4 each match **12** authored thenable paths plus **4** already-settled Promise pulse controls. Sync body/Get; callable later; held thenable cannot finish caller; explicit awaited function alone observes body-resume/catch before caller. Native returning an existing Promise observes two ticks before completion vs one tick for explicit await in this exact pulse fixture, without asserting general wall timing. Own Get throw bypasses callable. Explicit `return await` and existing Promise comparison are native-only for this pin.
- Exact detached `5092cbf8b3b3d20b3d9d059a40bd60e50c034aa9` at `~/projects/.esm-proof-audit/5092cbf8`: focused `intrinsic-reaction-interleave.test.mjs` independently **14/14** incl scoped wire. `bun check-linked-computed-async-return.mjs ~/projects/.esm-proof-audit/5092cbf8` compares **6** real linked/isolated Node cases with independent numeric extraction. Prefix/Get before sibling, one later adoption call only on callable result, owner cell uninitialized through adoption, and independent index-0 scalar/recovery. Legitimate callable-reject42 and synchronous Get-throw42 have same projected result but distinct job/trace, cross-prefix refused. `return await`/external fixture receipts declined. No mixed new async-return claim or general proof.
- Exact prior computed executor mixed `a54690ebc3466a33981b3242156a8059236f1562` at `~/projects/.esm-proof-audit/a54690eb`: exact coexistence command independently **249/249**, zero failures. Actual synchronous private executor mixed wire, not the later async return mixed gate.
- Exact detached private return-await catch `fd35124214051ba758ef4d41fa00bcbe1313bc72` at `~/projects/.esm-proof-audit/fd351242`: focused `intrinsic-reaction-interleave.test.mjs` independently **15/15** incl scoped wire. `bun check-linked-computed-return-await.mjs ~/projects/.esm-proof-audit/fd351242` checks six genuine independent numeric projections against actual linked/isolated Node. Only awaited protected return stores and consumes catch frame, before owner publication. Callback-reject42 and synchronous Get-throw42 (no adoption job) both recover to 44 through distinct exact histories; bare return loses local catch. Bare/awaited fulfillment both project 8 but flip observation 11 relative to sibling 22; swapping genuine prefixes fails. No general asynchronous behavior or mixed return-await evidence at this pin.
- Exact prior async return adoption mixed `8bdb8eefb37c7efc2d2ce71c8f4c2c00b402be21` at `~/projects/.esm-proof-audit/8bdb8eef`: exact coexistence command independently **250/250**, zero failures. Actual synchronous getter plus delayed owned adoption mixed wire, not later return-await protected catch mixed evidence.

### Finite compositional Promise resolution and Completion certificate

- `node experiments/inline-program/check-composed-promise-completion.mjs`: **107** reachable states, **222** legal/ **1,383** denied candidate edges, **4** explicit bad certificates. A provenance-independent predicate for all reachable states in this finite selected domain: the first resolving action fixes the latch, no early returned value, only retained await frame converts a rejection during its resume, caller publication only after computed return, not at resolve/Get. Different legal bare/executor tapes can finish with same scalar, and different await lookup/call paths can finish with the identical final abstract state; such collisions are not a transition certificate. This is bounded model checking, not a source theorem, Lean elaboration, or proof for arbitrary async JS.
- Exact detached `f2f97329a50f38c0e2e01e835eaa673a09443bcc` at `~/projects/.esm-proof-audit/f2f97329`: focused `intrinsic-reaction-interleave.test.mjs` independently **16/16** incl scoped wire. `bun check-owned-promise-phase-helper.mjs ~/projects/.esm-proof-audit/f2f97329` independently composes and compares **1,710** exact helper words (570 action tapes across executor, bare and awaited), separate throwing Get paths and owner/slot cross-read or double-consume refusals. No external capabilities or provenance claim.
- `bun check-linked-composed-promise-phases.mjs ~/projects/.esm-proof-audit/f2f97329` matches **2** real linked/isolated Node traces and independent finite slot outcomes. Valid private reason 52→0 changes actual nonprojected slot, while same public scalar 42 and exact public observation trace survive. Only slot 1 owns catch; genuine cross-run prefix transplant refused. Post snapshots are not authentic grants. This checks the intersecting actual helper/module domains, not a language-substrate theorem or mixed consolidated count.
- Exact prior return-await local-catch mixed `d47e72fc2aff07bae887171d7685b6b950dfb00f` at `~/projects/.esm-proof-audit/d47e72fc`: exact coexistence command independently **251/251**, zero failures. Actual protected return-await mixed wire, not the later consolidated phase helper mixed gate.

### Independent class + array/default admission draft

- `node experiments/inline-program/check-owned-class-array-admission.mjs`: normalized closed lexical model, **1** accepted modeled join, **2** independently accepted halves and **9** refused structural counterexamples. Receiver independently rederives exact operation-family set, typed local use/def before consumption, defining module + local symbol for cross-module scalar import, and cumulative operations/joins/exports. Cross-module instance escape, false family descriptor, equivalent-looking wrong owner, lexical collision, forward use, extra unsupported await and combined budget excess are distinct refusals. The small limits are illustrative model constants, not actual runtime thresholds; no trust/auth assertion for certificate.
- The previous exact typed-source seam `8f4e9be732bd68f029d965edb007bb59758c7617` explicitly parts compiler/type emission from runtime admission: class-only and array-spread/default-only admitted separately, mixed checked emitted artifact not admitted by existing profiles. Incoming joined runtime implementation is not inferred from the abstract model. No full parser/proof kernel, arbitrary composition, or reflection.
- Exact prior Promise phase mixed `ff00ca0a12d96b1918f08b49359c7e917dfc7883` at `~/projects/.esm-proof-audit/ff00ca0a`: exact coexistence command independently **252/252**, zero failures (73.65s). Actual neutral Promise phase mixed wire, not class+array coverage.
- Exact previous typecheck/admission seam `8f4e9be732bd68f029d965edb007bb59758c7617` at `~/projects/.esm-proof-audit/8f4e9be7`: `bun test typescript-static-linker.test.mjs -t 'do not yet share source admission'` independently **1/1** (13 filtered). Historical mixed emit/runtime gap only.
- Exact detached class-array linked composition `b0dc085579128b66cf4d70de09d33a2db98ffeeb` at `~/projects/.esm-proof-audit/b0dc0855`: full focused `owned-record.test.mjs` independently **35/35** incl actual scoped wire. `bun check-linked-owned-class-array.mjs ~/projects/.esm-proof-audit/b0dc0855 ~/projects/.esm-proof-audit/8f4e9be7` invokes previous pinned TypeScript checker/emit on both actual new typed fixture files, byte-compares entire emitted map with unchanged fixture inputs, runs linked outcomes [18,18,15,2]/trace [10,14,16]. Independent linked view rederives per-owner operation sets, bound local references at each consumption, defining scalar join, op and aggregate counters (16 steps, 2 instances, 4 arrays/6 slots, 4 spread calls, 1 join), comparing descriptor without using its normalizer. Actual valid explicit undefined→hole can preserve all four scalar ports and observation trace; recorded history differs and mismatched prefix refused. Raw instance export, array slot cap, falsely reported join count, and TLA preflight deny; diagnostics/rederived shape are not authority, and structural projector is not general invariant of class bodies or arbitrary feature combinations. Native fixture is independently authored.
- Exact detached same-module v2 `1dcbb80aceb577f04d4b13fac85e350ebfba1206` at `~/projects/.esm-proof-audit/1dcbb80a`: full focused `owned-record.test.mjs` independently **36/36** incl scoped wire. `bun check-linked-owned-class-array-local.mjs ~/projects/.esm-proof-audit/1dcbb80a` independently checks single-file TS5.9.3 diagnostics/emit byte-identical (direct compiler; historical two-file helper is structurally not the source inlet) and ordered actual Linked cell roles/expanded widths, no aliases/imports, private point.raw twice feeds default frame ([7] vs [7,undefined]), copy densifies sparse source, arities [2,1,2]. Two real source variants (hole vs explicit undefined) have same public observations and ports but different exact replay prefix; wrong array-as-owner and excessive expanded arity independently fail linked admission, misreported descriptor cost fails re-derivation. Native independent fixture matches trace [10,25] and ports 18/25/26. Bounded owned shapes only; no general property access, authority, TLA or theorem.
- Exact prior cross-module join mixed `652c56a6c432d2768f4b84a794baf5c0fdad7522` at `~/projects/.esm-proof-audit/652c56a6`: exact coexistence command independently **253/253**, zero failures. Actual class-array v1 mixed wire, not the later same-module v2 mixed gate.

### Bounded intrinsic dependency gate for local class/array composition

- `node experiments/inline-program/check-tla-class-array-source.mjs` and Bun 1.3.4: **8** independent owned host-gated native cases each (ready scalar 0/7, rejection/success, omitted vs hole tail) plus **8** refused finite certificate mutations. Distinguishes active owner, typed settlement, ready cell, separate release, and caller execution once. These native controls deliberately use direct scalar→constructor dataflow to discriminate both values, a broader behavior not inferred for this linked v3 profile.
- Exact detached `73a78e1f7ac85ee1ea2772b3d88aa185ec632825` at `~/projects/.esm-proof-audit/73a78e1f`: full focused `owned-record.test.mjs` independently **37/37** incl actual scoped wire and byte-exact typed-file emit. `bun check-linked-tla-class-array.mjs ~/projects/.esm-proof-audit/73a78e1f` compares **3** actual reports: one typed provider start/resume/settle, provider cell ready at resume but private consumer held until settle, rejection no consumer/heap/port. Same public outcome after awaited payload 7→0 (exported ready still 7) rejects original prefix; external fixture denied. Exact v3 observes the imported scalar then executes the existing private v2 heap body **with independently fixed constructor input**, not a promise that imported datum can initialize a constructor. No increased concurrency, arbitrary TLA composition, proof, or v3 mixed assertion.
- Exact prior local class/array v2 mixed `44da49e51c0dd427a4cbf8f06f8d545dda3a029c` at `~/projects/.esm-proof-audit/44da49e5`: exact coexistence command independently **254/254**, zero failures. Actual local-field/default-frame mixed wire, not later intrinsic-provider v3 mixed.

### Imported ready scalar actually initializes private v4 Construct

- Exact detached `36aa4c12185b22db286e34b3eb29c4519d2a9b93` at `~/projects/.esm-proof-audit/36aa4c12`: full focused `owned-record.test.mjs` independently **38/38** incl scoped wire. `bun check-linked-imported-constructor.mjs ~/projects/.esm-proof-audit/36aa4c12`: separate TS5.9.3 strict check+byte-exact emit for all three typed fixtures, **4** actual linked projections, native witness, independent ready/release/model and class field/argument relation. Unlike v3, linked Construct explicitly references imported provider cell; awaiting 7/0 and initialized 7/0 retain distinct raw arguments [7]/[7,undefined] or [0]/[0,undefined] and expected 25/26 or 4/5. Rejection 42 leaves consumer untouched; borrowed consumer cell and undefined provider refuse. Valid changed await payload with same exported zero/constructor data produces same public result but incompatible replay. Not arbitrary mixed-source admission, host authority, or general proof and no v4 mixed claim yet.
- Exact prior intrinsic gate v3 mixed `3462df05d5581bce8ff56c3211cd532e49163fdf` at `~/projects/.esm-proof-audit/3462df05`: exact coexistence command independently **255/255**, zero failures (74.99s). Actual provider-gated mixed v3, not imported-constructor v4 mixed.

### Pre-await retained receiver/cursor source frame

- `node experiments/inline-program/check-preawait-owned-frame-source.mjs` and Bun 1.3.4 independently **8** authored native paused-module cases (pre-field 0/7 × fulfillment payload or reason 0/7 × success/failure). One constructor then pre-read; resume mutates same object via alias, advances same native Array iterator into a hole and publishes only on success. Failure retains observed pre-effects and executes zero post operations. The held Promise gate and native heap/iterator are authored source controls, not claims about existing v4 (allocation only after provider) or incoming profile host custody.
- Independent finite frame checks **5** counterfactual certificates: altered alias, reset cursor, extra allocation, early valid-looking output, rejection followed by success continuation. Abstract handles are alpha-renamable evidence, not native pointers/authority. Need exact linked intersection; any actual feature not using a suspended live cursor should be labeled narrower.
- Exact prior imported-constructor v4 mixed `6de0d60383d3ef68b003c223df9af76466cb400b` at `~/projects/.esm-proof-audit/6de0d603`: exact coexistence command independently **256/256**, zero failures. Actual awaited scalar into constructor over mixed Cap'n Web; does not show pre-await heap/cursor support.
- Exact detached v5 same-module pre-await heap `9f1a702231e362ac76fd4f5026d40e47b1fef16f` at `~/projects/.esm-proof-audit/9f1a7022`: full focused `owned-record.test.mjs` independently **39/39** incl scoped wire. `bun check-linked-preawait-owned-resume.mjs ~/projects/.esm-proof-audit/9f1a7022` runs **4** actual cases; TS5.9.3 rechecks success/failure and byte-compares fixture emit. Real start PC is await-site+1 with queued occurrence1, receiver enters once and owns raw7; no array even allocated before pause. Success resumes same receiver (raw0) then forms new arrays and applies defaults to [0] vs [0,undefined], PC reaches end. Failure42 preserves raw7 and pre-observation only, no write/call/post allocations. Distinguish separate shape caps for await count, expanded arity, post-read declaration; all reject invalid input before effects. Genuine await payload1→0 or sparse hole→own undefined leave same public result, but transplanted replay refuses. No suspended live iterator/cursor in this profile, no externally trusted restore or theorem; earlier native iterator oracle remains broader and separate.

### Two private module suspension sites on one heap/array frame

- `node experiments/inline-program/check-two-site-frame-certificate.mjs`: **16** modeled paired outcomes (4 success, 12 abrupt), **80** refuted wrong-site/ordinal/phase attempts. Independently records first PC, later site/ordinal, raw field before and after each write, and single frame-owned array/constructor. No second continuation after first rejection; second rejection retains first write/actual binding and exposes no final scalar. Fixed authored phase relation, not a scheduler proof.
- Exact detached `bc56900d9dbf22a0ea8607c0193f17289a3a6de4` at `~/projects/.esm-proof-audit/bc56900d`: full focused `owned-record.test.mjs` independently **40/40** incl scoped wire. `bun check-linked-two-site-owned-resume.mjs ~/projects/.esm-proof-audit/bc56900d` **4** actual linked/source/Node cases: all three typed fixtures re-emit byte-identical; source awaited literals and actual Linked PC/sites projected independently; one receiver and array, new cursor traversal per spread (not retained live iterator), before/after first or second rejection raw7 vs raw2, success raw0. Genuine second await payload 12→0 still emits identical public result and trace, but transplanting prefix fails; reversed genuine suspension predecessor fails as well. No lease, authenticated restore, external receipt, wider TLA or formal proof.
- Exact prior v5 same-module resumed mixed `10db062d2025398a951496a2f4e884c5389f7963` at `~/projects/.esm-proof-audit/10db062d`: exact coexistence command independently **257/257**, zero failures. This is single intrinsic await on private heap over mixed wire, not two-site v6 mixed.

### Live Array cursor across a controlled await: native source relation

- `node experiments/inline-program/check-live-cursor-await-source.mjs` (26.9.0) and Bun 1.3.4 independently **5** authored native/finite controls. Consume index 0, pause retaining exact target, then live slot replacement, equal-valued decoy mutation, own undefined vs hole, shrink or growth. Same owning frame/ordinal and next index required by abstract projection. Native built-in Array iterator reads current length/data after await, and exhaustion stays sticky after regrowth; identical undefined read does not collapse own-slot presence. The native comparisons execute authored fixtures only. **These are model/native behaviors, not claims of runtime shrink/growth/custom cursor, durable trusted restore, or implementation verification until exact linked overlap.**
- Exact prior two-site /6 mixed `3a9522f067fa8db34f6d0223b715615dfb3fe60e` at `~/projects/.esm-proof-audit/3a9522f0`: exact coexistence command independently **258/258**, zero failures (73.77s). Actual two-site private module mixed wire, not later live-cursor mixed.
- Exact detached live Array cursor `e6659a8603adc5ab07e52032498609d1638afbdf` at `~/projects/.esm-proof-audit/e6659a86`: full focused `owned-record.test.mjs` independently **41/41** incl scoped wire. `bun check-linked-live-cursor-await.mjs ~/projects/.esm-proof-audit/e6659a86` aligns **4** actual linked/Node runs to pure cursor oracle and byte-compares strict TS5.9.3 three fixture emits. Same target/cursor index1 on pause, post-resume own extension length2 permits new second value (9/0) and advances index2 without a second allocation. Rejection42 retains index1/length1 and no result. Genuine alternate awaited payload11→0 yields identical result/outward trace but original replay fails; altered inspected index cannot stand in for actual pending state. Narrow actual resize is extension via one own index write; native-only shrink, decoy, sticky exhaustion, external ownership or durable resume are not inferred.

### Repeated same lexical await in ordinary live Array for-of

- Exact detached `639feab8e9c67a4adc0bcdac536fd2f42e7fdd8c` at `~/projects/.esm-proof-audit/639feab8`: full focused `owned-record.test.mjs` independently **42/42** incl scoped local wire. `node check-array-for-of-intrinsic-model.mjs` separately specifies four bounded source paths and rejects seven reordered/extra visits. `bun check-linked-for-of-intrinsic-resume.mjs ~/projects/.esm-proof-audit/639feab8` compares **5** actual/native routes and strict TS5.9.3 byte-identical base fixtures. Same lexical body-site yields increasing dynamic occurrence/index only on an actual visit; guard-break has none, reads first value only, and still settles once. Real 8→9 mutation visible on next iteration, break after 9 vs exhaust reads 99 only in intended path, rejection consumes the two read occurrences but does not finish or publish. Changing actual await payload11→0 preserves exact public result yet rejects transplanted prefix, as does reversing genuine first/second suspended rows. Ordinary Array-owned for-of only; no `for await`, custom close, host permission, restore authority or theorem.
- Exact prior live cursor /1 mixed `ec51314777f5945e0cf16e1d927b737ba656eaf9` at `~/projects/.esm-proof-audit/ec513147`: exact coexistence command independently **259/259**, zero failures. Manifest pairs actual cursor compiler/reducer with exact inspection patch `5b53d8cbf29a6dd88adab393b660384f6af7e8e0`; mixed test asserts the initialized cursor cell reports only `{kind:'owned-array-cursor'}`, separate from `ownedCursors` journal. No public handle grant. Not the later for-of /2 mixed gate.

### Pending completion through a loop-body awaited finally

- `node experiments/inline-program/check-loop-finally-await-source.mjs` (26.9.0) and Bun 1.3.4 independently **17/17** authored source paths each. Distinct pending normal/break/continue/throw and normal/break/continue/throw cleanup at first visit; second iteration always uses fixed break/normal cleanup. Pending control is traversed through exactly one visited cleanup with live async pulse; normal keeps its cause, abrupt replaces it, unvisited break schedules no cleanup. Continue→break and break→continue can share scalar output 17 but have different cursor/read and cleanup histories; original throw42 preserved or replaced by cleanup43. These bounded ordinary authored controls are not evidence that the linked runtime admits all combinations, custom cleanup or an implementation theorem.
- Exact detached /3 `716aac65149e944a4838a24c632267cebab9af76` at `~/projects/.esm-proof-audit/716aac65`: full focused `owned-record.test.mjs` independently **43/43** incl scoped local wire. `bun check-linked-for-of-finally.mjs ~/projects/.esm-proof-audit/716aac65` maps **5** linked/Node cases through independently extracted exact source conditional controls and completion choice; strict TS5.9.3 byte-exact on four original fixtures. Per-visit continuation has same body-site/current index, exact pending break/continue/rejection and one observed cleanup. Normal preserves pending rejection, synchronous authored break overrides it and exits without another read, successful continue advances live mutated array. Valid alternate payload11→0 leaves public result/trace identical but replay rejects genuine old prefix. **Actual await is in protected body, cleanup itself synchronous**; broader authored awaited-cleanup model above is native-only. No proof, arbitrary close/catch/host semantics, or /3 mixed assertion at this pin.
- Exact prior /2 repeated for-of mixed `9aba0e16e83c8e6f76c5c6f07afeec5e76093b9f` at `~/projects/.esm-proof-audit/9aba0e16`: exact coexistence command independently **260/260**, zero failures. Actual repeated same site /2 mixed wire, not later protected finally /3 mixed coverage.
- Exact detached /4 awaited cleanup `8c6b30d65aa808ebf023193c2e2a8c6beadac9e8` at `~/projects/.esm-proof-audit/8c6b30d6`: full focused `owned-record.test.mjs` independently **44/44** incl scoped wire. `bun check-linked-for-of-await-finally.mjs ~/projects/.esm-proof-audit/8c6b30d6` checks **6** actual/Node cases and strict type emit on four original fixtures. Independent source projection tracks live mutation, body→cleanup wait at same numeric offset but different qualified phase, protected typed pending control and occurrence, one cleanup per visited item, no advancing read while cleanup parked. Normal awaited cleanup preserves earlier reject42; cleanup rejection42 can produce identical terminal reason yet recorded cleanup/occurrence4 replaces protected body/occurrence3 and prefix is not interchangeable. Genuine change fulfilled cleanup value22→0 preserves public output, swapped history refused. Only authored bounded ordinary array for-of with two intrinsic phases; no broad for-await, trusted restore, arbitrary Promise cleanup, mixed /4 assertion or theorem.
- Exact prior /3 synchronous finally in suspended for-of mixed `4c22cf24a15a21e5e9ca69d2ede29ea83bc19bc8` at `~/projects/.esm-proof-audit/4c22cf24`: exact coexistence command independently **261/261**, zero failures. Actual protected await with synchronous finally over mixed Cap'n Web, not awaited /4 mixed evidence.

### Two nested native finally extents over controlled awaits

- `node experiments/inline-program/check-nested-finally-source.mjs` (26.9.0) and Bun 1.3.4 **32/32** authored cases each: 4 pending kinds × 4 inner cleanup kinds × fulfilled/rejected outer wait. Held inner and outer gates prevent next read/publication until their designated completion. Compositional source relation selects inner override or preserves input, then chooses outer override; distinct selected continues/breaks can have identical trace and final reason44 after outer rejection. This intentionally broad native-only domain is not an engine conformance claim for actual incoming profile, nested awaited cleanup/catch/host authority, or general proof.
- Exact detached nested /5 `beaaa326eee757bf8b0368fd1e73e4eeee6941df` at `~/projects/.esm-proof-audit/beaaa326`: full focused `owned-record.test.mjs` independently **45/45** incl scoped wire. `bun check-linked-nested-finally.mjs ~/projects/.esm-proof-audit/beaaa326` compares **6** actual/isolated Node histories to independently projected inner+outer Completion. Base four typed strict TS5.9.3 emit byte-identical. Inner synchronous break replaces protected throw42, so awaited outer receives break (not original throw), preserves it on success or replaces with reason and qualified outer region on failure. Same terminal reject42 from body vs genuine awaited outer change does not conflate origin; unused successful outer 22→0 preserves public result/trace but swapped replay refused. Incorrect, same-offset inner region inspection rejected; no advancing read while outer parked. Scope exactly one inner synchronous and one outer awaited cleanup, not general nesting or both awaited, durable trusted restore, mixed live /5, or formal proof.
- Exact prior /4 awaited finally mixed `5cd24808eb010f6f1dd829a0cb5bfe5face56039` at `~/projects/.esm-proof-audit/5cd24808`: exact coexistence command independently **262/262**, zero failures. Actual phase-distinct awaited loop cleanup over mixed Cap'n Web, not nested /5 mixed coverage.
- Exact detached /6 `a3256d6e2989e1a9edff1037937d9a5745f1a55b` at `~/projects/.esm-proof-audit/a3256d6e`: full focused `owned-record.test.mjs` independently **46/46** incl scoped wire. `bun check-linked-double-await-finally.mjs ~/projects/.esm-proof-audit/a3256d6e` compares **6** actual/Node cases with independent finite Completion fold; four original typed fixtures re-emit byte-identically. Three region-qualified awaits share numeric local offset but use six increasing occurrences across two visited items. Pending inputs preserve actual reasons 42→77→99 through body, inner rejection, outer rejection; held inner/outer scopes do not read next or publish. Genuine outer rejection42 equals body result but changes qualified route; changing successful awaited scalar22→0 preserves public trace yet original replay refuses. Wrong region and duplicate occurrence reject even with otherwise matching state. This intersects native held-gate model where both cleanups await and either preserves or throws, not the broader break/continue cleanup override matrix, generic nesting, durable checkpoint authority, or a theorem.
- Exact prior /5 nested synchronous-inner/awaited-outer mixed `5a5536c2383a33b753e460fba0b55a409a651720` at `~/projects/.esm-proof-audit/5a5536c2`: exact coexistence command independently **263/263**, zero failures. Actual nested cleanup handoff over mixed Cap'n Web; no assertion of mixed /6 double awaited cleanup.

### Lexical catch before a held awaited finally (independent source staging)

- `check-catch-await-finally-source.mjs` independently models a bounded normal or numeric throwing body, recover/rethrow with lexical catch binding or an intentional nested same-name shadow, and normal/rejecting awaited cleanup. The catch identifier is not the completion tag; the enclosing same-name value is restored in finally. A selected throw/normal completion remains pending until cleanup settles, and a cleanup rejection can replace an identical scalar payload without preserving its origin. Held native cleanup allows neither execution of its suffix nor result publication before release.
- Node 26.9.0 and Bun 1.3.4 each passed 48 authored observations vs source-model cases, 72 model certificate region/binding retargets refused, plus three malformed typed input controls. Native cannot observe internal region tags or cell identities; those refusals belong to the finite independent relation only. No linked runtime coverage for catch, broad source grammar, authority, or theorem asserted here.
- Exact detached /7 `bab94bef73162f36f1950ad488b0451441df8f31` at `~/projects/.esm-proof-audit/bab94bef`: `owned-record.test.mjs` independently **47/47** incl strict TS5.9.3 byte equality for four original fixtures, scoped wire and replay. `bun check-linked-catch-finally.mjs ~/projects/.esm-proof-audit/bab94bef` independently checks **5** actual linked histories against extracted bounded source branches, four exact native public controls. Rejected protected body binds number 42 or 43; local catch produces continue or fresh throw44, pending until actual awaited cleanup; cleanup rejects99 without another body read and replaces the selected throw. Authentic alternate catches42 and selects continue, versus 43→throw44; both yield terminal 99 but distinct observations and substituted replay refused. Catch reason used outside its region in finally fails admission. Broader native lexical shadow, nonnumeric cases (not in finite source fragment), trusted durable restore and kernel proof not asserted.
- Exact /6 double-awaited mixed `dbb397f5e2d57223b7a3f3fe28a8aea8e77a5497` at `~/projects/.esm-proof-audit/dbb397f5`: independent full coexistence runner **264/264**, zero failures. Actual tested mixed Cap’n Web covers successive inner and outer await, not the newer /7 lexical catch profile.

### Owned lexical catch suspended before awaited finally

- Exact /8 `f19f42bbd136d118235fbfd9559be1f734c7a813` at `~/projects/.esm-proof-audit/f19f42bb`: detached `owned-record.test.mjs` independently **48/48**, includes stringent checked TS5.9.3 unchanged emit and scoped Cap’n Web checks. `bun check-linked-awaited-catch-finally.mjs ~/projects/.esm-proof-audit/f19f42bb` independently projects **5** real linked and **5** exact isolated Node cases. Numeric caught binding lives at the catch suspension, disappears at cleanup, and is observed again only on fulfilled catch await. A new catch rejection skips that read and is not caught again at the same lexical catch; both failures execute cleanup before terminal rejection without publishing. Authored rethrow43 vs genuine catch-await rejection43 share catch region/occurrence4 and final scalar but differ in local source site and prefix; mismatched witness rejects. Referencing reason in finally is refused at compile time. This is bounded lexical scope/order conformance, not authority, arbitrary handlers, or a theorem; broader shadow cases remain native/model only.
- Exact preceding /7 mixed `1cc86e6edbe28f9cda5f199266f1a1a9e95fda6c` at `~/projects/.esm-proof-audit/1cc86e6e`: independently **265/265**, zero failures; covers lexical catch followed by awaited cleanup on actual mixed Cap’n Web, not /8 where catch itself awaits.

### Custom synchronous IteratorClose after awaited body (independent source staging)

- `check-owned-iterator-await-source.mjs` independently compares **24** exact held-promise native cases per Node 26.9.0 and Bun 1.3.4: exhaustion, break, continue, body throw, await rejection, next failure; first/second visit × normal/throwing synchronous close. After each body suspends, a microtask pulse demonstrates no next pull, close invocation, or final publication. Exhaustion and next failure do not close; break closes once, and a close failure replaces it. Existing body/await throws survive a throwing close after its prior observable effect.
- Held-out abrupt paths can have exact same public trace and reason42 (body throw vs break then close throw). The model distinguishes pending source kind/origin; native public output does not directly expose an internal origin tag. This only stages authored source behavior for an upcoming linked artifact, not proof, arbitrary/custom async iterator support, or mixed wire evidence.
- Exact detached `b9f436c25c4d65a187d932460c2c993fa7af1e95` at `~/projects/.esm-proof-audit/b9f436c2`: scoped `owned-record.test.mjs` independently **49/49** incl native pulses, byte-exact checked TS5.9.3 emit and scoped local Cap’n Web. `bun check-linked-owned-iterator-await.mjs ~/projects/.esm-proof-audit/b9f436c2` independently projects **6** actual linked histories and **5** exact isolated native comparisons; exact next/close order, genuine suspensions, writes, and first failure origin. Held-out break with close throwing42 and genuine body await rejection42 followed by close throwing99 have equal full public results and trace, but different pending completions, origin and write effects; substituting histories is refused. No next/close in a pending body prefix; exhaustion and next failure do not close. Only authored narrow custom synchronous iterator with intrinsic awaited body, no AsyncIteratorClose or arbitrary host support.
- Exact preceding /8 awaited-catch mixed `16470c0e38c89ca8ce13573b08deb8c6b08e80cd` at `~/projects/.esm-proof-audit/16470c0e`: independently **266/266**, zero failures. Full actual mixed Cap’n Web covers awaited lexical catch, not custom owned IteratorRecord.

### Custom async IteratorRecord with distinct method and consumer turns

- Exact detached `cc94cfe53c36826f570dcc8f913491e1d425ee4c` at `~/projects/.esm-proof-audit/cc94cfe5`: full `owned-record.test.mjs` independently **50/50** including strict TS5.9.3 unchanged emit, native and scoped Cap’n Web. `bun check-linked-owned-async-iterator.mjs ~/projects/.esm-proof-audit/cc94cfe5` independently derives source FIFO from approved fixture text and checks **6** actual linked tapes plus **5** exact native pulse comparisons. Internal next-method await and consumer remain distinct; return-method await cannot publish result before its consumer runs; exhaustion and next rejection do not close. Break loses to rejected close, while pending body throw wins over rejected close. Genuine alternate close reject42 and earlier body throw42 produce identical full public results but opposite origin, and replay rejects substituted prefixes. Authored static intrinsic scopes only; no general async iterator theorem, unrelated host, or mixed async-iterator assertion.
- Exact preceding sync custom iterator with awaited-body mixed `522633980ff0436514c8e7afffc2eab557b2e033` at `~/projects/.esm-proof-audit/52263398`: independently **267/267**, zero failures; actual mixed Cap’n Web, not async custom iterator coverage.

### Async-from-Sync value wrapping vs actual async methods

- `check-async-from-sync-source.mjs` uses held source-only value/close gates and bounded per-case child processes. Pinned [ECMA-262 2026 §§27.1.5.2.1/.2/.4](https://tc39.es/ecma262/2026/multipage/control-abstraction-objects.html#sec-asyncfromsynciteratorcontinuation) permits synchronous close on a rejected wrapped next value when not done, but not for direct abrupt IteratorNext or a done:true value. Consumer-requested return wraps and awaits its value independently, and cannot repeat close on rejection. Observed Node 26.9.0 calls close on direct next throw53 (Bun1.3.4 and spec do not); Bun calls close on a rejected done:true value (Node and spec do not), and did not settle in a 1.25s child budget on rejected yield plus synchronously throwing close (Node/spec retain original rejection42). The bounded timeout does not claim permanent nontermination. These divergent cases are outside the validated linked profile.
- Exact linked /2 `e1885242387856e0a9eaf0eb383f1d7a910041fb` at `~/projects/.esm-proof-audit/e1885242`: focused `owned-record.test.mjs` independently **51/51**, includes strict TS5.9.3 byte equality, scoped Cap’n Web and two-engine native controls. `bun check-linked-owned-async-from-sync.mjs ~/projects/.esm-proof-audit/e1885242` projects **6** actual linked FIFO histories from exact source literals, **5** native comparisons each Node/Bun. Next unwrap→consumer uses one request; rejected next value calls synchronous close before its consumer but creates no return unwrap; explicit break/body abrupt has actual return unwrap→consumer. Genuine return reject43 and body throw43 give identical full public results but distinct source reason owners and rejected substituted replay. No generalized proof, arbitrary iterators, host callbacks, or /2 mixed coverage asserted.
- Exact preceding custom async iterator /1 mixed `509860d7dbac0fffa1b299b6b3ae7925d29afc1d` at `~/projects/.esm-proof-audit/509860d7`: independently **268/268**, zero failures. Actual mixed Cap’n Web covers distinct async method and consumer turns, not Async-from-Sync /2.

### Private Error identity survives awaited catch and cleanup

- Exact detached `bfc28e4f30ab24cecdaec43f3eb3f0af314b292c` at `~/projects/.esm-proof-audit/bfc28e4f`: focused linked `owned-record.test.mjs` independently **52/52**, including strict TS5.9.3 unchanged output and scoped wire. `bun check-linked-owned-error-catch.mjs ~/projects/.esm-proof-audit/bfc28e4f` independently projects **6** actual tapes and **4** exact native comparisons. Same-message TypeErrors share a sanctioned public rejection projection (kind, name, numeric cause) but distinct identity. Catch pending and cleanup pending carry the chosen identity and actual rethrow preserves it unless that cleanup fails. Two genuine sources making both identity branches observe61 retain different selected cell identities but equal whole public results. Their substituted replay histories are refused. No expanded object identity/host handling, trusted restore, or general theorem.
- Exact preceding Async-from-Sync mixed `ad2834924958736c8fc8db21b82899804187e94b` at `~/projects/.esm-proof-audit/ad283492`: independently **269/269** with zero failures (84.62s). The actual mixed Cap’n Web batch distinguishes rejected next value synchronous close from awaited return. No opaque Error /9 mixed claim.

### Typed thrown payload presence through catch and cleanup (source stage)

- `check-typed-catch-payload-source.mjs` checks **49/49** independent authored native cases each Node 26.9.0/Bun 1.3.4, with held catch and cleanup gates: absent throw vs present undefined, null, false, zero and two genuine Error instances with identical name/message/cause. Recovery path has no catch slot; rethrow retains the exact observed private identity; cleanup throws replace any prior completion, including present undefined. The finite source relation refuses **342** absent/tag/identity mutations and models sanitized Error public outcomes. These tests are source/model only, not current linked support for the listed scalar tags, arbitrary objects/host Error transport, or proof.
- Exact linked /10 `f9ff7c5a75c2d129dbeb4a410b2b9c09ad52db6d` at `~/projects/.esm-proof-audit/f9ff7c5a`: full focused `owned-record.test.mjs` independently **53/53**, including eight checked TypeScript 5.9.3 byte-identical/native/scoped mixed-lane RPC controls. `bun check-linked-typed-catch-payload.mjs ~/projects/.esm-proof-audit/f9ff7c5a` independently compares **8** actual linked and **8** native histories: explicit undefined tag remains present in catch and public rejection, raw null/false/0 stay distinct, repeated owned Error remains opaque and rethrows by identity. Removes or substitutes the bound field and replay rejects. Four actual mixed lanes have identical whole public results (same Error and observations) but substituting the genuine undefined replay tape into any of the other three artifacts is refused. This bridges only exercised fixed source overlap in the earlier 49-case independent scalar+cleanup model; no arbitrary cleanup payload, trusted durable restore or proof claim.
- Exact prior /9 opaque Error mixed `591ca267265a2cf0f485792619fc605bca073f52` at `~/projects/.esm-proof-audit/591ca267`: independently **270/270**, zero failures; covers private Error identity and public sanitization in actual mixed Cap’n Web, not mixed scalar+Error /10.

### Number and absent/present completion representation (independent source stage)

- `check-number-completion-representations.mjs` independently checks a finite table for the exact historical special-number codec `14c622e6198e7dfbe8ce78ad57e4ab98a22c9618` and scalar identity helper `04c64e93244bb33a4d6447cabfd273bfaee80e53`: **108** ordered-pair/mode comparisons each Node 26.9.0/Bun 1.3.4, six native awaited catch/rethrows each, and absent/present/invalid-encoding negatives. Strict equality equates +0/−0 and rejects NaN self; SameValue distinguishes zeros and accepts NaN self; SameValueZero accepts both. −0 and NaN exact JSON-safe tags differ from number 0/null, while tagged undefined is distinct from an absent slot. Independently reran old real stepped Scalar/3 with `check-exact-number-presence.mjs` at the same exact codec pin. These are independent historical controls and source relations, not a claim current linked catch accepts new Number tags, generalized numeric behavior, or formal proof.
- Exact prior /10 mixed `b71e95893020114eda13b7ce657fb0cc28f6e379` independently **271/271**, zero failures (84.98s); actual mixed Cap’n Web present falsy primitive/opaque Error lanes, not special-number /11.
- Exact /11 `c89cefc42f5225d138229e1a37f500bc57100e09` at `~/projects/.esm-proof-audit/c89cefc4`: detached `owned-record.test.mjs ground-scalar-tag.test.mjs` includes shared special-number data codec validation and unchanged checked TS5.9.3 native/scoped wire. `bun check-linked-exact-number-catch.mjs ~/projects/.esm-proof-audit/c89cefc4` independently verifies **4** genuine linked/ **3** native source histories. +0 and −0 both pass strict compare to 0, only their right SameValue branch fires, and catch keeps the tagged −0 or raw 0. Held-out positive mixed path uses same marker and continues as the negative path; whole public result equals prior mixed but replay substitution refuses. Historical codec accepts other tags, but new actual Module source support demonstrated here only for zero signs, not NaN, Infinity, arithmetic, or theorem.
- Exact /12 `0b4f0871f7e664de6309b1be8ff7c81a8e6773c5` at `~/projects/.esm-proof-audit/0b4f0871`: `bun check-linked-nonfinite-number-catch.mjs ~/projects/.esm-proof-audit/0b4f0871` independently verifies **6** genuine linked and **4** exact native histories. NaN fails strict self equality; both infinities pass strict self equality; SameValue picks the exact tag. Actual catch retains the respective Number tag to rethrow, while /11 refuses the new NaN source. Two genuine held-out mixed ±Infinity sources produce exactly identical complete public Error and trace but distinct catches; swapped replay fails. This is exact authored AST support for NaN and signed infinities, separate from historical codec evidence; not general arithmetic, broad builtins, or a proof.
- Exact /12 combined focused `owned-record.test.mjs ground-scalar-tag.test.mjs` independently **56/56**, zero failures (19.68s), includes unchanged checked TypeScript artifacts and scoped wire. Exact preceding /11 signed-zero mixed `c29882628ba5ab6f6cfc9fa2f1460b7983c92226` at `~/projects/.esm-proof-audit/c2988262`: full actual mixed Cap’n Web independently **272/272**, zero failures. Not /12 consolidated mixed evidence.
- Exact /13 `c4722a5c499dcd7b92745131432dd8bbdc9c992b` at `~/projects/.esm-proof-audit/c4722a5c`: independently **57/57** focused across `owned-record.test.mjs ground-scalar-tag.test.mjs`, includes five unchanged TS5.9.3 emitted fixtures, native/scoped wire, malformed noncanonical BigInt decimal and lone-surrogate refusal. `bun check-linked-ground-catch.mjs ~/projects/.esm-proof-audit/c4722a5c` adds **8** real linked and **8** exact isolated Node checks. BigInt 9007199254740993 stays exact and differently typed from Number; BigInt7 and string '7' do not match numeric 7; lexical Unicode escapes decode identically to the same literal text, but decomposed Unicode does not compare equal. Two genuine source variants continue after distinct BigInt7/string7 catches then produce the same complete sanitized Error and trace; cross-tape replay refused. Only bounded exact AST ground scalar coverage; no arithmetic, normalization policy, authority/authentication or theorem claims.
- Exact preceding /12 nonfinite Number mixed `ba7fed4b6964d836c659c84969df7c8acca91106` independently **273/273**, zero failures; actual mixed Cap’n Web covers NaN and ±Infinity, not /13 BigInt and strings in the consolidated batch.

### Owned record identity as a thrown payload

- Exact /14 `e1c87512085d201b34c1560d811f91b7cb318aa8` at `~/projects/.esm-proof-audit/e1c87512`: independently **58/58** focused across `owned-record.test.mjs ground-scalar-tag.test.mjs`, includes exact TS5.9.3/native and scoped Cap’n Web. `bun check-linked-owned-record-catch.mjs ~/projects/.esm-proof-audit/e1c87512` checks **4** linked and isolated native source tapes by an independent minimal heap with two originally equal records. Catch identity survives its await, then an approved own scalar changes 7→9 and is read live. Selected object identity persists through pending cleanup and actual rethrow. A genuine consistent swap of both lexical owner references retains identical complete public trace and `{kind:'opaque-owned-record'}` rejected payload but distinct selected reference; cross-artifact replay refuses it. Native identity uses a separate local WeakMap observation, not a portable export/handle. Bounded approved own value only, no proof, prototype/host semantics or authority asserted.
- Exact preceding /13 BigInt/string mixed `c5f97d2d9b45281a8fc681f17bb14abfe4648f99`: independently **274/274**, zero failures. Actual consolidated Cap’n Web catches exact UTF-16 strings and bounded BigInt; not /14 record catch mixed coverage.

### Owned local Symbol identity as a thrown payload

- Exact /15 `d946f3b32fe3a98811593882ea99215a12c3fc9b` at `~/projects/.esm-proof-audit/d946f3b3`: `bun check-linked-owned-symbol-catch.mjs ~/projects/.esm-proof-audit/d946f3b3` checks **4** actual linked and **4** isolated Node histories against independent key identities and guarded own slots. Equal-description allocations remain distinct; catch retains selected symbol through await into scalar property lookup, finally and rethrow. Co-swapping the thrown key and the corresponding two field values yields equal whole public trace and `{kind:'opaque-owned-symbol'}` rejection with the other selected symbol; exact replay substitution fails. Local private native identity map is instrumentation, not output or portable authority. No global Symbol registry, raw Symbol output, unguarded lookup, or general proof.
- Exact /15 combined focused `owned-record.test.mjs ground-scalar-tag.test.mjs` independently **59/59**, zero failures, includes unchanged checked TS5.9.3 bytes and scoped native/Cap’n Web. Exact preceding /14 record identity mixed `bb9534aeaec4a47cfc2fe8b3e43fdae063970227` independently **275/275**, zero failures; actual mixed record coverage, not consolidated /15 Symbol evidence.

### One linked catch over a finite per-row inferred payload union

- Exact /16 `453201b9f2e190a45abe9b99938950c4865f2eb7` at `~/projects/.esm-proof-audit/453201b9`: `bun check-linked-union-catch.mjs ~/projects/.esm-proof-audit/453201b9` independently derives selected leaves by evaluating authored fixed row selectors, compares actual receiver-derived number/record vs number/record/symbol domain, and verifies **3** genuine linked and isolated native tapes. The pair has no Symbol cells or owned Symbol snapshots; the triple reads approved fields only after identity guards; an unreachable selector is rejected. Co-swapping actual selected private Symbol and owned slot literals preserves the entire public trace and rejection while the selected token changes, and cross-replay refuses. The source relation is fixed-row and doesn't generalize to arbitrary control-flow inference, trusted restore, or proof.
- Exact /16 combined focused `owned-record.test.mjs ground-scalar-tag.test.mjs` independently **60/60**, zero failures, includes byte-identical checked TS5.9.3 source emission and scoped local wire. Exact preceding /15 mixed `788a21f95bba97659d29d46fa826b76aa92b9590` independently **276/276**, zero failures, actual mixed Cap’n Web local Symbol identity, not consolidated /16.

### Structural pure ordinary translation argument

- `ORDINARY-TRANSLATION-PRESERVATION.md` states an independent source/target grammar, typed lexical-environment relation and induction for all related inputs, including lazy selected arms and pending throw before overriding finally return. It isolates integer budget/overflow and signed-zero preconditions, administrative trace projection, no ambient authority, no parser/implementation theorem or machine-checked claim. Exact historical /1-/2 runner entry admits 0–3 inclusive and signed −0; small tree size and literal bounds imply a safe intermediate arithmetic bound on that domain. `bun check-ordinary-preservation-counterexample.mjs ~/projects/.esm-proof-audit/59aade00` independently runs actual historical linked Programs: two admitted source/artifact pairs agree at argument 2 but disagree at 3 (4 vs 5); qualified derivation refuses pairing the first source with the alternate IR even at the agreeing valuation. Finite runtime checks remain separate from the inductive model.
- Exact prior /16 inferred-union mixed `3dca43cd6dd94f7b61c9f3e93c63aeb0bdda9010` independently **277/277**, zero failures; actual Cap’n Web manifests derive reachable selector domains, unlike a caller claim. Does not attest the subsequent pure translation certificate.
- Exact pure certificate `bf372afdd4fa388a6aa1cdcc522206d45f71d939` at `~/projects/.esm-proof-audit/bf372afd`: independent detached `bun test ordinary-translation-certificate.test.mjs ordinary-translation-witness.test.mjs` **5/5**. `bun check-ordinary-manual-certificate.mjs ~/projects/.esm-proof-audit/bf372afd` constructs two valid 10-rule derivations with hand-specified source span/target path positions, not importing or invoking the proposal generator. The checker rejects stale cross-source/artifact evidence, formal substituted for initialized lexical read, and reordered premises. Direct actual runner matches independent formulas/branch selections for **10** bounded cases, including distinct returned −0, and rejects five out-of-contract values. Both programs agree on the tested arm at 2 but produce 4 vs 5 at 3; no runtime result is used in certificate validation. Review: checker independently projects source and target and verifies typed ordered structural rules, never invokes evaluator, compiler or proposed certificate generator. Its optional written soundness induction for a pure selected callable assumes faithful parser, projections and runtime rules; it neither machine-checks those assumptions nor upgrades older abrupt witness into /1 certificate support.
- Exact abrupt certificate `804489fe10e59356a43b2febf5e341175273a083` at `~/projects/.esm-proof-audit/804489fe`: independently **7/7** focused certificate/legacy witness tests. `bun check-ordinary-manual-abrupt-certificate.mjs ~/projects/.esm-proof-audit/804489fe` supplies **2** independent hand-authored 9-rule proofs without proposal generator. They structurally close fresh const binding, protected numeric throw, typed pending handoff and cleanup numeric return. Ten actual runner checks over both programs and five exact admissible values show public results match identically (including −0) while protected payload differs (n+1 vs n+2); runtime event comparison verifies the ordered handoff. The checker refuses stale source/target evidence, protected lexical/formal substitution, a cleanup result pointed at protected operand, and false cleanup entry kind. The model induction in `ORDINARY-TRANSLATION-PRESERVATION.md` compares protected completion before overriding public return; native public output alone cannot observe that pending payload. No mechanically checked theorem or authorization claim.
- Exact pure certificate mixed diagnostic `68f88cb8e00d0879ecd474d2cd75e273adff5ace`: independent full Cap’n Web coexistence run **278/278**, zero failures; validation evidence remains independent of invocation authority. Does not cover the newer abrupt certificate on that mixed pin.
- Exact prior abrupt certificate mixed `b39d387267f2b584cc47d94214ea66f25aa4cfaa` at `~/projects/.esm-proof-audit/b39d3872`: independently **279/279**, zero failures. Actual chosen Cap’n Web receiver compares pending facts diagnostically, not as caller authority.
- `DIRECT-ASYNC-TRANSLATION-PRESERVATION.md` separates one lexical site/typed continuation expression induction over all related admitted valuations from the conditional dynamic refinement with independently valid live receiver delivery (no dynamic authority from proof data). Re-ran historical exact d044e387 110 closed table rows and four mutants against 111 actual scripted runs/six frame transitions each; bounded table evidence is not proof, not an activation mapping, and not an audit of a new certificate.
- Exact async owned certificate `b0553f90c5d62a994676eeb27d1f343dc19b634f` at `~/projects/.esm-proof-audit/b0553f90`: independently **4/4** async certificate/legacy witness tests. `bun check-async-manual-owned-certificate.mjs ~/projects/.esm-proof-audit/b0553f90` checks two manually assembled static packets without importing the proposal generator. Scope paths, implicit site, ordered expression and correct caller destination verified; wrong static site, reordered premises, reply/formal crossover, foreign destination and stale dormant arm refused. Six actual delivered-frame controls compare matching argument vs reply branch and rejection: reply4 both artifacts exactly agree, reply1 they differ, rejection writes neither capture nor result. Wrong owner, stale occurrence, caller-supplied site, certificate-as-receipt and extra proof field all fail receiver fixture preflight despite successful static validation. This is a separate receiver mechanism observed locally, not cryptographic authenticity, unrestricted host authority, general runtime proof or mechanized theorem.

### Original GraphDL reader → pure linked diagnostic (no new authority)

- Exact rpc.do `1cf49ca18906ea7c8071b28c303547aa4b417e98` detached at `~/projects/.esm-proof-audit/1cf49ca1`, recreate reader with `git archive c95dff31 experiments/inline-program` in isolated temp; YAML 2.8.2 installed in the existing RPC dependency closure. Independent built-in original and certificate tests **3/3**, use exact two env vars from `INLINE-GRAPHDL.md`. `bun check-inline-graphdl-boundary.mjs ~/projects/.esm-proof-audit/1cf49ca1` independently reads actual original code scalar and checks CRLF/comment wrapper equivalence; both strip/keep chomp changes create different normalized source bytes but identical linked artifact, so stale diagnostic refuses. Extra wrapper metadata/duplicate field, appended executable source, dormant host probe, changed caller and unexported choose read refuse with zero probe calls. Separately running an independently admitted envelope yields observation7 and result12. Only fixed YAML reader and pure local harness; not MDXLD, authority, or proof. See `INLINE-PROGRAM-BOUNDARY.md` for proposed same-Program cross-repo consumer seam.
- Exact direct async certificate mixed `7bf24eaa0f24c16935a6133a4b93f474b51491da` independently **280/280**, zero failures. Actual diagnostic checked separately from wire receipt admission. Not an inline GraphDL mixed integration assertion.
- Independent comparator `check-inline-branch-program-consumers.mjs` uses the actual c95dff31 primitives reference and rpc.do `runPlan` at detached 5e50c2ec on the **identical serialized original branch Program** with versioned operations. Four input/mock pairs produce same ordered two calls and result; adapter's two acknowledgments are not part of the semantic projection, and changed versions/opcode/format reject in 8 preflight controls before effects. This is historic closed-profile equivalence for two interpreters, not proof of general registration/input policy or new linked namespace capsule convergence. `INLINE-PROGRAM-BOUNDARY.md` records cross-repo acceptance matrix and distinctions.
- Exact GraphDL vertical mixed `5e50c2eca1471fcccfc41b364427912535a64391` independently **281/281**, zero failures. Actual registered Cap’n Web execution remains a separate step from original GraphDL authoring normalization and pure diagnostic; not yet the new shared Program cut.

### New shared pure Program cut, exact two-repo pins

- Exact pinned primitives `334474c3a0f793a3deec08b073a684606a07460b` (materialize `experiments/inline-program` via archive), rpc.do `1f4add940c069bfd940296ca1947d250deb6ebfb` detached at `~/projects/.esm-proof-audit/1f4add94`: independent `bun test ordinary-program-cut-adapter.test.mjs` **2/2**, includes actual loopback Uint8Array equality over Cap’n Web. Use ORDINARY_PROGRAM_CUT_ROOT and `INLINE_PROGRAM_YAML` installed 2.8.2. `check-ordinary-program-consumer-cut.mjs` independently compares **three** exact GraphDL-derived/certified artifacts (12/13/14 with one observe7) and **four** deliberately uncertified well-typed artifacts in a primitives evaluator and actual linked RPC runtime, with byte identity and broker acknowledgments outside shared result. The one effect is an ordered observation record; no external dependencies or application I/O, fixed 0/3 caller harness, one numeric result, checked expression limit. Twelve wrong port/effect/budget/dependency/receipt/proof tries refused. These bytes are exact across consumers, but compact JSON is not unique global canonicalization: reordering top-level member keys yields different valid bytes and the same execution. There is no registration route, credentials/proof in Program, generic I/O contract, or production execution authority in this cut. Next gate: explicitly separate endpoint registration from optional evidence and prove (by conformance check, not theorem) same admitted artifact accepted on intended route while a different valid artifact or absent grant fails before evaluation.

### Shared abrupt Program cut, separate local typed internal trace

- Exact primitives `40f43107af55164c326368862309f96e60da24c7` and rpc.do `3564855a4fd805cebd54cb00a60c5103c2b30ecd` at `~/projects/.esm-proof-audit/3564855a`: independent `bun test ordinary-program-cut-adapter.test.mjs inline-graphdl-certificate.test.mjs` **5/5**, including actual loopback Cap’n Web exact bytes/public output. `check-ordinary-abrupt-program-consumers.mjs` independently validates **4** actual two-interpreter byte vectors with same outward result in each pair but different protected payload sequence (12/15 vs 22/25, then 30/40 vs 40/30). Compares exact actual ordered target signal projection against primitives interpreter: protected value/kind, entry to finally, selected branch, cleanup return and caller publication. Public returns only result and single observation, not pending facts. Probe checks **40** out-of-contract attempts and independently reproduces exact **891-byte** pure ABI from 334474c3. A larger well-typed derivation with two richer conditional bodies obtains valid optional authoring diagnostic but is refused by capsule's separate expression budget; proof neither widens profile nor grants execution. No registered authority or mixed consolidated pin asserted here.

### Shared intrinsic TLA Program cut, direct authored ESM

- Exact primitives `ec9a1d32a5d93b807b88617d8c2befbac5fb1274` and rpc.do `04c2184ffc90e2b7b0c960f5eaf6a79a2b9dd73d` at `~/projects/.esm-proof-audit/04c2184f`: independent combined intrinsic/ordinary adapter suites **5/5** incl actual Cap’n Web byte identity and native. `check-intrinsic-program-consumer-cut.mjs` adds **4** actual separate reference/linked direct ESM variants (fulfilled/rejected zero and 13; unrelated sibling 0 or 13). Same-byte compare through actual start→resume→settle, one queued resume, no parent read before settlement, held binding becomes initialized 0 distinctly from TDZ/rejected zero, separate settle publishes only on fulfillment. Genuine alternate already initialized sibling reference where the owned await binding is required refuses in both consumers, 8 controls. Existing pure/abrupt cut reader blob and RPC adapter unchanged from 40f43107/3564855a; independently reran 891-byte predecessor pure comparison, 4 abrupt traces and 40 invalid-domain controls at new pins. This is a direct authored ESM Program with a closed scalar intrinsic and one sibling, not GraphDL equivalence, external fixture receipts, authority, or proof.
- Exact preceding abrupt mixed `6952db04976d42611dba2a6276bac3ac38c40bd2` independently **283/283**, zero failures. Actual local wire registration ties exact abrupt bytes to a permitted route; public output excludes internal pending payloads. Optional diagnostics and shape admission are separate from that registration. Not consolidated intrinsic TLA mixed evidence.

### Stateful Program cut refinement preparation (source only)

- `STATEFUL-PROGRAM-REFINEMENT.md` separates same-byte two-consumer semantics from source-to-artifact correspondence and independent authority, with private object identity, phase/site/occurrence, ordered prefix, raw default/spread inputs and result publication relation. `check-stateful-program-refinement-source.mjs` compares **18** independent held-promise authored native cases each Node/Bun with **72** finite PC/identity/occurrence/early-publication negative state checks. Retained pre-await heap instance, exact same object field after successful resume; rejection leaves prefix only and no public result. Native does not expose portable PCs; the source operation stages a forthcoming exact linked bridge. No arbitrary heap/cursor/receipt/host capability, or theorem.
- Exact registered intrinsic mixed `2b38602631d51435559aaadc58cc2d2fcfa1185e` independently **284/284**, zero failures (93.05s); actual previously scoped closed intrinsic program byte/causal conformance at registered endpoint. Not consolidated stateful cut.
- Exact stateful primitives `40c96b470c5357c9e52fbc3967d46906da1c99c8` and rpc.do `02d9df40dce729cae3aaffae4961df13daea73a4` at `~/projects/.esm-proof-audit/02d9df40`: independent three Program-cut adapter suites **7/7**, incl unchanged checked TypeScript and loopback exact bytes. `check-stateful-program-consumer-cut.mjs` compares **5** actual byte-identical paired consumers against the prior independent typed source relation using linked start/resume/settle event evidence. Correct preawait allocation of the single receiver and both arrays remains live; no reallocation, and post-await spreads create fresh cursors with raw [0]/[0,undefined] or corresponding other payloads, not suspended cursors. Rejection retains initial field and prefix, no callee or output; success writes same instance and remains unpublished until settlement. Prior pure/abrupt reader and all prior adapters unchanged; refactored intrinsic reader still produces identical bytes and outcomes in all four held-out vectors tested with OLD_INTRINSIC_CUT_ROOT. This does not confer registration/authority or claim same-source proof from same bytes.

### Recovered registered v5 Cap’n Web run (2026-12-21)

Preserved existing integration worktree and its three tracked edits untouched;
copied its binary Git diff at exact prior verified mixed wire commit
`2b38602631d51435559aaadc58cc2d2fcfa1185e` (284/284, paired audit
`6956d4aa5f81d44dd4286b57027eafd1b57eb0e2`) into an isolated recovered worktree.
Pinned primitives `40c96b470c5357c9e52fbc3967d46906da1c99c8` and RPC adapter
`02d9df40dce729cae3aaffae4961df13daea73a4`. Focused rerun passed 1/1; full
manifest materialization and register/mixed wire runner passed 285/285, zero
failures (Bun 1.3.4, reported suite time 93.08 s). Exact local integration
commit `919c076ea882ba9eb59e754051c987285ce69623`,
`codex/graphdl-registered-v5-recovered`, `~/esm-v5-recovered.xEu01C/rpc`.
Prior WIP was not cleared. One-command hook override was necessary because
the unrelated Beads flush hook invokes obsolete `bd sync --flush-only`;
no shared hook config or Beads state changed.

Both interpreters retain the original private receiver and sparse arrays across
the single intrinsic await; each post-await spread opens a fresh cursor (not a
persisted iterator). Native and linked success yield 4/5 for omission versus
spread undefined. Rejection keeps observation 10, with no export. Registered
exact bytes and no private state on the public wire; no production/host
receipt/whole-language proof. Separate v6 heads were observed locally but were
not edited or verified in this recovery. Nothing pushed.

Separate v6 re-verification (reported by the independent v6 worker): exact
primitives `638334c3331408bcab613a46ed0f915c5da5adf6` and RPC adapter
`f90e067b3979d99e6bfde7bf9108c325d1542d9d`. Durable suite 310/310;
primitives 3/3 and focused adapter 3/3. Durable suite log:
`~/v6-reverify.3tvC2I/final.log`. These results are separate from the
registered mixed v5 result above; registered mixed v6 remains unverified
at this checkpoint.

### Registered mixed v6 continuation verification

Same recovered integration branch now at exact
`beb3139fc2d7fedd9a5efdf7303c9264824f77b3` (parent registered v5 `919c076`).
Pinned primitives `638334c3331408bcab613a46ed0f915c5da5adf6` and RPC
`f90e067b3979d99e6bfde7bf9108c325d1542d9d`. Focused 1/1; fresh full
pinned-manifest suite **286/286**, zero failures (Bun 1.3.4, reported
89.66s; log `~/esm-v5-recovered.xEu01C/v6-full.log`). Strict checked TS
5.9.3 emits all three v6 source fixtures byte-for-byte. Separate primitives
and linked interpreters agree on the exact v6 byte vectors and private frames:
first rejection never opens site 8; second rejection retains the first
write/spread without an export; success settles through both sites.
The registered socketless Cap’n Web batch preserves the v5 vector and
refuses valid cross-owner vectors and injected receipts. Private step/heap/queue
state stays off wire. No cursor restoration or general proof claim.
Original old WIP and independent live-cursor branch untouched; nothing pushed.

### Registered live Array cursor across intrinsic suspension

Recovered integration branch `codex/graphdl-registered-v5-recovered` is now
`a996f5559232943bfee9978453b98e6ff1861cf4` in `~/esm-v5-recovered.xEu01C/rpc`.
Pin primitives `d7d4862e6f65883303b53478d4c10717fa030cde` and RPC
`7cc070f0bc386bd0c75dd470ae2f0bd702090758` from the read-only local clones
`~/v6-reverify.3tvC2I/{primGit,rpcgit}` using manifest env
`CURSOR_PRIMITIVES_REPO` and `CURSOR_RPC_REPO`. Prerequisite
`PRIMITIVES_REPO` still points at the original primitives object database.
Focused 1/1; fresh full manifest **287/287**, zero failures (Bun 1.3.4,
reported 90.16s; `~/esm-v5-recovered.xEu01C/cursor-full.log`).

Same Program bytes reach both independent and linked interpreters, matching
all private steps. Checked TS 5.9.3 emits byte-exact archived source for
three native 9/0/reject controls. An existing cursor's same array extends
from length 1 to 2 on resume and the cursor reads its next index; failure
retains index/length 1 and publishes no export. Actual registered Cap’n Web
one-batch wire withholds all private state, preserves the prior v6 lane and
byte vector, and refuses admitted cross-registration substitutes as well as
external receipts. No production endpoint, restoration, or formal proof.

Separate independent bounded repeated-await for-of cut, not registered mixed
at this checkpoint: primitives `9d4a117ae02455cf0447f94d391b917f6481142e`,
RPC `8753ed04204e55006a272249125ddd7e67ad863d`; reported and durable
`~/v6-reverify.3tvC2I/loop-full.log` confirms 312/312 across 53 files (69.59s).
Original old WIP and shadow clones untouched; nothing pushed.

### Registered repeated for-of suspension site

Recovered integration branch `codex/graphdl-registered-v5-recovered` is now
`e377f2e2c352b6b2f5c23a7f4ee64a7b0019e2d9` in `~/esm-v5-recovered.xEu01C/rpc`.
Pins from the local read-only shadow clones: primitives
`9d4a117ae02455cf0447f94d391b917f6481142e` and RPC
`8753ed04204e55006a272249125ddd7e67ad863d`. Focused 1/1; fresh full mixed
manifest **288/288**, zero failures (Bun 1.3.4, reported 90.14s;
`~/esm-v5-recovered.xEu01C/loop-mixed-full.log`).

Four strict TS 5.9.3 byte-exact fixtures match native and both Program
interpreters. One static site generates fresh dynamic occurrences. Mutation
changes the next read to 9; break prevents extra reads; skip breaks before
opening an await; rejection leaves no export; exhaustion reaches the third
value. The same actual registered socketless batch preserves the previous
cursor vector byte-for-byte, rejects valid cross-owner/profile substitutions
and receipt injection, and withholds private cursor/continuation state.

Separate independent suites, **not** registered mixed gates:
- Synchronous loop cleanup: primitives `388bb831a8b64bfc9d60a7344f8233141a0178ce`,
  RPC `3b09a4a3d326fce61f7dfc3467fda7531bb9b471`, **313/313**,
  `~/v6-reverify.3tvC2I/finally-full.log`.
- Awaited cleanup: primitives `e985b25b6d3d729a23a93995ed4ed8c850283a13`,
  RPC `beceb74f572e8b70d8f365b10dd79af58aef86f7`, **314/314**,
  `~/v6-reverify.3tvC2I/await-finally-full.log`.

Original WIP and shadow clones untouched; nothing pushed.

## Registered mixed synchronous and awaited finally

RPC integration local branch codex/graphdl-registered-v5-recovered at
`cd1b1b078ef00494d81c3c6c52964ce57b684508`. Exact sync primitive/RPC pins
`388bb831a8b64bfc9d60a7344f8233141a0178ce` / `3b09a4a3d326fce61f7dfc3467fda7531bb9b471`;
exact awaited pins `e985b25b6d3d729a23a93995ed4ed8c850283a13` /
`beceb74f572e8b70d8f365b10dd79af58aef86f7`. Focused 1/1; fresh mixed
**289/289**, zero failures, 95.56s (`~/esm-v5-recovered.xEu01C/finally-mixed-full.log`).

Eight strict TypeScript 5.9.3 output vectors match bounded native fixtures
and both exact implementations. Sync cleanup preserves or replaces the
pending completion; awaited cleanup alternates body and cleanup in order
and preserves the real rejection origin. The registry rejects valid alternate
bytes with the same outward rejection (99), cross-profile bytes, and external
receipt injection. The prior loop regenerates byte-identically with both
pinned compilers and passed through the same socketless Cap’n Web request.
Private phase, cursor, steps, pending state, and queue stay local.

Separate independent nested cleanup suite: **315/315**, primitives
`948e3588126e2c9a841fe326d062c29120e48a52` / RPC
`575abf00265df31bbbb96d05e4acbfc36500ba0c`,
`~/v6-reverify.3tvC2I/double-finally-full.log`. Nested cleanup is not part
of this registered mixed gate. Local controlled evidence, not general
language semantics or formal proof; original WIP untouched and no push.

## Registered mixed nested awaited cleanup and lexical catch

RPC integration locally at `1e6fc5453e876bebac651734636a1a05d19a0abc`.
Nested exact pins `948e3588126e2c9a841fe326d062c29120e48a52` /
`575abf00265df31bbbb96d05e4acbfc36500ba0c` and lexical catch pins
`3bd7c45da37d41b5d83ea0d3bf59115a2f1a53ad` /
`689eeb57632e199f6b75033ea5ff003ea2f80ede`. Focused 1/1; fresh mixed
**290/290** with zero failures, 97.28s
(`~/esm-v5-recovered.xEu01C/catch-mixed-full.log`).

Nine strict TS 5.9.3 emit/native/independent-reference/adapter fixtures pin
body → inner → outer chronology, replacement of pending completions, and
retained numeric catch binding which is released before finally. Receipts
with equal outward reasons (43 within catch, 99 across cleanup profiles)
but different bytes/chronology fail registration; private continuation
fields are withheld. Both older /3 and /4 regenerate byte-identically
on both newer compilers, with identical receiver traces, and coexist in
one actual socketless Cap’n Web batch. Separate lexical catch suite
**316/316** (`~/v6-reverify.3tvC2I/lexical-catch-full.log`).

Independent mixed error-domain suite, **not** a registered mixed gate:
`fbd88eec29b5e8e9a67cb4f148e02803a2a2271d` /
`60559bc43fc2bfee6d9e75ec99522892b9e33f7e`, **317/317**
(`~/v6-reverify.3tvC2I/mixed-completion-full.log`). Local evidence only;
original WIP untouched. Nothing pushed, merged, or deployed.

## Registered mixed typed errors and opaque owned identities

RPC integration locally at `403e97f615571139afbb1a1b5f06d92d8cf598ae`.
Mixed exact pins `fbd88eec29b5e8e9a67cb4f148e02803a2a2271d` /
`60559bc43fc2bfee6d9e75ec99522892b9e33f7e` and opaque identity pins
`a58b6b9c5272e2d133d441edd856f4d58ea261c5` /
`fb75827c1fba2dce173947588c59e45c916eba2c`. Focused 1/1; fresh mixed
**291/291**, zero failures, 98.34s
(`~/esm-v5-recovered.xEu01C/errors-mixed-full.log`).

Twelve strict TS 5.9.3 byte-exact emit, native, independent reference and
adapter cases preserve present false/null/undefined/zero, owned error
identity and distinct owned record/same-description symbol through lexical
catch. No transparent private payload; public error projection is only
the specified kind/name/cause. False and null paths have identical public
outcome but distinct bytes and cannot replace one another in the registry.
Prior nested and lexical-catch bytes and traces remain exact across both
new codecs, in the same real socketless Cap’n Web batch. Separate owned
identity suite **318/318** (`~/v6-reverify.3tvC2I/owned-identities-full.log`).

Independent custom iterator, **not** a registered mixed gate:
`41d10cd0852e588cad3aad6595fea391c86e0510` /
`db6e2ea0024d4e51e9dd92c5308804f2e02c064e`, **319/319**
(`~/v6-reverify.3tvC2I/custom-sync-iterator-full.log`). Local evidence only;
original WIP untouched. No push, merge, or deployment.

## Registered custom sync, async and async-from-sync iterators

RPC integration locally at `2f9d309f7940080e91109d9fabf57ca83833434c`.
Sync exact pins `41d10cd0852e588cad3aad6595fea391c86e0510` /
`db6e2ea0024d4e51e9dd92c5308804f2e02c064e`; async and async-from-sync
`b9df02827c27d4fbd744632df470b642c1abd64f` /
`dd1a75142fd70dd2f9eac2f1b6751b81d3803848`. Focused 1/1; fresh mixed
**292/292**, zero failures, 100.12s
(`~/esm-v5-recovered.xEu01C/iterators-mixed-full.log`).

Fifteen strict TypeScript 5.9.3 byte-exact fixture emissions match bounded
Node and Bun native outcomes and both exact interpreters. Checked sync
close only when required, async method vs consumer turns, async-from-sync
value unwrapping and value-triggered close, delayed return preserving pending
control, and winning rejection origin. One real socketless Cap’n Web batch
preserves a prior registered opaque-identity vector byte-for-byte and with
unchanged interpreter traces. Foreign owner, substituted valid profile bytes,
and caller-supplied pending receipt fail without entering the registered
runner; private iterator, continuation and identity state stays local.

Separate exact independent baselines: sync **319/319** and async **321/321**
(`~/v6-reverify.3tvC2I/custom-sync-iterator-full.log`,
`~/v6-reverify.3tvC2I/async-iterator-full.log`). These bounded fixtures do not
establish general iterator/JS parity or formal proof. Local only; original
WIP untouched, no push, merge or deployment.

## Registered computed Promise all, allSettled, race and any

RPC integration locally at `98a05d8306d024de57ef7350485cba46078bc64c`.
Initial aggregate exact pins `82b2dc94104b201c76cb5eb32244306e76a81693` /
`8f97a0596c42866baa12f5b8b4208fbf9cffbf73`; any pins
`24e237537d8d655421bd5a81aa227c80d18e8578` /
`3a780358ca2f83c68909637467b8853e7df27fbc`. Focused 1/1; fresh mixed
**293/293**, zero failures, 104.13s
(`~/esm-v5-recovered.xEu01C/computed-mixed-full.log`).

Ten controlled sources are checked by strict TS 5.9.3 checkJs and produce
matching Node-native and independent Program values and traces. Probes
separate index-slot arrival, early settlement, catch turns and publication.
Fully rejected any uses an admitted scalar reason-index or Boolean
AggregateError name projection; no AggregateError object, slots, or queue
escapes. A changed losing reason with identical public Boolean and effects
passes both interpreters but fails the exact byte registry. Older aggregate
bytes are unchanged in the new any codec; prior sync, native async and
async-from-sync iterator artifacts remain exact and execute in the same
socketless Cap’n Web batch. No alternate source authority or external slots.

Separate exact independent baselines: **322/322** per revision
(`~/v6-reverify.3tvC2I/computed-aggregate-full.log`,
`~/v6-reverify.3tvC2I/computed-any-full.log`). Bounded local conformance,
not general Promise parity or formal proof. Original WIP untouched; no
push, merge, or deployment.

## Registered computed Promise finally and constructor latch

RPC integration locally at `8ed8a03378ee254c00e86d4a74c8fffce0b7c5b4`.
Finally pins `b42e379c2409aa4479ec36bc8c497738a06e8902` /
`d868b1394b48114efdd0c2a126476d643e8688d8`; constructor latch pins
`2c99fc8f32bcc673eee8ddc9361595a946287cd1` /
`dc169a587a38dd0479787d5484cf540448bd5fd2`. Focused 1/1; fresh mixed
**294/294**, zero failures, 105.62s
(`~/esm-v5-recovered.xEu01C/latch-mixed-full.log`).

Nine source fixtures match Node and both interpreters. TS 5.9.3 strict
checkJs uses JSDoc-only overlays for specific result-arm and scalar types;
the test strips annotations plus their grouping parentheses and checks exact
equality to the source read by Node and compiled into the Program. Checks
include direct cleanup throw vs scheduled thunk/adopt/forward, retained and
replacing completion, synchronous first settlement, and late settlement
and post-settlement throws not replacing the winner. Same-author changed
bytes fail registration even with identical public output; the ignored
executor proposal also has identical private trace. Only the public result
and effects cross the port; no slots, queue or internal chronology.

Previous all/settled/race/any bytes and traces remain unchanged under both
newer reader/compiler pairs and pass in the same socketless Cap’n Web batch.
Separate exact independent baselines: finally **322/322** and executor
**323/323**, including 336 accepted short latch schedules and 4 rejected
unsettled schedules (`~/v6-reverify.3tvC2I/computed-finally-full.log`,
`~/v6-reverify.3tvC2I/computed-executor-full.log`). Bounded conformance,
not general parity or formal proof. Local only; original WIP untouched.

## Registered owned then method, accessor and nested adoption

RPC integration locally at `45480a10430dd15a6b4ea005ec8ea93e8df54f81`.
Method/accessor pins `aaa18f5c130a536acb66cb26b353809d0fd8e8cd` /
`a83daf88684ed335b6ad4929b63e398064a64640`; nested pins
`4840943fbdd25f71beb099881e649be1b164b004` /
`bec1c1e1a9c0a5cad522a8840bb0aaa0bd672fa3`. Focused 1/1; fresh mixed
**295/295**, zero failures, 99.44s
(`~/esm-v5-recovered.xEu01C/adoption-mixed-full.log`).

Nine controlled Node-native sources match exact independent Program
reference and adapter values and traces. Strict TS 5.9.3 checkJs-only
JSDoc annotation removal matches exact authored bytes. The cases distinguish
synchronous Get, queued method call with intended receiver, accessor
throw/noncallable no-call behavior, and nested Get plus later queued inner
call. Inner rejection and inner Get failure win; duplicate later resolver
attempts remain inert. Two ignored late-rejection variants with identical
public and private traces are refused by exact registry bytes. Foreign
profile and externally supplied resolver are rejected before registered
execution. Resolver, private descriptor, transitions and queues withheld.

Newer nested lane keeps all prior method/accessor bytes and traces exact.
Prior finally and executor vectors remain byte-identical through both
lowering paths and run in the same actual socketless Cap’n Web batch.
Separate independent baselines **324/324** each
(`~/v6-reverify.3tvC2I/owned-thenable-full.log`,
`~/v6-reverify.3tvC2I/owned-nested-thenable-full.log`).
Bounded conformance only. Local work; original WIP untouched, no push.

## Registered bare async return and return await

RPC integration locally at `32a584e4ce6d66652842d14b365711181e065bec`.
Exact primitives `7de96bb34f6b9a39e49eb184244c55e7eaa22917` /
RPC `092ad13d51bbc37e32e20c9c9966f6c681149829`.
Focused 1/1; fresh mixed **296/296**, zero failures, 101.89s
(`~/esm-v5-recovered.xEu01C/return-mixed-full.log`).

Nine Node-native fixtures match both exact Program interpreters. Strict
TS 5.9.3 checkJs JSDoc syntax and grouping strip to exact native/compiled
source. Direct return does not retain the async catch frame; return await
holds it across adoption, then releases it before fulfillment/recovery,
including a synchronously throwing then getter. Owner result/latest remain
unpublished within the frame. Valid wrong bytes change an unchosen catch
without changing public result and are refused; private catch frame,
async transitions, pending state and queue stay internal. Foreign profile
and caller-provided async frame are refused.

Preceding owned accessor and nested thenable vectors stay byte-identical
through the new compiler and execute in the same actual socketless Cap’n Web
batch as new return vectors. Independent **324/324**
(`~/v6-reverify.3tvC2I/computed-return-await-full.log`).
Bounded conformance only, no full semantics or proof claim. Local work;
original WIP untouched, nothing pushed, merged or deployed.

## Registered simultaneous async owners and single deferred import target

RPC integration locally at `40b74dc1fc07bb1919840b30327dde364b97f490`.
Simultaneous exact pins `437955cf671a69868e486e5bacd395d3ab8446c3` /
`3e3dbdddbc7f0ac86f858337a9984703e23c0dd5`; deferred target pins
`b0f2aefc8e421d21ddadd4b938ced0f549cc9eb3` /
`ae9fc9a39bc618d2e2d7b203bd963e13c48faef6`.
Focused 1/1; fresh mixed **297/297**, zero failures, 101.92s
(`~/esm-v5-recovered.xEu01C/simultaneous-mixed-full.log`).

One two-owner bounded Promise cut and two deferred success/failure cases
match both independent Program interpreters and Node-native traces. Strict
TS 5.9.3 checkJs source equality checked; JSDoc-only overlays in the
simultaneous case strip to exact original bytes. Queue order and per-input
catch frame are private; bare 42 and awaited catch recovery 54 retain
distinct slots. Two importers and one late cache reader share one target
evaluation, with unused module unstarted; pending waiters and cached
namespace/error identity stay private. Same-public valid byte alternatives
(changed dormant catch or unused module literal) and caller-supplied frame
are refused. Prior bare/await exact bytes and traces coexist in the same
actual socketless Cap’n Web batch.

Node v26.9.0 is the deferred native oracle only. Fresh Bun 1.3.4 differs:
in success Node begin marks [1,2,3] but Bun [1,3,8]; in failure Node
identity booleans [true,true,true], Bun [false,false,true]; latest 9 in
both. Do not infer Bun parity or general ESM ordering from this cut.
Separate independent baselines **324/324** simultaneous and **325/325**
deferred (`~/v6-reverify.3tvC2I/mixed-async-return-full.log`,
`~/v6-reverify.3tvC2I/deferred-import-full.log`). Local only, no push,
merge, or deployment.

## Registered neutral serial and shared deferred import DAGs

RPC integration locally at `39ca8337b739fe3d36c685fc3d0af413797aa7a3`.
Serial exact pins `c7750b9f2b6b13e5ca876bd1d7772b5b25b52af3` /
`76b8ad7602cfc9527a807c65e039f8bb777417ac`; shared pins
`b40134bd9890c460c1424a42e5c2b04450516974` /
`2089ab56d936b46c7cc9bd84e0ac414efa6bf6e5`.
Focused 1/1; fresh mixed **298/298**, zero failures, 101.23s
(`~/esm-v5-recovered.xEu01C/dags-mixed-full.log`).

Four strict TS 5.9.3 checkJs cases use the same native/compiled local modules.
Bounded Node v26.9.0 is the oracle only for visible observation order and
published results; internal intrinsic turns, terminal origins, cell
initialization, waiters and namespace identities compare only the two exact
Program interpreters. Serial load orders leaf then relay; shared roots join
one active dependency execution, keep successful root namespaces separate,
and retain common leaf rejection origin privately. Same-public wrong bytes
changing an unused module are rejected; substituted profiles and external
resolver/graph arguments confer no authority. No private scheduler/namespace
state leaves the projection.

Prior single-target success and failure remain byte- and trace-exact under
both codecs; serial also stays exact under shared. All coexist in the same
actual socketless Cap’n Web batch. Separate independent suites 326/326 serial and 327/327 shared
(`~/v6-reverify.3tvC2I/deferred-intrinsic-dag-full.log`,
`~/v6-reverify.3tvC2I/deferred-shared-roots-full.log`).
No Bun parity, general ESM topology, or host-loader claim. Local only;
nothing pushed, merged, or deployed.

## Registered neutral deferred SCC with root-sensitive initialization

RPC integration locally at `d786be5d4bec39b9d23922183ccf60cce084e362`.
Exact pins `73d0a386c52526ea8285c3003b310b726876e97e` /
`ab96b582111f8ea7b417c19c3af55851f2c04357`.
Focused 1/1; fresh mixed **299/299**, zero failures, 107.63s
(`~/esm-v5-recovered.xEu01C/component-mixed-full.log`).

Both strict TS 5.9.3 checkJs source sets have identical authored members
except the target entry's first import, selecting the opposite DFS root.
The right-root path publishes target scalar 100 and reads initialized 7;
the left-root path hits a TDZ ReferenceError privately originating on right,
publishes no target scalar, and has uninitialized target export. The
importer itself still reports 300 after catching. Two exact Program
interpreters agree on private chronology, cached identity and terminal
origin. Node v26.9.0 validates only native observable effects and results.
Fresh Bun 1.3.4 shows different success observation order, and in failing
case omits external observations 3,33 and reports cached identity
[false,false] rather than Node [true,true]. It agrees on target result/
error name and importer result. No general Bun or hidden native event claim.

Same-public dormant target edit produces valid different Program bytes
but is refused, as are swapped profiles and supplied SCC root. Prior
serial and shared (success and failure) stay byte- and trace-exact and
run in the same actual socketless Cap’n Web batch. No private origin,
cells or scheduler fields cross the port. Independent SCC **328/328**
(`~/v6-reverify.3tvC2I/deferred-component-full.log`). Local work only;
nothing pushed, merged or deployed.

## Registered active eager and deferred roots

RPC integration locally at `3c72187fa5d9e3323ef691a593d4e7868825859b`.
Exact pins `5a9c3430d3bb2db4445b9f9d16414c78f3a14c5b` /
`51e0a60988b5fbd9fe69d21cc227e8f4b2e1bb37`.
Focused 1/1; fresh mixed **300/300**, zero failures, 104.43s
(`~/esm-v5-recovered.xEu01C/eager-mixed-full.log`).

Strict TS 5.9.3 checkJs verifies exact success and failure source sets.
Node v26.9.0 is the native oracle for visible effects and values only.
Both independent Program interpreters agree precisely: eager starts leaf;
deferred joins the active evaluation with one leaf start. Both roots keep
the specified rejection (leaf origin is part of this profile's public
rejection projection), while cells, parked work, cache and scheduling stay
private. Failure publishes no success scalar for entry/target. Different dormant
eager body bytes with equal public/private behavior, switched profile bytes
and externally supplied root are refused. Prior SCC root/TDZ vectors stay
byte- and trace-exact, in the same socketless Cap’n Web batch.

Fresh Bun 1.3.4 comparison is not parity: success values match (50/8) but
observation order differs; failure Node reports entry/target 42/42 and
trace [20,3,21], Bun serializes entry as an empty object with target 42
and trace [20,3,21,30]. Independent eager gate **329/329**
(`~/v6-reverify.3tvC2I/eager-deferred-full.log`).

Separate **331/331** bounded topology contract sweep, **not registered**:
`e44a34d22e863c05f09707956e8198e5c54477ae` /
`b274f014e8e210c27d5c78c878bb580e80b151e6`,
`~/v6-reverify.3tvC2I/deferred-dag-contract-full.log`.
No host resolver authority or full semantics claim. Local work only.

## Optional structural and finite process diagnostics; no new admission

RPC integration locally at `3aed6c7d272f0c08e082264fdf9bbd4fff939066`.
Exact structural pins `e44a34d22e863c05f09707956e8198e5c54477ae` /
`b274f014e8e210c27d5c78c878bb580e80b151e6`; process pins
`5214b964b864c8db192afc58c863aa756cf8a066` /
`9631e1da86968216bc8037c018bf26e194ab33d9`.
Focused 1/1; fresh mixed **301/301**, zero failures, 103.99s
(`~/esm-v5-recovered.xEu01C/process-audit-mixed-full.log`).

Six already-registered exact simple/serial/shared success/failure artifacts
remain byte- and trace-identical under both audit revisions. A test-only
preflight checks ordered graph, typed structural and finite process evidence.
Wrong order, alias, pre-init read, premature success and post-failure cell
publication stop before any submission or fetch. A coherent dormant-module
alternate passes both diagnostics and has the same reference/adapter trace
but fails actual receiver registry byte identity. Some authorized originals
run unaudited in the same socketless batch. No diagnostic wire command,
new authority, required dependency, or private diagnostic output.

Separate exact structural **331/331** (including 4,096 four-record graphs
in two edge orders) and finite-process **332/332** baselines:
`~/v6-reverify.3tvC2I/deferred-dag-contract-full.log`,
`~/v6-reverify.3tvC2I/deferred-process-refinement-full.log`. The process
model caps the closure at four modules, four edges/four numeric cells and
4,096 states, with both outcomes at modeled intrinsic awaits. Lifting
preserves ordered module phases and cell-init presence only, permitting
unobserved transitions. It does not establish values, private identity,
native microtask order, timing, SCC scope or arbitrary source behavior.
Prior exact native observable conformance remains separately tested.
Local work only; original WIP untouched, no push, merge or deployment.

## Optional SCC and active join certificates; no new admission

RPC integration locally at `673eb8e35f99f396f5a4ba978e88a0aa11bcf4b7`.
SCC exact pins `f237dea369b381b7b9ab8f99bf2782ec7832fce6` /
`b7d5417ba25006d0951402d4baa189ec37af443c`; active exact pins
`2962c992cda9179d4b079d14c80f299652e35476` /
`6c3ec523cd631f55c4a701268f902d85c928fd18`.
Focused 1/1; fresh mixed **302/302**, zero failures, 99.37s
(`~/esm-v5-recovered.xEu01C/certificates-mixed-full.log`).

Exact prior initialized/TDZ SCC and active eager/deferred success/failure
vectors retain bytes and full neutral/adapter traces under both pinned
pairs. Optional test-harness guard rejects counterfeit authored root,
component representative, TDZ lexical origin, active attachment, and
consumer terminal lineage before any wire submission, while unaudited
registered originals execute as before. Both valid coherent dormant edits
certify but fail registered byte identity. Caller-supplied certificate or
root grants no new wire command, access, or payload. Same actual socketless
Cap’n Web batch; no certificate state travels.

Separate exact baselines **333/333** each
(`~/v6-reverify.3tvC2I/deferred-scc-certificate-full.log`,
`~/v6-reverify.3tvC2I/deferred-active-certificate-full.log`). Bounded SCC
topology sweep checks 3,072 graph/order/root combinations; active model
covers two consumers of one active or terminal cached owner (15 states,
20 transitions) and checks causal delivery, not arbitrary JS execution.
Certificates compare exact modeled and interpreter checkpoints; native
evidence remains the previously scoped observable Node checks, not proof
of native hidden jobs, all ESM, or arbitrary input. Local only.

## Independent neutral / registered critical-path audit

Exact neutral inventory: RPC `cfe72dd5069dfd717dd7422d0d9269e56c11ac7b` with
primitives `2962c992cda9179d4b079d14c80f299652e35476`. Fresh local archive-only
metadata check **2/2**, zero skips; exact full neutral run observed at
**335/335** (`~/v6-reverify.3tvC2I/neutral-conformance-full.log`). The working
neutral checkout already had successor adapter edits, so the fresh metadata
check used archives of both pins and disables Git lazy fetch/replace objects.
Separately registered RPC `673eb8e35f99f396f5a4ba978e88a0aa11bcf4b7` is tracked
clean; fresh existing registered evidence **302/302**, zero failures
(`~/esm-v5-recovered.xEu01C/certificates-mixed-full.log`). These are different
test populations; counts are not a combined score or fractions of ECMAScript.

Manifest readback: **10 rows, 25 unique wire format labels, 8 adapter suites,
9 reference files** (including the legacy branch contract). Coverage tests
enumerate actual adapter filenames/reference cut files, require reader
functions, reject a metadata-only/null-Program object per format, and check
the named historical registered TLA lane and required Git blobs at
`2b38602631d51435559aaadc58cc2d2fcfa1185e`. The suite-source assertions
confirm markers, not native execution; the paired suites and their direct
logs supply execution evidence. The test asserts no Test262 run and scoped
proof-obligation statuses; it does not calculate completeness, pin an exact
format count as a permanent expectation, prove that every positive format is
covered by a particular native engine, or exercise the latest registry via
historical Git readback. Later registration must be cited from the separate
mixed-wire suite. Certificates in that suite are optional diagnostics,
not admission rights. Distinguish fixture-loopback from production execution,
and TypeScript checkJs overlays from emitted-source equivalence.

No trusted local proof kernel or executable Test262 harness/corpus was found
in PATH, normal per-user toolchain/cache locations, local package prefixes or
the relevant checkout/project filenames; this is scoped absence, not a claim
about every disk path. Test262 `bc82ccc` remains a reference only. No downloads
or arbitrary native source execution used. An adjacent bounded witness
checkpoint primitives `0926745f` / RPC `7855c75c` exists (observed **335/335**
separate log): its checker and generator share a transition implementation,
and its handwritten tail-parametric lemma applies after bounded admission,
not to JavaScript frontend lowering. Independent runner comparisons help,
but are not kernel checking.

Priority order:
1. **Semantic critical path:** specify one compositional versioned portable
   machine and source model, with reference/binding, ordered effects, then
   abrupt/call frames and queued suspension rules; prove a narrow
   source-to-machine simulation before growing the composition. Current
   positive fixture slices are evidence, not a composition rule.
2. **Proof execution blocker:** prepare a small kernel lemma on the existing
   exact-Number ordinary fragment. A vetted pinned kernel is needed to run it.
   Distinguish reducer-vs-reference, checker soundness, decoder preservation
   and AST/lowering preservation; a kernel alone does not solve those.
3. **Independent corpus blocker:** the pinned corpus/harness and a reviewed
   case-selection/isolation policy are not available in the scoped workspace.
   Start with approved local reviewed cases bound to grammar features and
   explicit accept/reject/unsupported classifications; avoid importing
   ambient loaders or test harness authority. Test262 falsifies claims; it
   cannot prove translation or all semantics.
4. **Breadth work after foothold:** add distinct ECMAScript values/coercions,
   object and realm identity, ESM linking/cycles/dynamic resolution, async
   jobs and TS erase vs typecheck semantics. Keep host capabilities and
   resource exhaustion explicit and separate. More fixture transports and
   counters are useful regression support, not this critical path.

Read-only audit of source, exact neutral metadata replay, and scope ledger
only; no code edits, publication, deployment or expanded authority.

## Optional independent post-admission small-step relation check

RPC integration locally at `d5ac1b39c1f3f126964b88c573dae167dcb50f3d`.
Pinned primitives `c8afdade9b1eea445a7125d5fa4f7551d5898caa` /
RPC `0db08876e386defc82aa6f5543879dcfcb7023d6`.
Focused 1/1; fresh mixed **303/303**, zero failures, 101.42s
(`~/esm-v5-recovered.xEu01C/independent-step-mixed-full.log`).

Four prior registered pure/abrupt ordinary and intrinsic TLA success and
rejection vectors retain exact bytes, independent outcomes and linked
adapter observations. Node verifies observable intrinsic fixture behavior
only. A local test-harness check rejects early lexical bind, changed pending
throw with same terminal scalar, reordered resume/settle and truncated
witness before network submission. A valid manually written let derivation
and a separate equal-public abrupt artifact with different private throw
both pass relation verification but fail receiver byte registration.
Previously authorized originals run without witness; audited originals
send only the same prior bytes. No diagnostic witness, command, state or
capability is exposed over Cap’n Web.

Separate exact independent suite **336/336**
(`~/v6-reverify.3tvC2I/independent-small-step-checker-full.log`). The relation
checker is now separate from the successor proposer and checks supplied
successors and final completion; it still trusts the bounded decoder,
JavaScript implementation, scalar arithmetic and exact comparator. This is
post-admission executable evidence, not kernel proof, general source
lowering preservation or full language/host parity. Local only.

## Optional front end → exact byte → independent machine evidence chains

RPC integration locally at `decc4ce286e361d581c47e5a2a633dc029bcc116`.
Inline GraphDL exact RPC `0feb0f25bb92c5ac41a527f0e0c3b3acb9ff0928`;
direct authored intrinsic ESM exact RPC
`9774a3bc006ca36b61233795d20313912ea02244`, both paired with the exact
primitives `c8afdade9b1eea445a7125d5fa4f7551d5898caa`.
Focused 1/1; fresh mixed **304/304**, zero failures, 101.62s
(`~/esm-v5-recovered.xEu01C/source-machine-mixed-full.log`).

Existing ordinary/abrupt GraphDL plus intrinsic TLA success/rejection bytes
remain exact; Node independently checks native direct ESM observable effects
and outcome. Optional evidence distinguishes three gates: source or normalized
translation certificate and independently matched typed plan (bounded syntax
and trusted parser); decoder-admitted, source-matched exact byte vector;
and separate relation checker for decoded Program machine steps. Replaced
GraphDL source/envelope, exact direct source mismatch even with unchanged
typed plan, stale declarations/wrong request order, alternate admitted
serialization, and edited same-result PC/completion history all fail at
their intended phase before any wire call. Valid regenerated evidence for
a harmless direct source comment preserves the same bytes; valid alternate
GraphDL pure/abrupt (same public result) and changed direct typed source
different bytes all fail exact registry authorization.

Both audited and unaudited originals execute unchanged in the same actual
socketless batch. Claim, witness and diagnostic data are local; no new
wire command, authority, validator dependency or public proof payload.
Exact independent baselines are 337/337 inline and 338/338 direct, in
`~/v6-reverify.3tvC2I/inline-machine-evidence-full.log` and
`~/v6-reverify.3tvC2I/intrinsic-source-evidence-full.log`.
This is executable bounded evidence, not kernel-checked semantics,
language-wide source preservation, general TypeScript or native hidden
scheduler proof. Local work only.

## Independent audit: unchecked Lean candidates and exact JS scope alignment

Read-only local archives, paired exactly: pure primitives
`093011e66a02473fd79900cc16b846f836e6acb7` / RPC
`4983b05a0825d1a6ffad61795f1d6f2a1f1e5999`; replacing abrupt primitives
`360760bf26713ec8dd2be4f8d9f8d119ca47f5fa` / RPC
`98af878cc76c6e2850032f896c88bffd10c44540`. With installed local Bun and
pinned YAML dependency, fresh focused scope replay **1/1** pure (five
filtered) and **2/2** successor pure/abrupt (five filtered). Full exact
logs separately show **339/339** and **340/340** with zero failures
(`~/v6-reverify.3tvC2I/ordinary-lean-candidate-full.log` and
`~/v6-reverify.3tvC2I/abrupt-lean-candidate-full.log`). Latest registered
wire remains the separate **304/304**; no change in admission.

Pure scope projects bounded exact nonnegative integer Number to Nat and
Boolean, using harness arguments 0 and 3; one root lexical binder, at most
20 nodes, depth six, literal maximum 9,999, conservative upper bound
3,999,600 and tighter artifact checks of intermediate addition and both
conditional arms. Fresh synthetic byte mutations verify the ordinary
decoder and scope call refuse literal **-0**, -1, 7.5 and 10,000; decoder
also refuses harness -0. Signed zero is genuinely excluded, not erased
as Nat zero. No inference about general JS Number, rounding, overflow,
negative values, NaN, coercion or arbitrary numeric literals.

The JS tool classifies certified syntax/rule names and, for the abrupt
case, compares a concrete ordered projection of initializer, numeric
reason, saved pending completion, cleanup return, and caller result. Two
fixtures have the same public scalar, but crossed evidence and changed
pending reasons fail. Scope classification is distinct from the separately
invoked independent relation checker; a structurally in-scope rule name
is not proof of a valid derivation. Lean `simulate` is conditional on
supplied `Big` evaluation and uses an arbitrary continuation tail;
`simulateReplacing` is conditional on supplied pure derivations and is
a macro-step model. It is not a termination theorem or alignment proof
for JS microsteps. The retaining-cleanup helper is not an admitted
trajectory/runtime feature. Neither pair links the candidate or classifier
into the production `src`/registry or adds authority.

No Lean/lake/elan or alternate kernel was found in the scoped local PATH or
preceding standard-location inventory. No kernel attempted, installed, or
approved; the candidate and every JS report say unchecked. Even future
kernel acceptance would establish only the stated inductive model, not
decoder/AST or runtime/transport refinement. No new tool capability,
conformance corpus, runtime integration, or approval claimed. Ledger-only
changes; no publication or downloads.

## Independent audit: unchecked single intrinsic reply candidate

Exact primitives `7348909779bfd5d8579805a4729235a7617774f5` / RPC
`e185c4b3c9dc1e48779e444d40d4c5bef3c76604`. Fresh exact-archive focused
JavaScript scope test **1/1** (2 filtered, both fulfillment/rejection
fixtures executed), with installed local Bun. Surrounding paired full-suite
log shows **340/340** (`~/v6-reverify.3tvC2I/intrinsic-lean-candidate-full.log`);
this is distinct from the preceding pure/abrupt checkpoint also at 340.
Registry branch exact `decc4ce286e361d581c47e5a2a633dc029bcc116` is a real
worktree and tracked-clean with same manifest/runtime config; known local
dependency symlink, no config changes or scope-checker imports in runtime.
Independent fresh registered re-run **304/304** (99.98s)
(`~/esm-v5-recovered.xEu01C/intrinsic-lean-audit-registered-full.log`).
No registry/runtime edit or new admission.

Scope is one authored owner, occurrence 1, and one already determined
typed reply from the bounded Promise.resolve/reject literal; no external
reply or scheduler authority. Fulfill opens/resumes, initializes owner,
settles, initializes dependent, publishes. Reject opens/resumes/settles
and retains rejection without initializing either cell or publishing a
success Number. The pinned test rejects resume/settle swaps and early owner
initialization even at same terminal. Nine additional archive-only
same-terminal negatives reject wrong occurrence and reply value, premature
dependent and terminal writes in both arms, and fulfillment resume/settle
reordering. The classifier checks phase/event projection and snapshots,
not arbitrary scheduler actions or per-rule replay. Bookkeeping and
other fixture observations project out; independent reconstruction,
native-visible tests and wire evidence are separate.

Candidate `simulateSuppliedIntrinsic` states a finite conditional path
under supplied reply/model premises, not fairness, progress/termination
of unresolved promises, arbitrary promises/awaits, host scheduling, parser
accuracy, JS runtime refinement or wire authority. No genuine Lean kernel
found on scoped local PATH, none run or installed; every JS report still
says `kernelChecked:false`. No downloads, publication, or approval claim.

## Optional cross-profile evidence composition before existing registry

RPC integration locally at `281ce6a5b40d3b9e4ed5a94a3f2af0dcc205e5c9`. Exact composition RPC
`66419606bc8e2cf968907c715c61b99678074ae0`, paired primitives
`7348909779bfd5d8579805a4729235a7617774f5`.
All five decoder/witness dependency blobs are byte-identical to the
already staged `c8afdade` copies. Focused 1/1; fresh mixed **305/305**, zero
failures, 103.16s (`~/esm-v5-recovered.xEu01C/composition-mixed-full.log`).

New guard adds independently supplied source/linked artifact/execution
pieces above prior per-profile verification. Genuine incompatible pieces
fail before any network submission, including equal-public pure vs abrupt,
intrinsic vs GraphDL, same-format different authored source, relabeled
bytes, substituted linked plan, and a stale same-byte exact source
description (inline and direct comments). Matching newly verified comment
evidence still produces identical bytes; a malicious label is not an
attestation. Same-output alternate ordinary/abrupt and valid changed
direct intrinsic verify locally but cannot bypass exact registry identity.
Audited and unaudited four existing original vectors share one actual
socketless batch; no new language profile, runtime dependency, dispatch
command, authority, or private payload.

Separate exact independent **341/341**
(`~/v6-reverify.3tvC2I/composition-evidence-full.log`). Source/linked/byte/
execution boundaries are a conditional executable relation only, not
composition of runtime language profiles or production semantic proof.
No real Lean kernel was run or claimed. Local only.

## Optional exact /4 mixed-loop and finite checkpoint diagnostics

RPC integration locally at `bbe5b2691ebedfe064b2e189bba758424b777e43`. Exact core pins
`a56472a458395aac22b201a4e8f5894494fff1ee` /
`dd48260041f5d456452c2c0d892c777a1dc7848e`; finite pins
`32aa980652fbe0b35df3b9a1735dcc217bcffb97` /
`3d045e0eb75fc55c70e9b3919fd65e4f2fe94888`.
Focused 1/1; fresh mixed **306/306**, zero failures, 103.25s
(`~/esm-v5-recovered.xEu01C/mixed-loop-diagnostic-full.log`).

The four already registered /4 body/cleanup success/reject vectors keep
exact bytes, strict TS 5.9.3 emission matching authored JS, native observable
Node behavior, and identical separately implemented Program traces. Core
evidence tracks exact pending reason/phase, writes, same live cursor, and
ordered events. Optional preflight stops false unchanged-public origin,
pending occurrence, cursor, phase and early publication before any network
submission. A separately valid body-99 artifact and cleanup-99 registered
artifact have the same typed terminal but distinct private origin; the
coherent alternate passes diagnostics and fails receiver byte registration.
Unaudited old artifacts still execute in the same actual socketless batch;
no external evidence command, permission or private witness output.

Independent finite check: **27 states, 27 transitions, six terminals**;
keeps concrete slot values and branch tests, abstracts numeric replies
to two outcomes while retaining origin phase/occurrence, and stutters
around modeled non-resume internal work. Its lift is not exact numeric
effects, native scheduler timing, source proof, or general termination.
Separate exact baselines **341/341** core and finite
(`~/v6-reverify.3tvC2I/mixed-loop-core-full.log`,
`~/v6-reverify.3tvC2I/mixed-loop-refinement-full.log`). No kernel, runtime
API, publication or authority change.

## Optional indexed aggregate scheduler refinement before existing registry

RPC integration locally at `4d5ae545a20d1bd0dc43718b23f105a8da321937`. Exact primitives
`2e14ed0d7689a239700678227094d7fdc95a0dfc` / RPC
`14ca7bbfa7b58bd0c119493a6fd8621f620bb558`.
Focused 1/1; fresh mixed **307/307**, zero failures, 108.63s
(`~/esm-v5-recovered.xEu01C/scheduler-mixed-full.log`).

Ten registered all/race/allSettled/any scalar fixture bytes stay exact in
the latest checker paired artifacts; strict TS 5.9.3 checkJs, Node-visible
output/effects and two Program interpreters agree. Independent exact FIFO
refinement checks per-index slot write, immutable settlement route, losing
lane work/effects after settlement, sibling settlement, and publication
after successful dependencies. Reversing slots or FIFO, deleting late
effect and publishing early while keeping overall outcome unchanged all
refuse before any submission. A valid audited changed losing reason with
identical public Boolean still fails registered byte authorization.
The diagnostic refuses a previously registered executor profile outside
its scope; that exact artifact executes unchecked along with audited and
unaudited scalar originals in the same actual socketless batch. No
diagnostic API, new admission, authority, or private output.

Separate coarser two-index policy graph: 12 edges per mode; states/
terminals 10/5 all, 13/8 race, 9/4 allSettled, 10/5 any. This graph
overapproximates tag/arrival order without native scheduling, payload/effect
claims or fairness. Separate paired **341/341**
(`~/v6-reverify.3tvC2I/aggregate-scheduler-refinement-full.log`).
No general Promise proof, runtime or kernel claim. Local work only.

## Optional owned thenable scheduler diagnostic before existing registry

RPC integration locally at `5acd46e4b87443610fb50c617c27ca8de46f65af`. Exact primitives
`00b7df63574124401ea947b8d4a78cd8f598636d` / RPC
`f98e9fc84c2e436383e3c085d135ac33e59c9699`.
Focused 1/1; fresh mixed **308/308**, zero failures, 112.14s
(`~/esm-v5-recovered.xEu01C/thenable-scheduler-mixed-full.log`).

Nine prior exact authored thenable/accessor/nested fixture vectors retain
strict TS 5.9.3 JSDoc-stripped source, native visible observations and
neutral/linked traces. Diagnostic checks synchronous Get, capture and
queued call, nested private effects and one-shot resolve/reject lineage.
Missing Get/capture queue, reordered nested job, missing private effect,
or early owner/public cell changes refuse before any wire call with the
same final result. A valid alternate ignored-reject operand leaves both
runtime traces unchanged but changes bytes and diagnostic observations;
exact receiver still refuses. Original audited and unaudited bytes run in
same actual socketless batch. No diagnostic command, admission, caller
authority or private witness travels.

Separate finite latch graph **27 states/65 edges** on the closed one-shot
model; no arbitrary host thenables, native jobs, fairness/termination or
kernel claim. Separate exact **341/341**
(`~/v6-reverify.3tvC2I/thenable-scheduler-refinement-full.log`).

Test262 readiness only: exact RPC
`189105f2587fe577a1878aa191acb1f50d36e7d4` archive metadata test **1/1**,
separate full checkpoint **342/342**. Twelve hand-authored inert test
metadata specimens yield two manual exact-shape reviews, six blocked,
one unmapped, three metadata reviews, **zero execution admission, zero
executed**. Body sentinel remains outside the YAML parser and unexecuted;
no corpus, harness, full upstream revision, or Test262 conformance
evidence. No downloads/publication; local work only.

## Independent Test262 metadata/provenance and authored-mock AST audit

Exact RPC metadata/provenance `40842227dfc211b0b6afae25de8d5ea84e9a7e3c`
archive replay **2/2**; exact authored-mock AST
`f8ad6a51e0f8712c33d8a53cb378b7cb63bb1888` archive replay **3/3**, with
installed YAML/TypeScript, zero skips. Separate complete paired logs show
**343/343** and **344/344** (`~/v6-reverify.3tvC2I/test262-provenance-full.log`,
`~/v6-reverify.3tvC2I/test262-mock-syntax-full.log`). Registered branch
`5acd46e4b87443610fb50c617c27ca8de46f65af` remains tracked-clean and separate
**308/308**, not Test262 evidence; no registered/runtime edit.

Official tc39/test262 same-abbreviation GitHub compare (`bc82ccc...bc82ccc`)
returned identical, zero files/commits, with base and merge-base both
`bc82ccc08eb9fd9445c755205e1b012bb6115b56`; the exact provenance origin
is the corresponding [official commit](https://github.com/tc39/test262/commit/bc82ccc08eb9fd9445c755205e1b012bb6115b56).
Metadata lookup only: no upstream files requested. The official object was
absent in all three scoped local Git repositories with lazy fetch,
replacement objects and protocols disabled; no Test262/eshost harness
was found in scoped PATH/local dependency checks. No actual corpus admitted
or run; lack of corpus is a blocker to actual corpus coverage, not mock work.

Reviewed literal argument boundaries: input requires an absolute vetted
local directory, full lowercase commit and repository pin, sorted unique
canonical test/*.js paths with no traversal, and reviewed size and SHA-256.
Shell-free Git plumbing uses literal pathspecs and full fixed IDs in argv,
requires one committed 100644 blob and strict UTF-8, with bounded reads/time,
no replace/lazy fetch/allowed protocol and no checkout or worktree-body
source. Limits: 512 reviewed paths, 256 KiB per blob, 2 MiB total.
Validated test replays reject abbreviated/missing commits, wrong sorting,
duplicate, traversal, bad size/digest and links without any YAML parser
call; dirty worktree text does not supersede committed blob. Git/PATH and
the vetted local snapshot are trusted; no authorship or execution approval
inferred. Official path remains metadata-only and never invokes AST pass.

Only the separate author-owned mock policy, behind the same verified
blob gate, can do a bounded TypeScript JavaScript AST read (8,192 source
units before parse; at most 512 visited nodes and depth 32 during walk),
then existing bounded pure/closed direct-ESM shape projectors. No emit,
typecheck, resolver, general loader, native execution, or Test262 harness
calls. Verified four explicit sibling module slots, not import-directed
reads; unmatched ops, missing companion, host/harness names, disallowed
static/dynamic imports and parse/size/depth failures do not gain admission.
Fourteen synthetic sources: 2 syntax matches, 8 unsupported, 1 metadata
denial and 3 companion rows, **0 admitted and 0 executed**. Evidence is
readiness only, not parser fidelity or conformance. Local ledger only.

## Independent audit: two authored mock portable routes, no Test262 execution

Exact RPC `d9e2a6d5a6221b8df416d06093e2a384f2f29347` and primitives
`00b7df63574124401ea947b8d4a78cd8f598636d`, archived locally with installed
vetted dependencies. Fresh targeted intake and provenance replay **3/3**,
zero skips (primitive cut root explicitly supplied so the optional route
helper ran; `~/esm-v5-recovered.xEu01C/test262-portable-audit.VhsmZe/portable-routes.log`).
Paired complete run observed **344/344**
(`~/v6-reverify.3tvC2I/test262-mock-portable-full.log`).
Separate tracked-clean registered branch `5acd46e4b87443610fb50c617c27ca8de46f65af`
**308/308** remains unchanged. No `src` runtime diff in d9e2a6d.

Keep three counts separate:

- Authored-mock inventory: **14 classified, 2 syntax matches, 0 metadata
  execution admissions, 0 native source bodies executed**. The two hints
  do not grant authority to run anything.
- Private test helper with an exact path allowlist rechecks byte size and
  digest for precisely two authored routes (the intrinsic route includes
  its three explicitly named verified companions). It compiles the inert
  GraphDL ordinary fixture and closed intrinsic TLA fixture through
  the existing scoped compilers and typed decoders, checks each source/IR/
  independent machine witness and reference, then sends the two exact
  byte vectors to the existing linked adapter functions over one
  in-process Cap’n Web MessageChannel. Ordinary observes 7 and returns 12;
  intrinsic resumes/binds/settles/publishes 7. These are **two portable
  fixture evaluations**, not two native executions or conformance tests.
  No network request, listener, registration, new runtime API or admission.
- Actual upstream Test262 corpus/harness executed: **0 / 0**; neither
  was fetched. Metadata-blocked runtime negative remains
  **not run / not matched** with no runtime oracle, and the distinct
  syntax diagnostic does not count as a passed negative. The prior
  verified official pin is metadata only, not an available corpus.

No code change, publication, upstream retrieval, or additional authority.

## Independent proof plan: original effectful GraphDL branch

Read-only review of original primitives
`c95dff31436015190d225e576a31b9d7db02b6e1` and RPC
`ca9031cafcf4cd55ed49c0c1dfae30ace82e3bdb`. This is the original
`inline-branch-fixture/1` effectful artifact, not the later pure ordinary
numeric GraphDL profile. Existing worker owns implementation; this is
proof scoping only, not a new test, feature, registry admission or kernel run.

**Smallest sound relation.** Freeze the normalized selected authored source,
the exact three-op pins and the single admitted Program tuple. The source
declaration must denote only: await request; store the reply; strictly
compare own `item.id` to literal O7; return exactly one chosen operation
with its own field argument. Check AST shape independently from production
lowering and deterministically bind it to the admitted tuple; source
extraction checks name/language/type/length, not all of GraphDL or TS.
Separately check the Program decoder; original comparison admitted a
structured object, not canonical serialized byte authentication.

Use a deterministic fixture environment parameter `id ∈ {O7,O8}` and
a total-singleton mock send law:

- `request@1` is arity 0; returns one fulfilled record with own inert
  String fields `id` and `note:'review'`; no getters, Proxy, behavior on
  lookup, or thenable result.
- `opportunities.current@1` and `ai.reconnectRequest@1` are arity 1;
  return one fulfilled String equal to that supplied argument.
- Only the chosen pair materializes. O7 trace is
  `request [] → opportunities.current ['O7']`, result O7.
  O8 trace is `request [] → ai.reconnectRequest ['review']`, result review.
  No other branch, capability, operation, field selector or local.
  Compiler performs neither send. The mock binding is held by the receiver;
  actual request data from a real business, network I/O, errors, reentrancy
  and mismatched reply shapes are outside this law.

**Operational premise/check.** Use a bounded progress derivation with
request enqueue/fulfillment before bind, branch compare, argument
projection, chosen enqueue/fulfillment and return. Require one ordered
send per call with the site labels `request#1` and chosen `op#1`,
occurrence 1; the reference sees only op/args, so prove a trace projection
that drops scheduling/site metadata, not equality to an internal queue it
doesn't have. The interpreter's command argument includes op/args/label/
occurrence, not the dependency version string; pin equality and the
receiver's exact mock dispatch binding are separate premises.

Reading the pinned `runPlan` tick sites gives 8 ticks for O7 and 9 for O8:
bind and request 2; when plus equality and its two operands 4; then
selected call and argument 2, plus the final return instruction only for
the false arm. Budget 20 in the original fixture is sufficient; smaller
budgets can record request before failing, so don't describe budget failure
as pre-effect denial. The theorem is conditional on fulfilled total mock
sends (and inert instrumentation), not a general asynchronous termination,
fairness, exactly-once, or all-error model. Original successful tests cover
both explicit IDs only; malformed Program and unsupported ID at receiver
are shown to send no fixture effects, not that the wire request never
reached receiver.

**Authority boundary.** A source/lowering/execution checker may establish
this conditional trace claim locally and should refuse wrong arity, op,
field, path/label/occurrence, reply type, reorder, or same-final-value
counterfeit evidence before voluntary checked submission. It cannot grant
or replace authorized Program, owner/profile, or mock binding. Original
experimental endpoint called its own `admit` and independently checked
ID. The newer test registry stores a receiver-owned structured clone and
checks owner/profile/exact artifact (including byte arrays where registered)
before providing its registered clone to the runner. Evidence is neither
proof of authority nor an RPC capability/credential; valid evidence for
a different artifact never qualifies registration. Keep unaudited
authorized controls separate. Not production registration or general
sandbox safety. No external tests, runtime edits, or materialization.

## Independent audit: original effectful branch certificate and mock boundary

Exact certificate RPC `e8079dc17173f22208c5caf765a877abfc0b0e1f` /
primitives `00b7df63574124401ea947b8d4a78cd8f598636d`: fresh exact local
archive focused **1/1** (8 other tests filtered); original RPC
`ca9031cafcf4cd55ed49c0c1dfae30ace82e3bdb` / primitives
`c95dff31436015190d225e576a31b9d7db02b6e1` endpoint replay **1/1**.
The fixture YAML and independent reference contract blobs match exactly
between primitive pins. Fresh local comparisons confirm the original
and audited compilers produce the same compact **389-byte** vector.
Separate full paired checkpoint **345/345**
(`~/v6-reverify.3tvC2I/original-branch-certificate-full.log`), not a
new registry count; existing registered **308/308** unchanged.

Independent instrumentation of exact archived `runPlan` confirms minimum
fuel **8 for O7 / 9 for O8** in both revisions for original note review and
same-public-result synthetic note O7. Each admitted request and chosen
operation has its own static label ending `#1` and occurrence 1. The
reference's op/argument pairs are the projection that omits this metadata.
At one less fuel the single mock request has already occurred, but the
terminal call has not. Fuel and site metadata are observed independently;
the certificate's projection checks op, arity/argument type and branch,
not label/fuel, completion or general TypeScript typechecking.

The certificate uses an independent bounded parser/projector to check
the exact selected declaration/syntax and spans, then checks exact compact
JSON, fixed three declared operation pins and both terminal typed argument
projections before original admission. Same-length swapped-op bytes,
different field, mislabeled certificate and numeric counterfeits fail.
The actual private MessageChannel mock tests both same-return branches
by giving O7/O8 the shared note O7, which is deliberately distinct from
the legacy endpoint's fixed review note; next operation identities remain
distinct. A mocked receiver can refuse the selected operation independently
of a valid certificate; request already occurred and the forbidden call
does not enter the mock trace. The test-local endpoint exposes trace only
to its test and has its own allowlist. It is not an exported or already
registered endpoint; no new wrapper/endpoint was added to the registry.
The older registered pure/abrupt/TLA artifacts are different profiles.

These are trusted, deterministic inert mocks, conditional scoped
source/IR/trace evidence, and proof of neither production authority,
general async/error behavior, full TypeScript, nor kernel verification.
No external request, upstream material, fixture grant, or code edit.

## Independent audit: unchecked original effectful branch candidate

Exact primitives `1ced194d32d61298e334ab45d29fc79d7cb0c96d` /
RPC `0a8ef1b6bec6170a6ed0a230bedcec0a84d2e9f6`. Fresh archive-focused JS
scope replay **1/1** (8 other tests filtered), independent of existing
**345/345** paired full log (`~/v6-reverify.3tvC2I/original-branch-lean-full.log`).
Registry remains separate and unchanged at **308/308**; no runtime source
diff or production linkage.

The exact canonical **389-byte** original branch keeps typed source
certificate and admitted dependency pins. Evidence compares the original
independent mock reference with actual Cap’n Web MessageChannel runner
effects as operation + typed text argument, return, and fuel. Both
branches can return O7 while the chosen operations differ. The scope
checker verifies bounded scalar strings (≤64 UTF-16 units, paired
surrogates), expected tick count and agreement with the supplied
deterministic successful mock result; separate synthetic probes reject
over-bound, unpaired-surrogate and non-text input. Actual labels and
occurrences are observed, but the certificate treats annotations as opaque
(only nonempty label and positive safe occurrence required); a renamed
label is deliberately not a falsification of its projected theorem.

Independent exact-byte direct runner replay: O7 completes in **8**
ticks, O8 in **9**; one less fuel (**7/8**) rejects for budget, observes
the initial request only, and performs **no selected operation**. This
request-only prefix is concrete evidence; the candidate theorem
`oneTickBelow` only concludes no returned observation (`none`), not
no effect. The `preserveAtBound` candidate is a conditional equality over
its one-branch model and a supplied fulfilled trusted mock. No failure,
real host, fuel termination generally, parser fidelity, decoder/runner
refinement, transport, declaration provenance or authority theorem.
Receiver’s mock allowlist remains independent; certification cannot
permit a denied operation. No genuine Lean kernel/run, no registry
admission, no production/runtime change, no publication.

## Independent auditing of distinct Plan, lexical, and TLA resource units

Exact RPC `083bc50102d493b74dbdb970fb62534fc4d7ef43` / primitives
`1ced194d32d61298e334ab45d29fc79d7cb0c96d`. Fresh archive-only focused
replay **3/3**, zero failures (9 filtered: original effectful Plan,
pure lexical guard, intrinsic scheduler tests). Separate full scoped paired
log **345/345** (`~/v6-reverify.3tvC2I/program-resource-audit-full.log`).
Registered checkout remains tracked clean and **308/308** distinct;
no Plan executor or production source diff in this audit revision.

- **Plan runtime:** evaluator ticks count visited instructions and
  evaluated expression nodes only, 8 on guarded-return O7 and 9 on
  fallback O8 for the exact 389-byte fixture. Independent both-ID archive
  probe observes zero-fuel cutoff → 0 dispatches; one below → earlier
  request only; exact-fuel mock late handler failure → 2 dispatches and
  no returned value; exact-fuel fulfilled mock → 2 dispatches and a value.
  Late failure sends the selected handler first and receives its
  local synthetic `{ok:false}` reply, whereas cutoff never invokes that
  handler. Both have no publication, not the same trace. Relabeling either
  failure as the other with otherwise unchanged observation is refused
  by the auditor. Handler-failure attribution in the independent auditor
  consumes trace/status supplied by this controlled harness; it is not a
  general external-failure oracle.
- **Lexical author admission:** used 14/20 authored expression nodes
  (both branches counted once), depth 3/6 (zero-based), 3/3 linked
  instructions, 2/2 declared call sites, 1 observation cap. A bigger
  expression is refused during admission; these are not evaluation ticks.
- **Intrinsic TLA scheduler:** 3/3 owned queued turns (start, resume,
  settle) and 1/1 admitted intrinsic site. Fulfill observes 5 and
  publishes at settlement; rejection observes 2 and never publishes,
  both against observation cap 5. Earlier phases are pending rather
  than unsuccessful; a forged jobs cap is decoder denial, not measured
  interruption. Scheduler turn count does not price inner expression work.

These units are neither equivalent nor additive. No claim that cutoff or
mock failure undoes an external effect, accounts for remote billing, or
proves rollback, exactly-once, arbitrary host behavior, or general runtime
bounds. No kernel, new limits/authority, runtime edits, external request
or publication. Ledger-only reconciliation.

## Registered exact counted-while diagnostic and separate call interruption

RPC integration locally at `7d3c4847cbc93ac675be2f688862b7ab917bb8e9`. Exact primitives
`7f3b70eaa21a263ce99836ecdd34b71ee565fd29` / RPC
`c99969ba3ad23e9a3e442a87077c95a4196b8346`.
Archive-only original pair **1/1**; added registered gate **1/1** and fresh
mixed **309/309**, zero failures, 117.53s
(`~/esm-v5-recovered.xEu01C/counted-while-mixed-full.log`).

Already registered source-clamped while artifact is byte-identical to
its prior registration's envelope, same capability, older/newer
linked call events and independent bounded numeric reference; native Node
observable output is 18, executed body trips [0,3,3,2]. Previous ordinary
for/controlled-for/unary bytes, profiles and result remain exact in the
same actual Cap’n Web mixed request. Optional diagnostic checks exact
current result and private events before submission; wrong caller
above the source-pinned 0–3 domain, changed loop cap or same-public
wrong private evidence fail before any wire. Changing clamp(1) to clamp(2)
remains coherent and gives identical public result/observations but
different private call data and bytes; exact receiver registry refuses.
Unaudited registered originals still execute. No caller-supplied budget,
closure or witness becomes a runtime command, and no new production API.

The authored source clamp is three iterations, not nested-call fuel.
For direct local f(3), fuel 1/2/4 cuts off with retained diagnostic
observations []/[3]/[3,2,1], no result or publication; fuel 5 completes
one local call with result 26 and observations [3,2,1,21]. A local completed
call is still not linked module publication. The cutoff diagnostic retains
an observed prefix, not a rollback guarantee, billing event, or generic
maximum tick count. Existing linked format unchanged. Paired baseline
**346/346** (`~/v6-reverify.3tvC2I/counted-while-cut-final-full.log`).
No kernel, generalized semantics, publication or expanded authority.

### Existing counted control and labeled switch admissions, optional diagnostics

RPC mixed integration `95e822aa4cf4555aa3659f761e6e8bcec5d4efa8`, fresh manifest-staged
**310/310**, `~/esm-v5-recovered.xEu01C/counted-controls-mixed-full.log`.
Focus independently archived 1/1 each:
controlled for `7dc6105052ed4e2951b6fbf942af68546bfbe8ea` primitives /
`88d5fad81d4ad659f104f84929bc1e0776555c46` RPC; labeled switch
`d6e8c1900417354a21c3ec40061d2b98c2c1c2df` /
`aeea7d770d157a0c34c7e16d2a199f90decede48` (strict TS 5.9.3 checkJs
with JSDoc-only overlay and exact removal before source comparison).
Both older vectors equal the candidate bytes and full manifests. Native
authored fixtures, old/new reader and independent model agree on public
value/trace, with independent ordered private calls and selected cases.
A wrongly targeted break and changed loop control are refused prewire, as
are falsely attributed claims. Same-public different bytes (different
compact object key order, not a semantic mutation) pass the optional check
but fail exact registration at the receiver. Both admitted inputs execute
checked and unchecked in one existing socketless HTTP Cap’n Web batch,
returning only latest and trace. No runtime/API change, new capability,
kernel proof, or generalized control semantics.

### Optional pending-owner and capture-cell checks

RPC mixed integration `7b426d1544e320a7c8525e3a0a966255cc53509f`, fresh manifest-staged **311/311**
(`~/esm-v5-recovered.xEu01C/nested-capture-mixed-full.log`).
Independent exact archived fixtures: nested labels/finally
`00a9b0a17b86471cbca331b0a80519da3138431c/a3ebec25ec03f920453a337f583cd4a251cdba1f` 1/1,
let/var capture `67d401d8e628a63793bdff8515008fff18680ec9/5089b63a46a408a48445e9a13e6ba91b60fc345b` 1/1.
Six exact old vectors (nested success/cleanup rejection, let and var
success/rejection), with identical source mapping and manifest, matched the
existing runners and scoped native fixture. Different pending target or
retained capture scope with unchanged public result refused before any
submission. Compact reordered object keys had equal results and passed the
independent check but were refused by the exact byte registry. Original
checked/unchecked inputs traversed one socketless local HTTP batch with only
the old public projection. No new runtime surface, authority, proof-kernel
claim, broad JS parity, or publication.

### Existing closure TDZ and recovery: optional origin/identity checks

RPC mixed integration `f2289c04f7234629269cf8a7d4bab81283080779`, fresh manifest-staged **312/312**
(`~/esm-v5-recovered.xEu01C/hoisted-capture-mixed-full.log`).
Exact archived closure evidence `ef39c545cd7f8c8880f5f70166b4f1fb45e2857d` /
`958378bb1cb90588530bb83c162e50341d96ff49` focused 1/1. Old callable
and capture TDZ expose identical ReferenceError and trace, while their
internal origins differ. Recovery exposes 11; a forged foreign helper
identity with the same public value/trace fails before any submission,
as do switched TDZ origin tags. Existing exact bytes/manifests work with
or without diagnostics in a single real local batch; a same-observation
compact property reorder did not gain receiver admission. No new API.
Separate finite lexical quotient `3d938c7f04fb10c71b47ab1106e8e540e8bf4ecc` /
`f4382b71e3916b9b536ce3be4265152e54db1fc3` focused 1/1: actual
trace projection checks let/var, recover/recover, two TDZ kinds, and
let/recover across fixed two-owner bounds (64/49/6/56 states respectively).
Rejects foreign reads, read-before-write, and swapped TDZ profile; not a
wire admission, native scheduling proof, or general JavaScript semantics.

### Independent private scalar/live Map cuts (not admitted to mixed registry)

Exact scalar pair primitives `5c085880cbbdd0602e1218bf1d66f702cc716149` /
RPC `4705ed153427ae0c4c2ba27cadb4a18dd59efebf`; exact live
`6e2a7aa2bc8c84073a0d6805a9e43fe657504d0f` /
`be3e64cc3af0a13d92976c7b79ec58d838bcdd24`. Both archive focuses 1/1:
`~/esm-v5-recovered.xEu01C/{scalar-map-cut-archive.TgpIjj,live-map-cut-archive.VSCdIt}/focused.log`.
Scalar authored strict TS 5.9.3 checkJs/native Node/independent model agree
with exact Map/1 local MessageChannel runner (NaN, negative zero normalized
as key but distinguished as value, stable insertion order).
Changing an unread value keeps the output but the isolated exact-byte
fixture denies it. Live strict TS emission and authored JS lower to the
same bytes; model and existing runner agree on receiver-retained cursor,
tombstone, reinsertion and numeric 0/9 appends distinct from string '0'.
Cursor tampering, stale/missing local frame and authority widening refused.
Legacy mixed Values uses other scalar vectors and an iterator that removes
and reinserts 'b', not the exact string '0' vector. Shared runtime format
does not make it the same registered byte contract, so no forced mixed
admission and no integration code changed (312/312 last mixed).
MessageChannel fixtures are local conformance, not trusted checkpoint
restore, generalized Map semantics, live authority, or publication.

### DataView exact focused green; full Bun suite not green

Primitives `98acd3e225797f6ffee6f23d258e3d07668749e2` /
RPC `b067bb007b1d19473e278a5961be22aa3d875219` exact archives:
**3/3** local DataView focus under Bun 1.3.4, `~/esm-v5-recovered.xEu01C/dataview-audit.APgV3L/current.focus`.
This covers shared backing bytes, endian interpretation, catchable range
faults and exact bounded authored typed fixture projection, separate from
any mixed-registry admission or restored checkpoint.
Two ordinary broad runs **359/360** with the inert authored-mock (not
Test262 corpus) classifier reaching intrinsic evidence and throwing
`TypeError: undefined is not a function` at the destructuring in
`small-step-checker.mjs:10` (`data-view-full{,-rerun}.log`).
An independent broad run of the immediate pre-DataView RPC/primitives
`be3e64cc3af0a13d92976c7b79ec58d838bcdd24 / 6e2a7aa2bc8c84073a0d6805a9e43fe657504d0f`
reproduced the same error and call chain (`dataview-audit.APgV3L/prior.broad`);
its counts are not comparable because archived git metadata and staged
fixture dependencies were not supplied. Historical same prior pin had a
green 357 in the prepared worktree. This rules out the symptom being
exclusive to the DataView additions, but does not establish whether order,
JIT, fixture staging, or another interaction is causal. No runtime changes
made; no workaround/whole-suite claim.

### Independent rerun after checked positional stack read

Exact archived primitives `dead5ceee0fa2d2eda37849faabffc594b43eb29` /
RPC `b067bb007b1d19473e278a5961be22aa3d875219`, default Bun 1.3.4:
**360/360** across 70 suites/files (87.38s), fresh focused **5/5**
(DataView and authored-mock path), **6/6** (ordinary/async translation
witnesses and intrinsic TLA adapter) at
`~/esm-v5-recovered.xEu01C/dataview-indexing.C39ueb/default-bun.{broad,focus,witness}`.
The only primitive source delta replaces destructuring the already checked
top instruction with explicit indexed reads after Array.isArray; same
rule/operand slots, transitions, runtime formats and admission unchanged
by inspection and the existing tests. The alternate baseline-JIT/12s
diagnostic has a separate 360/360 result, not used as a default-runtime
pass; the distinct full-no-JIT attempt crashed at startup. One fresh
default broad success plus one worker default broad success after the
change do not establish the root cause of the previous intermittent error.
No new runtime code, coverage claim, or publication in the independent audit.

### Independent resizable byte views, default Bun

Exact primitives `40d6a59a9e0be8f3fb96ae7388f2daf0407bc171` /
RPC `b4b137311678afc3d2207d7dd361b7e5b890357c`; fresh isolated default
Bun **362/362** across 71 files, focused **7/7** including the authored-mock
checker on the same runtime, `~/esm-v5-recovered.xEu01C/resizable-audit.Yxld5F/{default-bun.broad,focused.log}`.
Six strict TypeScript 5.9.3 authored fixtures are emitted and checked with
native Node, independent byte-cell model and existing local MessageChannel
runner. Shrinking to offset 1 leaves the tracking view in bounds but empty;
shrinking to 0 makes it out of bounds. Public projection can be identical,
but private event history and exact bytes differ and cross-lane bytes are
refused. Fixed/length tracking separated, discarded storage stays lost on
regrow (new zeros), no raw backing/view handles returned. Oversize grow and
unsupported transfer refused. This is closed-fixture evidence, not general
Resizable ArrayBuffer/DataView parity, trusted restore, or mixed registry
admission. The earlier checker symptom did not recur in this default run;
this is not a root-cause claim. Independent audit changed only this ledger.

### Independent coercion family and optional exact ordinary lane

Mixed RPC integration `7e74846db99e66cc2f0b14b71865600c6dcff046`, fresh **312/312** with unchanged
registrations, `~/esm-v5-recovered.xEu01C/coercion-mixed-full.log`.
Exact paired primitives `840dee1c5f504aa00f33906451d108d2a1b9df48` /
RPC `7f6b9e5b2be5987dd46217f688090e9114195bb4`: separate archive
default Bun **384/384** across 73 files, focus **22/22** historical private
accessor grammar and typed coercion inside
`~/esm-v5-recovered.xEu01C/coercion-audit.tMGtEJ/{default-bun.broad,focused.log}`.
Ordinary source lowers byte-identically to the old registration. Reversed
private effect order with unchanged public projection rejects prewire;
truthful same-public N=5 evidence passes the optional check but cannot
authorize alternate content at receiver. Original checked and unchecked
calls coexist in its original local batch. Exotic hook read has scoped
independent TS/Node/reference/MessageChannel evidence only. Throwing hook
and fulfilled path both return scalar 27, but throw produces only string
hint and no target Get/RHS or reply authority; success observes hint/Get/RHS
in order. No codec, admission of exotic or additional runtime API; Map and
DataView preserved by paired broad suite. No publishing/pushing.

### Computed compound reference and independent RegExp cut

Mixed RPC integration `8bc9dfa50304223ad3fb55974902588d0071367a`, fresh **312/312**
(`~/esm-v5-recovered.xEu01C/compound-mixed-full.log`). Compound authored
artifact byte-identical to prior actual mixed write lane. False saved key
with identical projected result stops prewire; an alternate throw reason
fits the same successful public outcome but is denied by the existing lane.
Exact succeeded via the same runtime and registered route. RHS reject and
key throw never call setter. Narrow Bun 1.3.4 trace matches the saved
reference model; Node 26.9.0 adds a second string coercion before the setter
on success, while reject and throw traces match. This is an observed engine
difference against the pinned reference order, not a broad parity claim.
Compound primitives `3a7877033f1aa1278129b7fc6f90ae92a880ca94` /
RPC `af9b5081c4e34f714e8a05452098d0e71b528b08`: independent exact focus
1/1, prepared broad 385/385. RegExp primitives
`bbd62559777fef0474c413d0580ee846a66c8d3e` /
RPC `66026b347ce051d18b89925f4e792c1e13e1d5c6`: exact focus 1/1,
prepared broad 387/387. Existing mixed RegExp vectors have fewer
observations, so new literal g/y alias/fresh/reset vectors independent only,
with same-output alternate bytes refused in their local MessageChannel
test. No arbitrary RegExp, new admission or runtime API. Logs
`~/esm-v5-recovered.xEu01C/{compound-audit.1eOu16,regexp-audit.ZbqdeU}/focused.log`
and `~/v6-reverify.3tvC2I/{compound-key,regexp}-full.log`.

### Existing entries/values own-key enumeration diagnostic

Mixed RPC integration `c8d180b918a9b06708ad7ac2847b0ceb5f3c98f4`, fresh **312/312**
(`~/esm-v5-recovered.xEu01C/enumeration-mixed-full.log`). Exact
primitives `9478c11412d80767b612ffa38249f1b9eb25a28e` / RPC
`e6fdeab2bc3aae04bc3ca43d7c83a6fde06f86e3`: independent pinned focus
1/1 at `~/esm-v5-recovered.xEu01C/enumeration-audit.AN8e56/focused.log`,
prepared broad 388/388. Typed source lowers byte-identically to existing
mixed fixture. Initial integer-first snapshot and live own descriptors
distinguish deletion/non-enumerable/Symbol exclusion from a getter's
newly added key. False read of a deleted key retains the claimed public
projection but stops prewire. Equal-output alternate bytes with changed
hidden/deleted/Symbol/added payload values fail existing registration.
Old checked/unchecked own entries and related values/from/spread preserved
in one local batch. No JSON.stringify semantic coverage (only fixture
transport/serialization), no API or new route/admission, nothing published.

### Closed transitive JSON namespace: exact optional existing route

Mixed RPC integration `8777575f608ae60cadc553a11d111573b9787755`, fresh **312/312**
(`~/esm-v5-recovered.xEu01C/json-namespace-mixed-full.log`).
Exact primitives `38d2816f0d3683933968cbcbffe08e8aa7029f4f` /
RPC `a87dbaabadb3ab4c1de96d8051d04a0c7daec878`, independent pinned focus
1/1 and exact archived new/old shared-sidecar compiler byte comparison;
prepared broad 389/389. Renaming the rated owner's sidecar to a different
equal fixed JSON record changes private independent owner-to-record
identity and bytes, but not the linked scalar observations/publication.
A falsely attributed init signal fails before any submission; truthful
separate-sidecar evidence does not grant the original actual mixed lane.
Actual runtime remains closed number-only imported reads; no raw parsed
object, record identity guarantee from linked runtime, fetch, loader or
new admission. Prior resolve/reject/alternate and standalone fixture held.
No public API/runtime changes; nothing pushed.

### Independent namespace reexports and finite ResolveExport witness

Namespace pair `17bf7f1b8ef47253fbecdbb4d7d982de938d7352` /
`37a99dbf6323cf1c9468880e0a6faa46a5043220`, exact archived focus 1/1
(`~/esm-v5-recovered.xEu01C/namespace-reexport-audit.w3fcqg/focused.log`),
prepared broad 390/390. Normal historical fixture independently byte-matches
the existing mixed reader-only route, but that route admits by format, not
by exact registered content; no new registry introduced. The historical
actual exact quoted route uses a different x-y vector, not this Unicode
one. Archived scoped native and local MessageChannel traces agree on
defining namespace identity, same-cell live mutation, decoded UTF-16 key
order, and distinct namespace through a star barrel despite same public
values; these artifacts were not added to mixed admissions.

Finite pair `96f60b7c85196c21cb39c64aae38df1ccec7c27a` /
`7b6dd358f554390b8b6f5f8aa7328aef8986b744`, exact archived focus 1/1
(`~/esm-v5-recovered.xEu01C/star-resolution-certificate-audit.BRgICD/focused.log`),
prepared broad 392/392. Enumerates 512 fixed three-module graphs and 1536
queries with 420 resolved, 1110 missing, 6 ambiguous, 888 repeat queries,
three-pair maximum in the fixed cut. Exact artifact witness refuses wrong
origin/traversal; executable finite evidence, not proof kernel or general
linking semantics, runtime API, or admission. No runtime edits/publication.

### Async live namespace fanout and explicit export-resolution negatives

Exact fanout primitives `c701b5fff77f5e6c541400f6493963946265f4f2` /
RPC `be9c40ad0bf5ef001478d6f3ed312c0de6e616f7` archive focus 1/1,
prepared full 393/393. Forward/reverse dependent order with fulfilled/rejected
pause: two distinct import paths read one mutable originating cell after its
single update, then initialize distinct consumer export cells. This is a
live originating read, not perpetual aliasing of those derived consumer
exports. Failure leaves consumer cells uninitialized; false early readiness
is rejected despite unchanged terminal result. Reversed rejected variants
give equal public projection but unequal bytes, refused by the local
MessageChannel test. Existing mixed namespace/async routes are different
fixtures; no exact fanout registration found, no forced one.

Explicit negatives primitives `a99fc4d3c5710c231bdf647909b82e1b411f18df` /
RPC `e34f353c70f12db566e584e6f9c130a5e0044e4e`: exact archive focus 1/1,
prepared full 391/391. Shared defining origin is not ambiguity, explicit
indirect precedence wins, equal scalar values do not make distinct origins
the same, and unresolvable explicit cycle is missing. Strict TS 5.9.3 reports
TS2308 (conflicting star claims) or TS2303 (cycle), separately from native
Node's module-resolution SyntaxError with zero observations; neither is a
runtime evaluation throw in these fixtures. Portable raw cuts reject in
link/validation before starting effects. No new byte admission.

Existing import.meta is a separate flat closed logical module policy:
single-component logical identifier, synthetic bundle URL and in-module
stable identity check. This does not admit sibling same basenames, raw
metadata object/cross-module identity, Node file URL equivalence or a
resolver. No metadata implementation changes. Exact focus logs
`~/esm-v5-recovered.xEu01C/{live-fanout-audit.n4MttH,star-negatives-audit.5lH77i}/focused.log`.

### Explicit resource management: versioned, unadmitted candidate

Exact primitives `15956770be6fcd9156ad4bce1b7a89662f4c6a44` / RPC
`bed0d02dd66b96f3f299c4a6d220e6030be50c22`, independent archive
focus 1/1 (`~/esm-v5-recovered.xEu01C/disposal-audit.jarCov/focused.log`),
prepared broad 394/394. Verified the [fixed 17th edition (2026)](https://262.ecma-international.org/17.0/)
does not contain the queried AwaitUsingDeclaration or DisposeResources
terms; [TC39 proposal](https://tc39.es/proposal-explicit-resource-management/)
and [rolling draft, presently titled ECMAScript 2027](https://tc39.es/ecma262/#sec-disposeresources)
contain the disposal algorithms. Rolling/engine/tool behavior does not widen
the fixed language scope.

TS 5.9.3 recognizes and type-checks using/await using with its disposable
library. ESNext preserves syntax and portable source admission rejects it
(including minimal null controls); ES2022 rewrites into helper calls but
the actual emitted source fails the module size gate, which does not verify
the helper subset. Native Node 26.9.0 and Bun 1.3.4 each match the independent
data-only model for 32 authored cases per emit mode, including LIFO,
partial acquisition, awaited completion, and suppression nesting. These
are native controls only; no portable lowering/execution/Cap’n Web transport
or registry exists for this candidate. Timing for null, sync fallback,
getter capture, host resources and generic scheduler behavior unverified.
No runtime changes or version/admission expansion.

### Existing class static and distinct private brands

Exact primitives `80c1feb153a38da48802fca50691ec18f1faeda9` /
RPC `87defdf5a7840df4b41b5598193f0199d7fd9dbb`; independently
archived **7/7** (`~/esm-v5-recovered.xEu01C/class-static-audit.yqCQA0/focused.log`),
worker prepared broad **401/401**, 85 files/85.13s
(`~/v6-reverify.3tvC2I/class-static-full.log`). Both authored lowered vectors
independently match exact historical mixed static and private-inheritance
registration bytes. No new gate: old routes already separate publication,
allocations and brands, and the independent staged exact MessageChannel
tests already refuse the equal-success changed dormant throw reason and
cross-profile bytes.

Scalar equality alone would hide reordered or duplicate init. Here the
ordered native/portable trace, success two distinct instance allocations,
abrupt path caught 17 with only first field observation and no class/instance
publication, and independent private phase/receiver schedule check this
bounded example. Private inheritance is separate: same receiver, distinct
base/derived brands with identical source spelling and own slots 9/11. Model
phase/brand traces are not general source attestation or wire guarantees;
combined inherited statics, arbitrary constructors, extracted methods,
class lifetimes across modules and generic ESM unverified.

Proposed next cross-layer evidence: reuse the existing
`owned-record.test.mjs` awaited imported constructor scalar → owned class
fields → array/default ESM fixture. Bind typed source/old canonical bytes
to the real consumer route, then show same-final-scalar premature class
initialization or wrong producer origin fails before wire. This buys
evidence at the existing compiler/scheduler/object seam rather than
counting another isolated syntax feature. No runtime changes/publication.

### Iterator-binding independent test-first checkpoint

Local separate primitives branch `codex/custom-iterator-binding-independent`,
`b4f1c9e52f301918fd0cade31d317d19d0bd0d33`, in
`~/esm-v5-recovered.xEu01C/iterator-binding-oracle.MXU5FQ/prim`; parent
`80c1feb153a38da48802fca50691ec18f1faeda9`. Test-first module-missing
red logged under checkout, then Node/Bun focused 3/3 each and 30 authored
native cases matched per engine. Oracle/checker separate from actual
candidate, proof witness and authored native observations separate.
Exact prior parser-only probe: custom iterator plus flat binding rejects
in both /24 and /26; no change to those runtimes. Undefined vs null vs
exhaustion, next-abrupt/no-close, normal early close, nonobject return, and
same-outward default-vs-close throw 17 with private precedence/receiver
checks. False origin, wrong return receiver, duplicate close and early
publication refused even when terminal held. Publication marker is
post-binding evidence, not native ESM behavior. No new wire, authority,
candidate admission, repository publication, or claim of parity.

### Independent imported constructor rerun and custom-iterator proof plan

Exact primitives `6a0c13c3042499f17bd8ac34c75c220365febb3a` /
RPC `c43d2b20508374134e6250b19eca3346a103f773`: isolated focus 1/1
(`~/esm-v5-recovered.xEu01C/imported-ctor-audit.qHN5wl/focused.log`),
prepared worker broad 402/402. RPC delta is only evidence doc and test;
production/fixture registration unchanged. Exact /4 bytes for strict
TS emitted seven/zero/failure fixtures cross the old descriptor dispatcher
in local MessageChannel; no new platform registry. Independent evidence
confirms actual producer resume/settle, owned same receiver, sparse hole
versus dense undefined and explicit-versus-absent count. Same public
terminal with false producer, early allocation or reordered constructor
refused. Reject42 leaves consumer untouched. Native pulse is not asserted
as a Linked phase, and no general source/runtime proof is claimed.

Accessible locally now: Node/Bun and system Python 3; no Lean/lake/elan,
Coq/Rocq, Agda, Idris, Dafny, Why3, Z3/cvc5 or TLC found on PATH; common
Lean/Z3/TLA local locations checked read-only. No offline proof kernel
was confirmed. Useful immediate check is an independently encoded
data-only bounded transition certificate over the existing closed oracle
and exact actual candidate bytes; an optional second Python checker
is executable evidence, not a theorem prover. If a trusted local Lean
kernel and pinned version are later authorized/available, formalize a
finite source and plan small-step relation with inert effects, and prove
forward simulation by phase induction (not by two runner outputs alone).
Keep authored source-to-IR correspondence, decoder bytes/shape, checked
phase transitions, and registered endpoint acceptance four distinct gates.
Require at most one close, iterator receiver identity, correct default
evaluation (undefined/exhaustion only), same pending completion precedence,
no partial publish, and no effect after invalid admission. Report proof
scope as the typed relation only until parser/decoder/executor linkage is
separately shown. No installs/runtime edits in this audit.

### Private custom iterator binding candidate replay

RPC `35b52e868e372e8e5344188376f93c2eba17bae9` exact archive independent
focus 1/1 across 30 closed cases, prior /24+/26 targeted 2/2, prepared broad
403/403 (87 files, 85.80s). Logs:
`~/esm-v5-recovered.xEu01C/custom-candidate-audit.SjRZHT/{focus,prior-focus}.log`,
`~/v6-reverify.3tvC2I/iterator-binding-full.log`. Vendored native and
oracle files byte-match isolated b4f1c9e5; interpreter does not import
them. Diff touches only private candidate, test/fixtures and explanatory
doc; old lowering/Linked dispatch/registration files untouched.

The candidate uses real AST shape matching with three structurally
lowered finite terminal choices, runtime data validation and composition
of existing undefined-default and close-precedence helpers. It is not a
general or independently derived AST binding compiler. Actual private
receiver and phase/origin evidence catches equal scalar/trace default-vs-
return throw; deterministic authored native controls cannot themselves
attest close origin at the output boundary. MessageChannel exact whitelist
and unsupported opcode zero-run are local evidence, not production
transport, scope expansion, mathematical proof, or generic destructuring.

Next broader compiler milestone proposed: bounded reusable lexical
AST statement lowering (slot binding, assignment, if, return/throw, owned
calls), retaining compatible old plans. Require one previously unlisted
composition of owned method, captured local and abrupt branch; alpha
renaming and equivalent nesting should require no new fixture template.
A same-result wrong lexical owner or statically disallowed dead-branch
call must be rejected, with effect order and old regression bytes held.
No implementation in this audit.

### Reusable lexical AST lowering: independent test-first falsifiers

Local separate primitives branch `codex/reusable-lexical-independent` at
`9ddd5fc330920babe7d9ec63adcc70a7f1839876` in
`~/esm-v5-recovered.xEu01C/lexical-lowering-oracle.rccjhY/prim`.
Module-missing test-first red; Node26.9/Bun1.3.4 focused 3/3 each. Both
native engines match six cases over outer mutable capture, alpha-renamed
nested/unused variants and same-name shadow whose value equals outer.
Owned receiver + captured cell + abrupt branch yield either trace [11]
and return 11, or no observation and throw 17 before reading capture.
Independent declared-role witness distinguishes equal final output/trace,
rejects foreign receiver or fake capture after throw. Visibility and
actual accepted syntax remain the separate compiler's responsibility.

An authored latent wrong-method source is never run on native. Require
allowed braces control and pre-effect actual compiler denial of the unowned
call even when its branch would not run, not just parser failure. If exact
same-name shadow syntax is unsupported, document it and instead test
two accepted different declaration slots with equal values. Native does not
prove private provenance; the candidate must identify its own AST/IR
slot and receiver, and may not borrow oracle output as evidence. Worker
given pin/contract. No candidate/main/wire/admission changes in this audit.

### Reusable lexical exact audit and independent async custody checkpoint

Neutral primitives `3f813f7b8ad69b54655db83d6b31fceda746470c` /
RPC lowerer `69b53906eb7e518f61502dcb25e3450b64b0bea2`: exact isolated
focus 2/2, prepared broad 405/405. Oracle and four fixtures match parent
independent pin byte-for-byte. Independent extra negative:
use-before-declaration and expired block local fail source lowering;
only an in-scope local validates after its own declaration, and a raw
bad scalar reference placed in an unexecuted true arm fails the neutral
reader preflight on false input. The actual candidate tests likewise
reject a non-taken missing method and accept its empty-branch control.
Alpha rename/nested and true shadow are admitted structural lowering.
Replacing a genuine shadow declaration with equally valued outer slot is
valid different bytes, not equivalent input evidence; ownership forgery
fails validation and replacement fails exact fixture dispatch. Actual
local Cap’n Web MessageChannel uses exact lane bytes and projects only
result/trace; no historical registration, API or backing-wire change.
Logs `~/esm-v5-recovered.xEu01C/reusable-lexical-audit.P7soni/{focus,independent-negative}.log`.
This does not assert all function lifecycle semantics, arbitrary JS or
whole-compiler proof.

Separate async independent branch `codex/async-lexical-independent`,
`36ce09410db9de7a52b27bd5a846c560ff5868cd` at
`~/esm-v5-recovered.xEu01C/async-lexical-oracle.3v3e8v/prim`.
Focused Node/Bun 3/3 each; eight deterministic authored native cases and
withheld pulse before-observation/unsettled check. Outer vs true shadow
produce same public normal result yet update different retained bindings;
method pulse and explicit method throw both expose 17 but only fulfilled
pulse reaches branch. Wrong cross-slot write, early write/observation and
substituted entry-await token fail private evidence while same public
projection is preserved. Public native observation cannot prove private
binding or scheduling. Exact pin sent to independent candidate worker;
no runtime API, production trust, restore, interpreter admission or push.

### Owned-await intake audit and separate nested completion oracle

Exact primitives `7d0de6117a7b4e6c5eecef53357d6dab193609ef` /
RPC `980109e5775228e92d6a0ca470eced2276f7aa0e`: archived focus 2/2
and prepared broad 407/407; independent oracle/authored modules byte-match
36ce0941. Separate direct neutral negative probe rejects invalid version,
extra descriptor, non-bool input, wrong phase, altered site/owner/hash/
occurrence, foreign invocation, extra/unadmitted settlement, duplicate
start, stale method receipt and duplicate caller advance. Valid receipt
still yields one final observer 11. Scope is exact structurally compared
process-local fixture ticket (not authentication, unguessability, restored
checkpoint, or cross-process replay defense). Fixture endpoint owns flags,
canonical bytes and settlement; there is no new public descriptor policy.
Actual local MessageChannel keeps publication after separate caller
activation, no raw frames. Logs `~/esm-v5-recovered.xEu01C/owned-await-audit.62A6QV/{focus,independent-negative}.log`.

Independent next reference local branch `codex/nested-completion-independent`
commit `5166a3d1542ecc7bbe6e6da59642e8b11a16c4c3` at
`~/esm-v5-recovered.xEu01C/nested-completion-oracle.Dy2fsU/prim`,
test-first RED then 3/3 Node/Bun and 12 held authored native combinations.
Withheld pulse proves pre-release observable silence; normal preserves
pending return11 as outer base 6→7. Preserve/override/reject throw17 share
outward value but differ origin; base12 control produces normal return17
vs rejection replacing it with throw17 of equal payload but different
completion kind/observation. Outer exactly once after inner selection,
wrong pulse site, early mutation/publication and wrong selected origin
fail the independent witness with public held. Candidate worker received
pin and controls; no candidate/runtime/registry modifications by audit.

### Exact nested-finally cut and independent ESM live-slot oracle

Pinned neutral `87019c86cc3466c4a0d564acc822bf6645b6be1b` / RPC
`f5c8bdfa1afe9433127ee3f7e73c8e6f471529e8`: clean archive /1-/3
focus **6/6**, prepared broad **409/409**, 90 files. Independent vendored
native/oracle sources match 5166a3d exactly. New direct probe: reject
without finally mode or with duplicate region; wrong invocation,
owner, site, added region receipt rejected with state unchanged. Altering
the detached pending return17 snapshot to throw with wrong region does
not alter actual authorization: valid resume/caller gives return17 once.
Tests check private nested completion and ordered one outer write alongside
native projection and local exact MessageChannel; no public registration,
general try/catch/finally or host scheduling/restore proof. Logs
`~/esm-v5-recovered.xEu01C/owned-finally-audit.NgQlbx/{focus,independent-negative}.log`.

Next independent fixtures+relation `c79f1886087da4ff29ab7edaa2e5c5ae505d26ac`
at `~/esm-v5-recovered.xEu01C/esm-live-oracle.XpwE8S/prim`,
`codex/esm-live-slots-independent`; test-first module-missing red and
Node/Bun **3/3** each, 4 fresh native closed graph cases. One entry and
barrel route imports from state; alternate alias selects distinct same-valued
slot, both read 4 before provider update and 6 after. Independent role-level
path, receiver, reads, ordered setter writes and observations disambiguate
equal outputs and reject stale copies or fabricated importer write. Abrupt
on first method leaves original cells and observations unchanged. Native
state namespace inspection is test driver, not external API. Import-write
variant is never run natively and tests actual restricted lowering, not
language-wide parsing semantics. Cycles are a separate next boundary;
none claimed in this agreed first composition. Pin sent to candidate
worker; no linker/registry/runtime edits or authority change by audit.

### Closed structural three-module audit and cyclic independent control

Exact neutral `d8795425f1031288437c0e14e2c1d25e9148f17d` /
RPC `e5f20d7ea40f6392142790a5215e30bdf9c20ea2`, clean archive
focus 2/2 and prepared broad 411/411 (91 files). Vendored held files/oracle
byte-match c79f1886. Independently showed historical static compiler
rejects full authored source but unchanged static runner accepts only the
carrier's copied scalar/export markers with no observations; the new
restricted structural execution, not the shell marker, drives calls and
real owner-side writes. Historical equivalence is link-carrier behavior,
not whole-source evaluation. A latent constant-false importer write is
refused specifically as read-only; injected observation in marker and
foreign claimed setter write are also refused. Exact source reads
4→6 via the selected defining cell, equal-value alternate path cannot
reuse proof, copied local remains 4. No broad linker/new host resolver
or platform API. Logs
`~/esm-v5-recovered.xEu01C/closed-link-audit.ZuwjUy/{focus,independent-negative}.log`.

Independent cyclic control local branch `codex/cyclic-live-independent`
`8eb046c53ef0692c300bd1619eb34826bcdcd6a1` at
`~/esm-v5-recovered.xEu01C/cyclic-live-oracle.e7Pjlh/prim`; module-missing
red then 3/3 per Node/Bun against three fresh authored graphs. Peer hoisted
function is callable before entry evaluates; early imported read is TDZ,
not absent export or explicit source throw, even if failure trace [1]
matches distinct source throw17. Deferred read after init/update uses
same live defining slot 4/6 and trace [1,4,6]. Wrong supplying cell,
premature init/read, or confused failure origin rejected by independent
evidence even if terminal held. Native corroborates effects/error
classification, not private frame. Candidate worker has pin. No arbitrary
cycle, top-level await, source compiler, dynamic resolver, admission or
runtime changes by audit.

### Exact cyclic structural lexical cut audit

Pinned neutral `56a5c5f1f7e2d59b4b8515e1bde908badc62c4de` / RPC
`cbe2f16a05270f00c6f6e8956a13dea1b407c0bf`, clean two-family focus
**4/4**, prepared broad **413/413**, 92 files. Independent byte checks
confirm exact cyclic oracle+six fixture modules; prepared TS 5.9.3
throwing peer's inferred void emits the expected TS2345 diagnostics
separately from native runtime throw17. Historical linker sees a
declaration-only carrier with callable sentinel and no effects. Separate
bounded cyclic interpreter instantiates peer callable, leaves entry cell
uninitialized before owner eval, produces genuine early runtime read TDZ
or explicit throw17 with equal trace [1], and reads 4 then 6 when deferred.
Moved source declaration yields same exact carrier and tested TDZ.

Independent negative: foreign-slot write fails decoding, while moving an
otherwise own write before its one lexical initializer passes reader shape
checks and is refused during execution via a local invalid-init-phase error.
This is not preflight validation for every temporal order and not a
native ReferenceError parity claim outside the held cases. Artifacts and
actual native/wire observations are bounded; no runtime/registration
edits by audit. Logs
`~/esm-v5-recovered.xEu01C/closed-cycle-audit.jrPR17/{focus,independent-controls}.log`.

### Independent owned TLA fanout and native-engine split

Corresponding new closed three-module authored model at local
`6f1d7c9b674213f2a3e987e09d327ca6a4e5f5b9`,
`codex/tla-fanout-independent` in
`~/esm-v5-recovered.xEu01C/tla-fanout-oracle.2BXCxM/prim`.
Module-missing red then Node **3 pass + 1 Bun-only skip**; Bun **4/4**
including explicit divergent diagnostic. Provider-first static imports:
provider pre/post scalar equals 6; sibling side=2 and observation 1.
Neutral witness requires completed provider, not merely initialized scalar,
before entry evaluates/reads/initializes; observe and externally publish
latest 11 only after consumer internally succeeds. Owner rejection stops
consumer without undoing the independent sibling in the reference policy.
Falsifiers hold projection while forging early method or publication,
unsettled sibling, wrong owner/phase, or wrong receipt owner.

Actual Node26.9 held-source reference observes sibling [1] while provider
paused; final success [1,11], rejected provider17 leaves [1] and no
entry result. Bun1.3.4 sees no sibling before release (including bounded
extra ~60ms diagnostic), eventually [1,11] on fulfillment but [] on
rejection. Pinned native discrepancy, not generalized full engine parity
or evidence to reorder specs. External namespace/observations checked
natively; internal model phases require actual candidate evidence.
Candidate worker received exact pin and explicit split; no runtime,
registry, host resolver or scheduler change by audit.

### Pinned fanout evaluation ordering versus host mechanics

For the already-linked acyclic graph in the fixed
[ECMA-262 2026 §16.2.1.6.1.3.1](https://262.ecma-international.org/17.0/#sec-innermoduleevaluation),
entry recurses on provider then sibling in requested-module order. An
independent TLA provider starts with zero pending dependencies, suspends at
its await, then traversal continues to the synchronous sibling. Entry's
pending async count blocks its body even though the live cell already
has its eventual value. [§16.2.1.6.1.3.4](https://262.ecma-international.org/17.0/#sec-async-module-execution-fulfilled)
marks provider evaluated, then gathers and executes ready parents.
[§16.2.1.6.1.3.5](https://262.ecma-international.org/17.0/#sec-async-module-execution-rejected)
propagates rejection through async parents; independent sibling is not
an async parent and its completed side effect is not rolled back.

The fixture delays delivery until a later host turn; spec traversal
requires the sibling before provider continuation for this stipulated
evaluation and cannot be replaced by a serial await of each dependency.
Node behavior corroborates this and Bun's recorded serial-looking
observation differs, without diagnosing cause or generalizing beyond local
versions and held graph. Module loading/record identity, wall time,
harness callback/checkpoint timing and test tickets are distinct from
evaluation; [§9.5.5](https://262.ecma-international.org/17.0/#sec-hostenqueuepromisejob)
preserves order of enqueued Promise jobs, not macrotask counts or wall time.

Independent oracle branch adds `7c8fcf9194f6f54f57c34134dc6001304b0e4530`
on original 6f1d7c9. Exact finite event-order checker passes focused
1/1 Node and Bun (pure data; not asserting both native schedules match).
It rejects every adjacent inversion in stipulated phase projection and
wrong terminal events; full source/runtime alignment independently needed.
No candidate changes, resolver, protocol changes, admission or proof claim.

### Structural TLA private composition audit

Exact neutral `4f0cd087b506d4caa65d0955f4a3a520b3ef7c54` /
RPC `795e2927abc1df15cb78d8b9cb93adedde7287ca`: clean archive focused
**6/6**, including typed source→exact neutral bytes→actual local
Cap’n Web MessageChannel and native split. Separate local MessageChannel
probe held sibling [1], sent a malformed receipt-shaped object and checked
no delivery was consumed; valid reject then returned [1]/17 exactly once,
and a subsequent valid label was refused. Private replay leaves sibling
done with no entry evaluation/call/read/publish. Important: candidate has
a label-only delivery API, not a receipt or authentication contract. This
checks malformed input/non-consumption, not receipt identity. Kept canonical
local fixture and closed test effects only.

Prepared default broad log is **411 pass / 8 fail of 419**, not green.
All eight failures occurred in older intrinsic Promise/TLA tests at
destructuring with the same TypeError message; prepared isolated ring under
same checkpoint **44/44**. Cause not confirmed; not a proof of regression
or default suite stability. Logs
`~/esm-v5-recovered.xEu01C/structural-tla-audit.PfI2bH/{focus,independent-wire}.log`
and `~/v6-reverify.3tvC2I/structural-tla-{full,ring}.log`.

Most tractable substantial compiler next wave: one binder and typed
lexical call-graph lowerer for ordinary local function declarations,
closure creation, statically named bounded nonrecursive calls and owned
method calls in a common block IR, using existing typed completion
records rather than another exact ESM scheduler. Use a novel two-closure
program with shared or distinct mutable captures and a branch that
forwards an abrupt completion; alpha-renaming and harmless block nesting
must preserve binding/trace with no new template. Independent checks
prove phase-scoped relation that each validated read/write addresses the
corresponding declaration under frame renaming; check source→IR slot
binding, neutral execution/trace, and wire acceptance separately.
Counterexample: equal outward result with swapped distinct captures,
or disallowed callee in dormant branch. Exclude arbitrary recursion,
eval/host, main/runtime admission and broad language proof.

### Independent bounded local closures and dated broad rerun

Independent local branch `codex/local-closure-independent` at
`56bcc825236cef0c5a7793af116c53e54aea0344` in
`~/esm-v5-recovered.xEu01C/local-closure-oracle.IDmDvw/prim`.
Test-first red, then Node/Bun 3/3 each and six authored native controls.
Two local named helpers share one mutable cell or read distinct equal-valued
cells; alpha-renamed equivalent preserves roles, owned method sees 9
and returns 11. Both normal paths expose [6,11]/return11 and end with
same x/y values; wrong capture, wrong mutation owner or forged method
receiver fail private evidence. Abrupt17 occurs after the two writes,
before downstream owned method or any public observation. Valid source
with dormant unknown callee is negative input only, never natively
executed. Worker received pin; no runtime/main/admission changes.

Prepared structural-TLA broad rerun at the current pinned workline
`structural-tla-full-rerun.log` ends 419/419, distinct from the original
411/419 log. No stabilization fix identified in exact refs yet; a green
rerun does not erase the earlier default failures or identify their cause.

### SCC tuple-dispatch robustness and independent broad replay

Exact RPC `be9534da8a830c09d002be912f3a72ab91ea00b6` with unchanged
primitives `4f0cd087b506d4caa65d0955f4a3a520b3ef7c54`: clean isolated
archive ring **44/44**, default broad **419/419** across 94 files
(91.58s); prepared worker broad **419/419** independently. Logs
`~/esm-v5-recovered.xEu01C/scc-position-audit.yKpxxd/{controls,ring,broad}.log`
and `~/v6-reverify.3tvC2I/structural-tla-position-full.log`.
Only runtime dispatch read changed: five existing instruction operands
are read by slot rather than array iteration/destructuring. Existing
opcode-specific array/length/operand/profile validation precedes the
internal structuredClone and dispatch; no intake, format, scheduling
or expected result changed. Independently refused malformed null,
array-like, missing/extra/incorrect operands, and out-of-profile await;
mutating the caller's original tuple after creation did not change the
cloned executed observation.

Prior detached pre-TLA pair **405/413** reproduces the same eight
old instruction-destructure TypeErrors, so symptom predates structural
TLA source/runner addition. Earlier unpatched default rerun **419/419**
also demonstrates intermittence. The patch avoids one dispatch
iteration path; paired greens do not establish a Bun/JSC root cause
or universal stability. No audit runtime, admission, or API edit.

### Exact structural closure and independent factory-activation controls

Pinned neutral `65603446faa951f13c6737a50fb5847988b3378c` /
RPC `f15888fd0f2c9d08ef52a627257120bce295f153`: clean archive
focus **6/6**, prepared broad **425/425** across 96 files. Vendored
independent closure oracle and four fixtures byte-match 56bcc825.
Typed/AST structural lowering and neutral local Cap’n test distinguish
same public result with different captures, pre-effect unowned dormant
call denial, and actual retained capture mutation. Independent raw
control: unknown closure slot in dormant conditional rejects reader;
self-recursive call and invocation before declaration reject
restricted frontend profile, not claims about native ECMAScript hoisting.
Logs `~/esm-v5-recovered.xEu01C/local-closure-audit.uHJzSJ/{focus,independent-negative}.log`.
No generalized recursion/escape, registry or API change.

Next independent local branch `codex/factory-closure-independent`,
`725c6601b6571c0b1142dbe864b0be986f2b5c5b` at
`~/esm-v5-recovered.xEu01C/factory-closure-oracle.c1QR6q/prim`.
Test-first module-missing red; Node/Bun **2/2** each, three fixtures with
two native invocations each. One local factory returns literal methods
inc/read sharing one invocation's mutable cell. Two separate factory
calls with same seed 4 leave independently owned cells A=6 and B=4.
All public outputs [6,6,6]/return6; substituted B.read(2) can match
A.read(0) but its receiver and activation/slot evidence differ.
Independent private checker rejects forged identity/alias/foreign read
and leaked write despite same public. Role-level comparison tolerates
alpha rename, but native output alone does not prove allocation identity.
Pin handed to candidate worker. No runtime, host, ambient recursion,
wire or registration edits by audit.

### Exact escaping factory activation audit and next structural seam

Neutral `998c04a1258ef9265c841a2f9ab28717d71cbf81` / RPC
`24614ac5faaf8d1e103791b6edf9e2fa7094b467`: clean archive **11/11**
including older local/owned-finally controls, prepared broad **431/431**,
98 files/87.87s. Vendored independent factory native inputs and oracle
byte-match 725c6601. Each fresh entry run resets relative activation IDs;
the same invocation shares one receiver/cell for inc/read, next factory
invocation has different receiver and fresh cell (6 vs 4 after mutation),
though static source declaration slot alone is the same. Legal same-result
receiver switch changes call owners [1,1,2]→[1,2,2], while treating a
factory function slot as receiver is refused during decode. Relative
labels are not persistent global IDs. No old wire profile/admission
changed; only gated private factory extensions and tests. Logs
`~/esm-v5-recovered.xEu01C/factory-candidate-audit.04ynZz/{focus,independent-controls}.log`
and `~/v6-reverify.3tvC2I/structural-activation-full.log`.

Next structural own-reference slice is preferable to bounded loops now:
reuse existing compositional lexical binder, owned receiver records and
scalar RHS completion to introduce one explicit reference containing
retained base/receiver allocation and bounded scalar property key. Test
LHS evaluated once, Get before RHS, Put on the same reference only after
normal RHS. Wrong equal-valued receiver or reconverted key can preserve
terminal result yet violate the independent transition trace. First
restrict to owned own data and synchronous effects; no general
ToPropertyKey/accessor/prototype or arrays unless separately evidenced.
Loops alternatively require backedge/fuel/abrupt continue-break ownership
in addition, so offer a broader but less direct proof seam. No
implementation in this audit.

### Independent owned-data retained Reference oracle

Local `codex/own-reference-independent`, exact pin
`bbcb0d751f7f1a93f5c17190ddc28ffa58c297fb` at
`~/esm-v5-recovered.xEu01C/own-reference-oracle.BpO6Ek/prim`.
Module-missing test-first red then **4/4 each on Node/Bun**: four exact
native normal/abrupt receiver cases and separate native-only catch probe.
All use own plain data; no accessors/proxy. Key's known return v and
one owned counter update precede Get4. RHS overwrites selected v to9
before returning 2; final selected v6/sum10 distinguishes Get-before-RHS
from incorrect late re-read (v11/sum15). Both receiver choices expose
same [1,10]/return10 while outputs at private cells differ. Abrupt17
never performs compound Put/publication; separate native catch test
observes retained own RHS write9, other4, count1 without implying
portable catch admission. Main native fixture reports no public
observations on throw. Private Reference(base,receiver,key) and ordered
events must be independently derived from candidate evidence; rejecting
same-public wrong receiver, wrong/late Get, duplicate key, forged abrupt
Put is scoped finite evidence. Worker has exact pin. No runtime, main,
registration or authority edits by audit.

### Exact own Reference audit and independent counted-finally oracle

Neutral `f12b85a0661d7fb358169be395968aaa66e66ad5` / RPC
`3ca86a5a5d0c1a973268b3a4404f5d6484be0ae3`: clean archive **11/11**
including earlier activation controls, prepared broad **438/438**, 100
files. Vendored fixtures and relation byte-match bbcb0d75. Exact private
candidate runs one key, retains Reference across Get4/RHS own-store9/Put6;
abrupt performs Get4/RHS store9 but no Put. Additional independent probe
changes to a distinct legitimate RHS receiver: original LHS receiver stays
Get/Put target while RHS's own write affects the other receiver. Same-public
mirror cannot serve as exact byte/receiver evidence. No getter/proxy
substitution, show/hide identity proof, host, or new platform admission.
Logs `~/esm-v5-recovered.xEu01C/own-reference-audit.bqE2KO/{focus,independent-controls}.log`.

Independent next loop oracle local `codex/counted-cleanup-independent`,
`0a39111a005fc5f9c41968d2bad38d3b7154ca7f`, at
`~/esm-v5-recovered.xEu01C/counted-cleanup-oracle.1GzDrY/prim`.
Test-first red then Node/Bun **3/3 each**, six exact native ordinary
for/try/finally fixture controls. Same [3,1]/return3 masks early vs late
continue while both break in iteration 2; exhaustion instead [3,2]/3
with a last update. Body abrupt17 models one cleanup and no increment or
publication, private not attested by native output alone. Checker rejects
same-public foreign cleanup, wrong pending control origin, improper break
increment or missing update after continuation. Worker has pin and agreed
syntax. No region override, labels, async, runtime/API or wire edits.

### Exact structural counted CFG audit; next per-iteration capture oracle
- Independently archived primitives `ff65e1fc44c5025d174fbe8d79647bdce1aed3a3` / RPC `493c068a4f4a9cebc7c81aa4137b74904da4b037`: 5/5 exact focused at `~/esm-v5-recovered.xEu01C/counted-cfg-audit.2DtYXJ/focus.log`; prepared default broad 443/443 (102 files) `~/v6-reverify.3tvC2I/structural-counted-cfg-full.log`. Same outward cleanup count and result do not identify pending continue owner/iteration; forged foreign target refused independently of abrupt branch, approved fixture bytes and public projections agree reference/loopback port, no new production registration/authority. One bounded counted loop with one normal synchronous cleanup, not general loops, source proof, or full parity.
- Separate test-first oracle `b17163cc07b73ff19676ecde7c6e9203bfbb2cb8`, local `~/esm-v5-recovered.xEu01C/iteration-env-oracle.1KiGAp/prim` branch `codex/iteration-env-independent`. Node Bun each 3/3 harness/six authored native invocations. Two escaped arrows observe let [0,1] vs var [2,2]; compensated let and var both [2,2]/4 but captured/read/update ownership differs. Throw before second closure leaves one retained capture and no further advance/publication. Private states are finite role witnesses (not inspected native engine internals); implementation/IR/wire validation separate. Local only.

### Iteration-closure exact audit and TS runtime emit boundary
- Exact archived primitives `f9b6fe03ce8b75f64ea07961edcb0828de9f2b3e` / RPC `4aa84444fbcba4f5781b6171316f435e302b71bb`, independent 7/7 including prior counted CFG, native public oracle and real local port `~/esm-v5-recovered.xEu01C/iteration-env-audit.WJ5XcR/focus.log`. Same-public compensated let and var need distinct closure storage, and forged escaped slot rejects before even the abrupt case. Neither standalone public equivalence nor private bounded structural run proves generic captures or registered authority.
- Structural front-end is pinned TS API parsing .mjs ScriptKind.JS. Tests build strict annotated .mts and compare declaration/type-only emit after compilation in the test, not runtime-bearing TS support in the entry point. Pinned 5.9.3 actual numeric enum emits module var plus immediate function and two ordered writes per member, e.g. Idle=4, Wait=5, Alias=4 yields reverse lookup 4='Alias'. Proposed scoped TS-aware AST lowering of one closed owned integer enum to inert ordered data + controlled forward/reverse reads, with duplicate order and existing bool branch as discriminator; strict native compiler emit is only a trusted authored oracle. Reject application of ambient/const/merge/import/mutation and effectful initialization; no runtime/authority change in this audit.

- Iteration closures exact f9b6fe03/4aa84444 prepared worker broad finished 448/448 (104 files, 88.51s), local `~/v6-reverify.3tvC2I/structural-iteration-closure-full.log`; independent archived focused 7/7 above.
- Independent closed TS numeric-enum oracle exact `26d8e88176f6813917982ef69d0037b890e155ee` in `~/esm-v5-recovered.xEu01C/numeric-enum-oracle.D4ohhw/prim`, `codex/numeric-enum-independent`. Pinned TS5.9.3 strict compile emits both positive authored fixtures, with separate synthetic ambient observation typing not admitted as source; only known emitted artifacts run on bounded Node subprocess. Both harnesses 3/3. Identical forward numbers [4,5] and same public false result 9 conceal distinct reverse owners; true result 17 vs 9 distinguishes order. Unknown member is TS2339, no emitted bytes and no execution. Finite private order model is separate from native public traces and actual portable validation. Local evidence only.

### Numeric enum exact audit; shared frontend next
- Exact primitives `139d78af6a5fd6d8e9716d2e367d1a52f8146c1e` / RPC `d5738372d732879780da422e079ab952c7513ae7`: 7/7 archived focus with previous iteration, Node compiler-output oracle, byte-identical local test port `~/esm-v5-recovered.xEu01C/numeric-enum-audit.s7ztDd/focus.log`. The supported TS AST lane is real, bounded and does not run TS emit; it parses module-local ordered enum rows and a typed entry, reconstructs an annotation-free JS signature around original body, then calls shared lexical compiler. This is not a general TS checker/emitter. Broad log still pending at audit. No production admission or native arbitrary source.
- Consolidation target: parse source once and feed a common bound declaration/body representation into lexical control, owner-aware expressions, ordered enum rows, and collection of authorized effects, rather than enabling syntax by mutually exclusive ad hoc flags. Enum still explicitly cannot compose with local closures, counted control, imports or async. First held anti-template composition: renamed/reordered numeric enum plus an extra unseen member and local closure that reads it, equal outward scalar concealing different reverse owner; dormant unknown access rejected before any observe. Bound proof obligation over supported AST only: enum order yields equal forward/reverse abstract store; lexical reads resolve same declaration owner; application preserves completion and authorized event sequence. Transport byte equality and local replay are separate. Next genuinely TS runtime syntax: base-class scalar parameter property before constructor body (pinned TS 5.9.3 target/config); no inheritance, decorators, accessors or arbitrary emit execution. Prefer common owned field initialization semantics over one-off fixture execution.

- Enum exact 139d78af/d5738372 prepared broad finished 453/453, 106 files, 89.29s (`~/v6-reverify.3tvC2I/structural-ts-enum-full.log`).
- Independent enum/closure composition oracle `039134bdf0111d395144e29de94f60710ce9fc28`, `~/esm-v5-recovered.xEu01C/enum-closure-oracle.dy29Bd/prim` branch `codex/enum-closure-independent`. TS5.9.3 strict static emit of original/reordered/alpha-renamed + Unused=20 three authored positives, six controlled Node native observations, both harnesses 3/3. Forward [4,5] and false 9 are unchanged, true 17 vs 9 and private reverse Alias vs Idle distinguish order; closure captures outer scalar only when it reads. Dormant unknown helper member gives TS2339 with no emit/execution. Separate finite check over 56 present-key/slot/flag combinations compares forward-write fold against direct last occurrence (32 first-wins counterexamples; 28 equal-valued wrong-owner ambiguities). This is bounded model evidence, not kernel proof, candidate/wire evidence, or a runtime authority change.

### Exact enum/closure source-to-port audit
- Primitives `ed13c3b8031f99838fca879d427dd40a390ab755` / RPC `84520b889e4136636e09a284d030a31a5865038b`, independent archive `~/esm-v5-recovered.xEu01C/enum-closure-audit.wvzom2`: 4/4 portable and local-port enum/default/closure checks, 3/3 native oracle. Cross-loaded prior exact d5738372 versus current default binder; original and reordered enum each 495 bytes unchanged, independently compared in bytes.log. Authored .mts parsed once as TS; original function AST passed to shared lexical binder (not emitter, signature splicing, or JS text parse). Validation checks dormant unknown source and wrong owner in skipped path; correct equal-valued shadow alternate remains distinct and fails independent provenance, not scalar. Broad still running at audit. No production registration or theorem.
- Next candidate bounded TS parameter-property oracle only: one closed base class, explicit TS5.9.3 ES2022 and useDefineForClassFields=true, one numeric property parameter and authored constructor read/write with optional abrupt completion, exact own-field initialization/parameter write/body order. Keep receiver identity/private journal distinct from output, use trusted authored emitted-shape control, and model no inheritance/proxy/accessor/decorators or arbitrary host. Existing TS AST dispatch and shared owned-field receiver semantics should be reused; no worktree edits for this planning.

- Exact ed13c3b8/84520b88 prepared enum/closure broad finished 458/458 (108 files; 90.92s) `~/v6-reverify.3tvC2I/structural-ts-enum-closure-full.log`.
- Independent parameter-property oracle `0058bcc0359812891ea004b3722ee114f61d1b1e` (branch `codex/parameter-property-independent`, `~/esm-v5-recovered.xEu01C/parameter-property-oracle.fFaQdR/prim`), 2/2 Node and Bun harnesses. Pinned strict TS5.9.3 ES2022 useDefineForClassFields=true checks emitted own declaration then compiler parameter assignment then authored check. Known emitted positives only, four bounded native Node observations. Equal normal [5]/5 distinguishes observe/return receiver roles; second ctor abrupt retains first private completion, throws17 before observer. Plain parameter without property rejected by TS2339 without emit/native execution. Finite per-path private roles are separate from native emit order and candidate runtime/byte conformance. Local only.

### Exact TypeScript parameter-property audit
- Primitives `3d75f733eb3aa038ff5b7d67e36920ccfe615e87` / RPC `72284f4a0b109230305157d3169723567d9a9fe2`: independent archives 11/11 including exact native/port, prior enum+closure, and prior own property reference `~/esm-v5-recovered.xEu01C/parameter-property-audit.Gz4L71/focus.log`; prepared broad 464/464 (110 files, 89.62s) `~/v6-reverify.3tvC2I/structural-ts-constructor-property-full.log`. Original .mts AST feeds shared entry binder; closed typed source checks aren't a full TS checker. Native pinned JS artifact proves emit construction chronology for authored cases; pure private role oracle distinguishes declaration, parameter init, authored read/write, two same-value receiver IDs and second-constructor failure. Runtime journal independently matches fixture and local exact bytes; no generic class semantics or registered production authority.
- Next strategic seam recommended: actual typed ESM enum ownership across static named import into an entry closure; two provider enum declarations share equal rows and outward traces while import aliases select different actual declaration origin. Rename alpha aliases; reorder only one enum to check its effect is not shared; negative missing export (link) and dormant unsupported member (typed source) both prepublication. Use existing closed ESM resolver and actual owner-bound runtime slot, not marker-only linker sidecar. Private byte/provenance relation separate from native output, general module and host authority unchanged.

- Independent typed ESM enum import oracle `cd52a1ae61f4f2d86b6155d4156e0c7b4f8a152e`, `~/esm-v5-recovered.xEu01C/esm-enum-oracle.FfN912/prim`, branch `codex/esm-enum-independent`. Three authored two-module positive graphs, pinned TS5.9.3 strict NodeNext/ES2022 exact .mts → .mjs with separate synthetic observe declaration; six bounded native Node invocations; both harnesses 3/3. Primary and Twin truly equal literal rows and equal public observations/completions; only the imported name changes, and forged substitution of private owner alone fails witness. Reorder only Twin gives changed reverse owner/true result. Missing named export TS2305 and dormant unknown member TS2339 both suppress emit and are never run. Independent private role mapping is separate from native public projection, actual decoder/runtime owner proof, and admission.

### Exact linked TypeScript enum audit and translation validation next
- Primitives `bae63af91e6c830f12351e40693ac0fe4f3911dc` / RPC `c00857a010362979eff07bda57cc0aba3af45316`: archived 7/7 incl previous enum closure/natural native oracle and exact port, `~/esm-v5-recovered.xEu01C/esm-enum-audit.PRBNUa/focus.log`; prepared 469/469 (112 files; 90.32s) `~/v6-reverify.3tvC2I/structural-ts-linked-enum-full.log`. Earlier linker supplies declaration-only marker graph with checked declared-route bijection. Separate actual typed enum tables operate at runtime via captured imported slot and retain real owner; this is not a general ESM evaluator or authorization evidence.
- Recommended optional translation validation independently reconstructs bounded TS source graph/link/binding/ordered rows and compares exact decoded IR/sites/bytes. TS parser may be common trusted base; no reuse of candidate lowering/binder; both branches and owned observations checked. Held positives require alpha rename/additional unused rows to remain accepted without fixture matching. Negative controls same-public wrong import/capture, alternate whole valid plan attached to wrong source, unchanged winner with row chronology swapped, dormant branch rewrite and canonical byte mismatch. Establish executable relation and test separately from proof kernel, native harness or admission.

### Independent held translation-validation corpus
- Linked enum checker RPC `5ec9c40b3c3c4aae3c8756e03cab2e42aaf7077f` + primitives bae63af9; independent test-only commit `7999cef32d73c3e47e68c79256905f8d938d72f3`, `~/esm-v5-recovered.xEu01C/esm-certificate-audit.uwhPML/rpc`, branch `codex/enum-certificate-independent`. Combined original 3 and held 4 focused all green. Lawful alias/helper/locals alpha rename + unused provider row; source-map key insertion order neutral vs real provider declaration and serialized attach order; both flags equal with valid dormant 17+0 vs 0+17 but bytes cannot cross; alternate equal owner cannot cross. Trivia-only fresh source can validate same semantic bytes, but produces a new source digest, and duplicate JSON field rejected. No presumed revision authorization or proof-kernel claim. Checker imports TS parser/checker and standard byte/digest helpers, not candidate compiler/linker/runtime; source graph and plan comparison independent, effects only in explicitly allowed existing fixture runner. Local only.

- Exact checker 5ec9c40b / bae63af9 prepared broad result 472/472 across 113 files (91.25s) `~/v6-reverify.3tvC2I/structural-linked-enum-certificate-full.log`; held audit separate.
- Independent source observable-boundary semantics `875b4cfd4d40e2d77f47569bc3981f8fdaef6cdb` in `~/esm-v5-recovered.xEu01C/esm-source-steps.WcjjJZ/rpc`, branch `codex/esm-source-steps-independent`. Raw authored original typed AST from TS parser, no translation/cert/IR/runtime imports; stores two separate enum tables, models ordered early declaration link, actual forward/reverse writes and reads, lexical scope/capture, branch, fixture observe, and return in paused event steps. Node and Bun each 3/3; six authored inputs compared to independent public/owner expectation; swaps of practical same-result write/read/observe chronology and equally-valued owner refused. Only observed source event boundaries, not general internal small-step JS or static admission. Neutral/Cap’n event adapter separate; logical pre-init link phase is not runtime post-init publication. No kernel proof or authority.
- Source boundary successor `3de000fc84d80580c6777d1e723201a32908e8d2` explicitly yields enum tag equality and tests absence on untaken path, for exact shared adapter chronology. Both local harnesses 3/3.

### Exact run evidence audit; realistic local mechanization
- RPC `9145c4d262ed3e27a48fa6b078fe06620abf0d79` + primitives `bae63af91e6c830f12351e40693ac0fe4f3911dc`: exact archive 9/9 `~/esm-v5-recovered.xEu01C/enum-evidence-audit.0cVEsb/focus.log`. The two oracle files cmp-identical to independent 3de000fc. Local port sends exact program bytes and receives complete raw private result from the server; the client does not invent the private sidecar from public output. Both local and port views use the same neutral runtime; independence here is the separately authored original-source oracle and checker, not a second runtime. The envelope digest is repaired by recomputation for negative controls, not trusted run-origin attestation. The adapter labels observed slot/owner IDs using checked AST/IR alignment; deliberately elides source-only binds/closure, same-owner reads and branch offsets, and checks pre-init link vs post-init import phase independently. Same-public wrong owner/flag, reordered observation, early import publication, bad terminal and stale trivia source denied. Not full execution equivalence or authority; broad log still running when independent audit completed.
- Existing local Node/Bun/Python support a bounded exhaustive transition check, not Lean/Coq/SMT (none found). Use an explicit finite state relation with declaration link, ordered row folds for two 2–3-row tables over finite literals, selected owner/import publication, closure activation/capture/flag, authorized effects, and terminal. Enumerate reachable states and compare independently implemented candidate step relation for the finite model (including branch obligations/incorrect chronology foils), with a count and shortest witness on failure. No claim outside bounded states or that the runtime implements unobserved transitions. Reuse current semantic evidence rather than adding a sequence of new fixtures.

- Exact linked enum run-evidence pair 9145c4d/bae63af9 prepared broad finished 478/478, 115 files, 92.79s (`~/v6-reverify.3tvC2I/structural-linked-enum-run-evidence-full.log`).
- Independent finite relation/checker `64e7203b8d4b50f353f554d669e7fe8ab00e8d27` in `~/esm-v5-recovered.xEu01C/linked-enum-finite.PsIa4h/rpc`, isolated branch `codex/linked-enum-finite-independent`. No producer, source checker, evaluator, or wire imports. Two ordered declarations each three explicit named rows Idle/Wait/Alias, member values in {0,1}, either imported owner, capture of either equal-valued lexical owner, Boolean flag. Declarative predecessor/last-occurrence and lexical/effect event derivation compared with independent persistent finite phase/store transition model. Node/Bun 2/2 each. Exhausted 512 scenarios, 13,440 labelled transitions, 512 terminals, 128 override returns, 384 captures and 1,024 observations; first-counterexample controls first-wins, alternate binding, same-valued alternate capture, early entry read. Exact finite model correspondence only: no generated AST/decoder/runtime in this checker, no proof kernel/general JS or authority. Worker has exported domain/events to compare selected/exhaustive actual paths separately.

### Exact finite actual-compiler observation audit
- RPC `e249ffd613d127632116396e1c4ef4fbf7091c81` / P `bae63af91e6c830f12351e40693ac0fe4f3911dc` exact 3/3 archived `~/esm-v5-recovered.xEu01C/enum-finite-audit.T48uTy/focus.log`; broad prepared 481/481 (117 files, 101.51s). Independent model prefix byte-identical to 64e7203; producer copy only appended observation wrapper. 256 unique source shapes (8x8 row-value vectors × two declared import owners × two lexical captures), 512 neutral calls, 13,696 raw events, 12,928 coalesced runtime labels, 512 separate static resolution labels, 13,440 checks against pre/post model states at each edge, 1,233 distinct projected prestate JSON encodings. Exactly 8 representative local Cap’n runs/214 raw, not entire corpus over wire. Real labels reconstructed from traces and source/decoded-plan-certified identities; projected pre/post are folds, not runtime-state snapshot, complete step simulation or proof. No runtime modifications.
- Scale via one symbolic, Lean-ready invariant for arbitrary finite lists of explicit (Name,Key) under DecidableEq Key: lookup k after foldl overwrite initial rows equals lastMatching k rows orElse initial k. Snoc-induction step splits appended key equal/not-equal to k, preserving initial maps in miss case. Product/select-owner corollary can follow; not a TS semantics theorem. Available local Node/Python can check a separate equational proof certificate with fixed grammar, nil/append obligations, scoped symbolic equality split and whitelisted rewrite+IH, validating exact theorem AST and both branches without enumerating key or list values. Existing bounded compiler evidence remains independent; no Lean installation/kernel claim.

- Independent symbolic theorem pressure tests `0864a273336ea11325acf9af9d7957c90f662fab`, branch `codex/enum-proof-held-independent`, `~/esm-v5-recovered.xEu01C/enum-proof-held.HvmUZu/rpc`. Authored correct typed theorem/proof-shaped object and 13 isolated malformed objects: nil borrowing hit, equality branch using miss, closed-sibling assumption, missing/replaced fallback, omitted miss branch, grown/wrong-subterm IH and invalid rewrite path. Separate unrun Lean-ready `LinkedEnumLastWriteCandidate.lean` formulates generic list fold vs right-priority last selection, arbitrary initial map, DecidableEq and generalized initial in structural list induction. No Lean process or kernel claim. Both local shape/sanity harnesses 2/2; exact standalone checker adapter added, pending precise candidate pin (no negative verifier pass asserted yet).
- Exact independent adapter successor `dae85c079f8c88485c06feaf28af867c6c625150`; isolated checker snapshot SHA-256 `2961dec6574945bbbf5d2456cd5615c6d48f4cd115a937caf0c98be431dd035e` (implementation worker's uncommitted source copied read-only). Both harnesses 3/3: correct complete inductive object accepted, all 13 malformed candidates refused. Snapshot not yet asserted equal to candidate commit; Lean theorem remains unrun.

### Exact symbolic last-write checker audit
- RPC `6c91b7e3ed41b70be6de05f5ed4be99f79adeb81` / P `bae63af91e6c830f12351e40693ac0fe4f3911dc`, exact checker SHA-256 `2961dec6574945bbbf5d2456cd5615c6d48f4cd115a937caf0c98be431dd035e` same as prior snapshot. Exact archived 4/4 (nil, scoped snoc eq/ne nine rewrites total, malformed proof controls, exact bounded runtime bridge); independent held Node/Bun each 3/3 refute all 13 invalid objects, `~/esm-v5-recovered.xEu01C/enum-proof-final-audit.hdKVTE`. Bounded compatible model bridges 8 actual selected plans, 48 ordered reverse writes, 24 duplicate overwrites, 8 selected lookups; initial fallback holds in symbolic abstract model only, no actual runtime absent-key support claim. Kernel unavailable, equations/induction correctness trusted model/JS checker scope. Broad still in flight at audit.
- Small symbolic extension: prove `Seen(owner,slot,lookup(owner,key),read(env,slot))` equality by four explicit congruence premises. Owner and slot are independent opaque symbols checked reflexively, not inferred from scalar equality. Keyed LastWrite must instantiate on the selected owner's table, and capture equality relates read of the exact same immutable slot in equal projected environments. Proposed independent negatives substitute equal contents from another owner, equal scalar from another slot, or eliminate identity premises in favor of scalar equality; any of these can preserve value/output but must fail tagged tuple equality. No alias/general closure/TypeScript/wire theorem.

- Prepared broad symbolic last-write RPC 6c91b7e3 / P bae63af9 completed 487/487 (119 files; 102.09s), `~/v6-reverify.3tvC2I/structural-linked-enum-last-write-proof-full.log`.
- Tagged symbolic congruence held corpus `751ee014d7540f97d8fef542d19b675a96ef4672`, branch `codex/enum-congruence-held-independent`, `~/esm-v5-recovered.xEu01C/enum-congruence-held.ZtuGbA/rpc`: independently authored exact theorem and two-step proof object, plus 14 distinct wrong identities, typed table/capture premise defects, misplaced/reduced equations and authority claims; concrete equal-payload countermodel and corpus shape sanity 2/2 on both local harnesses. Optional external checker adapter additionally tests two valid rewrite orders and nonauthority. Exact checker outcome pending pin at this checkpoint. This is local symbolic checker evidence, not runtime equivalence, proof kernel or authorization.
- Independent exact tagged checker read-only snapshot SHA-256 `7ffc3e7d2538ae44919920cc2cb122d9badde002ace6413272da9ab6d7ed28de` atop frozen 6c91b7e imported checker/fixture; both harnesses 3/3, accepting both legitimate rewrite orders with authority false and rejecting all 14 malformed theorem/proof objects. Snapshot not yet a final worker commit; logs `~/esm-v5-recovered.xEu01C/enum-congruence-held.ZtuGbA/{node,bun}-snapshot.log`. No runtime or kernel claim.

### Exact tagged symbolic audit and common job architecture target
- RPC `4d6b1cd23ac4e497a447262af8e22a6405007c93` / P bae63af91e6c exact archive 7/7 old last-write, new tagged typed congruence and bounded actual bridge; independent held Node/Bun each 3/3. Checker SHA-256 `7ffc3e7d2538ae44919920cc2cb122d9badde002ace6413272da9ab6d7ed28de` matches independently reviewed snapshot. Both legitimate equation orders accepted, 14 held malformed objects refused. Logs `~/esm-v5-recovered.xEu01C/enum-tagged-final-audit.S00LsE/{exact,held-node,held-bun}.log`. Bound procedure remains symbolic model/JS rule checker with receiver equality premise, not kernel verification, runtime parity or authority. No runtime edits. Broad still running at exact audit.
- Proposed architecture target: shared neutral owned-job/continuation kernel consumed by actual ESM TLA and lexical-await paths, not another dedicated carrier. Existing structural TLA hardcodes provider/sibling delivery and runs synchronous lexical entry; intrinsic TLA and owned-resume each have local FIFO, while pure scalar reaction helper/forward adapter do not share lifecycle. Extract shared queue/typed receipt identity (domain, owner/frame, occurrence site, job kind)/validation and bounded delivery; retain module prerequisite and runtime frame settlement policies in their respective consumers. Held ESM provider then lexical owned await use equal fulfillment scalars, with gated entry and unaffected sibling; old provider receipt cannot release lexical job or consume the real receipt. Provider rejection blocks lexical entirely; lexical rejection preserves settled provider. No generalized Promise job parity, new externally accepted capabilities, native dynamic code, host scheduling, external durability, or protocol changes.

- Exact tagged proof 4d6b1cd/bae63af9 prepared broad completed 492/492 (121 files, 101.28s) `~/v6-reverify.3tvC2I/structural-linked-enum-tagged-proof-full.log`.
- Shared ESM + lexical job independent exact `8efb392b9c8a14393dbc32853ebba3645685fc1a` in `~/esm-v5-recovered.xEu01C/shared-job-oracle.arLyrj/rpc`, branch `codex/shared-job-independent`. Authored three-module native graph with top-level provider pulse, independently runnable sibling, then owned method pulse before entry publishes. Exact Node held paths within both harnesses 4/4 (three native executions), success [1,13], both rejection [1]/17 but earlier failure never starts method and later failure preserves settled provider. Both pulses fulfill 0; native uses ordinal Promise gates, no private token emulation. Independent transition model holds one queued controlled pulse or caller job and compares phase/owner/occurrence, rejected stale/synthetic receipts preserve method pending, distinct caller turn withholds publication/rejection after method settles. No shared runtime changes, general FIFO/job coverage or public authority.

### Exact shared local FIFO audit
- P `78f2034a8fcc795e0577fc9fda21699306f23959` / RPC `431e33e2cba287b47d255e29dad80b7d93d65690`: independent archives 10/10 composed+legacy native and local Cap’n, separate queue 1/1; prepared 499/499 (124 files, 101.29s), `~/esm-v5-recovered.xEu01C/shared-fifo-audit.uq2iGD/focus.log` and `~/v6-reverify.3tvC2I/structural-shared-job-full.log`. New composition passes one instance of neutral createLocalDeliveryQueue to TLA and owned method; legacy uses same implementation under domain-specific wrappers. Prior TLA/1 emitted bytes compared against previous compiler, lexical old profiles retain artifact/API. Queue matches structured correlation (exact job triple and deep-equal receipt) and is not unforgeable token/auth; shape-identical currently matching receipt can correlate, while wrong owner/spent provider replay preserves actual lexical wait, including port. Independent model is stricter with process-local reference identity; comparison claims only tested replay/cross-domain denies. Scope bounded resident memory/FIFO/caller turn, not broad Promise fairness or durability.

- Independent two-waiter oracle `1cf0b1a5247da047d9646399a3b92d3a9cb135d3`, `~/esm-v5-recovered.xEu01C/two-waiter-oracle.42rGM4/rpc` branch `codex/two-waiter-independent`. Both harnesses 3/3, including three fixed authored Node native paths: genuinely both methods started before either completion, no first-result publication in both orders and right-first fulfill then left reject, [1,26] or [1]/17. Native driver never intentionally raises unhandled premature right rejection, does not observe private jobs/receipts. Separate bounded model opens both owners, queues settled deliveries before drain, takes them FIFO, appends joins behind queued valid lexical work, preserves source left-then-right await order, retains early right rejection/model state and right work still advances when left rejects. Same outward equal results conceal opposite lexical completion order. No arbitrary Promise/event-loop fairness claim or runtime edits.

### Exact two pending lexical waiters and next module frontier
- Primitives `a43aab67d6d420d3e83b02ea63bfab4f55234e59` / RPC `2038678c8c25c4fbc2b56433caa9bad11add46e2` independent archived 8/8, `~/esm-v5-recovered.xEu01C/two-waiter-audit.pVzVw8/focus.log`. Actual waiting sites both appear before delivery; opposite supply-order runs have equal public result but raw ready take order differs. Native only checks both methods begin and no early publication; independent model checks domain-ready order, with actual internal caller-resume represented as explicit stutter in trace alignment. Provider reject creates no lane; right rejection can wait for left source await; left rejects without terminating right pending/ready work. Exact structured correlation, not auth/opaque token guarantee. Legacy shared/TLA carrier compatibility assertions persist. Broad still running as observed.
- Proposed next integration rather than another static profile: bounded authored literal dynamic imports issued from two lexical owners into the same neutral FIFO; prior deferred adapter/code has contract for module request/init/settlement/cache, but runs separate createLinkedModuleStepper. Share module-ready job/custody and lifecycle with actual lexical owner continuations, not replay-only substitution. Two initiators request same held leaf before eval; distinct continuation requests, module initializes once, shares namespace, no early read/publish. Distinct equal-valued leaf URL comparator refutes dedup by payload; pre-queued independent job precedes import completion fanout. Local allowlisted literal graph only; no resolver, dynamic network, namespace mutation, generalized cycles, host effects, authority or protocol expansion.

- Exact two lexical waiter composition a43aab67/2038678c prepared broad 504/504 (126 files; 102.69s) `~/v6-reverify.3tvC2I/structural-two-waiter-full.log`.
- Independent literal dynamic-module queue oracle `eded986925ad5c58c5639512748b2d596624c43b`, `~/esm-v5-recovered.xEu01C/dynamic-job-oracle.QUzS9z/rpc` branch `codex/dynamic-job-independent`. Node/Bun harnesses both 4/4, two held actual Node native positives. Static side observes 1; one held evaluation for duplicate requests, two equal-valued held evaluations for distinct URLs; no early publication, scalar sum 12 in both but real namespace equality true/false. Native uses ordinary no-arg ordinal Promise gates and does not observe private request or queue identity. Separate bounded model checks two owner-specific request occurrences, one cache identity per URL, separate import delivery/resume, ordered joins, wrong URL/replay rejection, prequeued side work before continuation fanout, one shared failed evaluation rejecting both requests without publishing. No native negative to avoid host unhandled-rejection side effect. Local model only; no general scheduler or production changes.

### Exact dynamic shared local FIFO and cache next
- P `0b7eb7438000bd76f27a730160702f2a39b05ff0` / RPC `bb1eeb3d1e3252b64359603b808987bbbc5c999d` independent archived 18/18 including old deferred adapter and old two-waiter, `~/esm-v5-recovered.xEu01C/dynamic-fifo-audit.sQgrDy/focus.log`. Authored fixtures/source oracle exact cmp to eded9869. Shared queue, extracted scalar steps, and reservation/result cache helpers; earlier files do change to share mechanisms, exact historical conformance evidence remains green. Actual runtime creates one frozen null-prototype DATA namespace object per successful URL evaluation; each import-complete reads the actual reference from same terminal cache and compare by identity, while projected label is separate. Immutable scalar only, not live binding/full namespace exotic semantics; local receipt not auth. Broad still in progress at audit.
- Next minimal extension: late literal import of already completed or rejected module PLUS real live export cell read by stable namespace. Controlled known module-owned write after nsA acquires => earlier and later nsB handles report changed value via same underlying cell and namespace identity; unrelated equal-valued URL retains its cell. Rejected repeat uses same cached rejection without module reevaluation, but distinct per-owner completion. No ambient host/source, caller-defined mutations or resolver; prefer existing owner-local write mechanics, ordinary JS authored oracle only if exact lowering matches. Static/dynamic common owner resolution can follow once cache/cell seam is validated.

- Exact dynamic shared FIFO 0b7eb743/bb1eeb3d prepared full 511/511 (128 files, 103.49s) `~/v6-reverify.3tvC2I/structural-dynamic-job-full.log`.
- Independent live-cache authored fixtures/model `5108fa6d2ee3056f8c82b12853f624d091f89d71`, `~/esm-v5-recovered.xEu01C/live-cache-oracle.fLW9vE/rpc`, branch `codex/live-cache-independent`. Both harnesses 3/3; four controlled Node executions (shared, distinct, distinct but equal final scalar, shared rejection retry) with explicit module-owned set(9), stable namespace and earlier/later live reads, equal data under different namespace objects, held publication, no reevaluation on cached reject. Optional equal-value twin is native falsifier, not required candidate grammar. Pure independent private model retains request ordinal/owner, terminal cached delivery vs eval, guarded module-owned write and same underlying live cell, wrong-owner mutation refused without change; rejected late request distinct delivery but same scalar/no live namespace. Native catch count and private receipt not inferred from raw traces. No runtime/perms changes.

### Exact late live namespace cache and canonical route next
- P `e160b2e9b0c327010603ce7e9c4af45fc394a619` / RPC `33212ed06cea43c39f229037d5c59e18cafdb184` independent archived 9/9 including previous /1 dynamic queue native/port and old exact authored bytes, `~/esm-v5-recovered.xEu01C/live-cache-audit.6WuLdF/focus.log`. Cached /2 namespace frozen getter dereferences actual owner scalar cell on same settled module machine; bounded setter routes via exact URL+field and writes once; early/late read same value and same namespace (or separate URL nonidentity with equal projected values), cached rejection distinct receipt and observed private catch phases with zero reevaluation/publication. Not full exotic namespace semantics/authority. Broad still running at archive audit.
- Next strategic route seam: actual static named import alias and literal dynamic import over same canonical module URL share one lifecycle reservation and scalar module machine/cell. Link declaring cell via verified canonical graph, reserve static evaluation in shared scheduler/cache before start. Test alias6/namespace6, owned setter9, both9; only one init, one pulse, later fresh dynamic cache delivery, same physical defining cell in private reads. Equal-valued sibling is a held wrong-route foil even if scalar observations agree; source/route substitution must fail owner evidence. Reuse shared cell/readOwned, not static copied values or namespace snapshots/marker identity. Direct named and literal routes only; no external resolver, host effect, SCC/TDZ parity, authority or public API.

- Exact late live-cache /2 e160b2e9/33212ed prepared broad 517/517 (130 files; 103.30s) `~/v6-reverify.3tvC2I/structural-live-cache-full.log`.
- Independent static/dynamic common-owner oracle `a4ac7d3a7cd859d18108cf4bbb3dbcbc79a2e8bd`, `~/esm-v5-recovered.xEu01C/common-route-oracle.5Mo4Oj/rpc`, branch `codex/common-route-independent`. Both harnesses 3/3, with three controlled Node native runs. Static alias then literal namespace over same actual module: one held evaluation (one pulse), both reads 6→9 after owner-local setter, [1,2,6,6,9,9]/18. Swapping both source routes to different valid defining URL yields exact same observable result; inactive peer starts9 if wrongly loaded, must not run. Independent projection names defining cell on init/read/write/cache delivery, forbids wrong owner/access-before-delivery, refuses alternate same-public owner witness. Static rejection [1,2]/17 creates zero dynamic requests/no init or publication. Private cell provenance not inferred from native output; no runtime/authority changes.

### Exact common module route and descriptor frontier
- P `8309f2a9517cbfedce07ec1de16cb4172b8d72cb` / RPC `703ef36b93f89581b2a8a7867c95bc35a3ed1b5d` archived independent actual3/3 plus prior/native9/9, `~/esm-v5-recovered.xEu01C/common-route-audit.u4fqHt/{common,focus}.log`. Static alias and dynamic cached namespace read same defining module machine cell, source setter changes both, sole held module evaluation, wrong partial routes/admission and same-output false owner rejected, static failure prevents entry/cache delivery. Old /1-/2 bytes asserted. Broad still in flight when audited. No generic module/runtime parity.
- Highest-value next integration: replace ad hoc owned structural scalar direct write with shared neutral own-data descriptor Get/Set/Define mechanism. Historical `owned-data-descriptor.mjs::validateAndApplyOwnedDataDescriptor` consumes normalized records, preserving absent vs explicit undefined; lexical `reference-get/put` currently uses direct record slot. Held bounded falsifier resolves exactly one compound reference, reads writable v=4, RHS effects first and optionally locks the same own descriptor (Reflect.defineProperty with normalized writable:false), gives 2; successful Put6 vs post-RHS refused Put/strict throw must use current descriptor, not snapshot captured by Get. Include unrelated equal-valued receiver, same public controls or catch projection, show failed Put doesn't undo RHS. Scoped own data descriptors only, missing owner/shape denied before effects, no inherited property/getter/proxy/general reflection/coercion, authority or runtime edits in this audit.

- Exact common static/dynamic route 8309f2a/703ef36 prepared full 523/523 (132 files; 105.22s) `~/v6-reverify.3tvC2I/structural-shared-module-full.log`.
- Independent normalized own-data descriptor/compound Put oracle `a513f7b899bb69f5fca84b81944852641d1e5d78`, `~/esm-v5-recovered.xEu01C/descriptor-put-oracle.CtPgGu/rpc`, branch `codex/descriptor-put-independent`. Both harnesses 3/3 including five trusted fixed Node native executions. Left/right mirrored selected receiver same public unlock [1,10]/10, or lock []/native TypeError, private reference/owner differs. Get sees4, RHS side effect once then Reflect defines selected own descriptor non-writable, strict Put of6 refuses without undo or publication. Native-only try/catch snapshot verifies effects/key count1, left/right values4 and selected writability false after abrupt path; no attempt to read inaccessible internal runtime events. Independent pure projection detects dropped RHS or mirror owner. No runtime edits, arbitrary property/proxy/accessor semantics, or authority.

### Exact owned descriptor/reference composition
- P `667081b2d25681f3cee6a792bb4b45adab03bc90` / RPC `a2adbd64d737cfc1a4072ab0c3842dc8ca24e8ca`: archived 13/13 (descriptor/reference legacy, actual typed/source/port, independent native). Logs `~/esm-v5-recovered.xEu01C/descriptor-kernel-audit.Epci9J/focus.log` plus actual `structural-reference-descriptor.test.mjs` 4/4. Portable runner imports no transport; local fixture closes over trusted ownedDataSemantics adapter, only exact bytes/flag accepted over private port, no function/adapter selection in plan bytes. Both branches decoder-walked: dormant forged foreign field preflight denies before instrumented adapter invocation. Reflect lexical shadow denied. Post-RHS descriptor checked on Put, typed categorical strict failure preserves earlier effects. No generic Reflect or runtime authority; broad still pending at audit.
- Suggested next mechanism: one-hop ordinary data prototype holder vs distinct Receiver with shared owned descriptor table. Same captured receiver and resolved key, inherited Get finds holder; writable inherited data Set defines/updates Receiver-own field, keeping holder untouched. RHS locks holder or creates nonwritable Receiver own descriptor, so late Put denies without undoing RHS. Equal public mirrored receiver/holder or own-result control must still differ on held identity. Bounded private owned prototype only, no generic host/proxy/accessors/dynamic chains or capabilities; no code started in this audit.

- Exact shared own descriptor cut 667081b2/a2adbd64 prepared full 531/531 (134 files; 103.92s) `~/v6-reverify.3tvC2I/structural-reference-descriptor-full.log`.
- Independent one-hop inherited Put oracle `f0396fd59b304f6a082148ebf2e35cd013f4df27`, branch `codex/inherited-put-independent`, `~/esm-v5-recovered.xEu01C/inherited-put-oracle.aaKzSP/rpc`. Both Node/Bun harnesses 4/4, six fixed Node subprocesses and nine native fixture executions incl one catch and four native-only mirrored receiver controls. Original fixture own/inherited same public success [1,10]/10, final values same, but actual model holder vs Receiver differs and write creates own descriptor only for inherited path. Guarded RHS locks base after Get; inherited Put refuses TypeError, no own write/publication and retains touches1/base4, while receiver-own writable foil correctly succeeds despite base lock. Native catch proves retained data; private distinct identity comes from separate pure model, not native internals. Mirrored receiver control clearly native-only, not expanded candidate grammar. No runtime/API authority.

### Exact inherited ordinary data and independent accessor next
- P `610aeff5d557917ef3ea160eda8ed69a451d5f7d` / RPC `26a1eb3946ea9b4b83d8a13e0eda89cb7870706e` independent archive focused 18/18 `~/esm-v5-recovered.xEu01C/inherited-final-audit.6HSbgF/focus.log`; prepared full 539/539 (136 files; 104.82s) `~/v6-reverify.3tvC2I/structural-inherited-reference-full.log`. Existing owned descriptor kernel distinct holder/Receiver controls, validates one earlier own-data lexical prototype, exact held key and Receiver; post-RHS current writable holder and own receiver descriptor distinguish creation on Receiver vs strict refused inherited lock. No inherited writes to holder; own writable foil succeeds despite same base lock. Previous /1-/2 vectors exact, TS overlay labeled, exact private Cap’n loopback only, no capabilities.
- Independent one-hop accessor proposal/authoring `fccc477e9a76fb4c232c7bbab220d65df62d5efb`, branch `codex/accessor-receiver-independent`, `~/esm-v5-recovered.xEu01C/accessor-receiver-oracle.VVmqry/rpc`. Exact authored paired/getter-only sources use fixed lexical base accessor v and Receiver-owned count; successful Get treats this as receiver, one RHS increments touches, setter writes only count4→6 and never introduces own v or holder data. Getter flag throws numeric17 before RHS/Set; missing setter on false raises strict TypeError after preserved RHS. Model explicitly encodes holder/Receiver private events and refuses spoofed holder-as-receiver despite same terminal. Both harnesses 3/3 with six trusted native Node executions, catch-only controls observe touches0/1 and descriptor stability. No general accessor host callable, runtime edit, proof or authority.

### Exact accessor Receiver and structural translation relation frontier
- P `44537b94d4377d4421c2a650afa7fb397d0dbcc7` / RPC `1f8fd2bab3f134ac2b8350a16f5565a9e18caf32` independent archive 17/17 including old own/inherited and independent native/accessor source, `~/esm-v5-recovered.xEu01C/accessor-final-audit.scMb9D/focus.log`. One lexical own accessor descriptor on one-hop holder, original accessor AST bodies execute in lexical interpreter with separate explicit Receiver/capture environment; no supplied host functions. Getter abrupt before RHS, missing Setter strict TypeError after RHS, paired Setter writes Receiver state only/no accessor-key field. Prior /1-/3 exact bytes asserted, candidate TS type overlay clearly separate. Broad in progress at audit; no runtime edits.
- Anti-churn priority: independently validate one compound Reference family (/1..4) at actual source→bound AST sites/canonical decoded IR/bytes, then compare actual raw traces to a separately replayable effect/descriptor relation. Record Ref=(receiver identity,key), Get-holder and Put-holder separately; both arms validated including dormant accesses, post-RHS heap relookup required. Minimal semantic statement: abrupt Get precludes RHS and Put; otherwise one RHS; abrupt RHS precludes Put; normal RHS means same Ref + current store for Put, so Setter gets original Receiver and refusal doesn't undo RHS. Check independent scoping, authorized effects, allowed abrupt reasons and canonical carrier; TS parser/trusted normalized descriptor lookup explicit assumptions. Held false witnesses equally valued wrong holder/receiver, stale descriptor despite equal scalar, or wrong phase/latent branch byte substitutions. No full heap equivalence, JS target proof, external authority, new generic features or protocol required.

- Exact accessor /4 P44537b9/RPC1f8fd2b prepared broad completed 545/545 (138 files; 105.30s) `~/v6-reverify.3tvC2I/structural-accessor-reference-full.log`.
- Independent /1–4 bounded Reference effect relation `561f2f2422334fc49c26d75fcc41cfa002664fe3`, `~/esm-v5-recovered.xEu01C/reference-effect-oracle.tqgLC1/rpc`, branch `codex/reference-effect-independent`. Oracle imports only standard deep equality, no source compiler/interpreter/runner or producer. Explicit allowed held fixture spec carries verified Receiver, actual prototype, own/setter flags, selected RHS Receiver and optional callable/effect slot IDs; expected path derives holder selection, Getter early abrupt, RHS once, late descriptor refusal, same Ref put or Setter dispatch, numeric categories and key object snapshots. Side projections not full heap (capture/guard and diagnostics checked narrowly, data reads beyond projected boundaries elided). Test-only isolated adapter loads exact prior P44537b9/RPC1f8fd2b and runs all 16 actual neutral held paths over /1–4, compares critical order/owners/state and rejects six malformed same-output schedules/projections, Node/Bun 2/2 each. Actual source/IR binding and port bridge remain separate worker responsibility. No arbitrary code, proof kernel, full simulation or authority.

### Exact joined Reference source/plan/effect evidence; next abstract theorem
- RPC `c84da247fecee4a472c1c1a394c3cb056c139d20` / P `44537b94d4377d4421c2a650afa7fb397d0dbcc7` independent archive 6/6 `~/esm-v5-recovered.xEu01C/reference-cert-audit.k1hqcA/focus.log`, prepared broad 551/551 (140 files; 104.62s) `~/v6-reverify.3tvC2I/structural-reference-emission-full.log`. Effect checker file byte-exact independent 561f2f24. Independent original TS5.9.3 parse and bounded source derivation no producer/runtime imports; captures checked by caller owner+declaration slot and kind; exact source/plan/Boolean binds 16 actual paired neutral and port raws. Shared runtime on both paths, no separate runtime implementation/attestation or production authorization. Dormant arms fully traversed by derivation, held effect projection only bounded selected fixture controls.
- Proposed reusable theorem (do not confuse with runtime correctness): abstract immutable `Ref=(Receiver,Key)`, store-changing Get/RHS/Put actions and explicit outcome preserving state/effect traces. Every Compound derivation invokes Get once. Abrupt Get has no RHS/Put; abrupt RHS has no Put; normal Get and RHS invoke exactly one Put with same Ref, **post-RHS** store and sum; terminal store/effects are those of actions actually called in order (no rollback). Get/Put dynamic holder need not agree. Three-constructor elimination suffices independently of concrete object model; optional small typed local proof-object checker validates state/Ref/effect threading, no Lean or language-wide proof. Independent finite complement: enumerate bounded scalar values and owned data descriptors (receiver own absent/writable/readonly), one-hop data/accessor holder, two receiver identities, Getter/RHS abrupt and RHS holder/receiver writes, post-state ordinary Put/missing Setter; compare declarative big-step vs separate phase machine. Include model-only transitions that change holder after RHS, wrong equal-valued receiver controls, replay/stale snapshot/full-effect witnesses. No implementation started absent direction; no external tools/install/runtime widening.

- Standalone bounded Reference phase relation + independent symbolic held objects `b1565a9f2866da394a1cb46a12e5e28aec732534`, branch `codex/reference-finite-independent`, `~/esm-v5-recovered.xEu01C/reference-machine.SwkoI0/rpc`. No producer/candidate/runtime imports. Two Receiver identities, one key, data/accessor holder (five descriptor cases), three Receiver-own descriptor states, three permitted RHS edits, two RHS outcomes, initial scalar {0,1}/delta{1,2}. Declarative big-step and separate labeled state machine exhaust 720 inputs / 3,456 edges (2,528 visible labels), 104 returns and 616 throws; SHA-256 ordered evidence `e35f7c6c627c18c4ec05374b9632cea9241d74be148dd16af9fbc5599d90e50f`. First full counterexamples for wrong equal-result Receiver, stale held descriptor instead of post-RHS holder, lost earlier effects, Getter abrupt continuation; separate positive changing-holder proof witness. Both harnesses 3/3 for model/corpus sanity. Fifteen independent malformed symbolic proof objects (abrupt phase, exact Ref, store, effect ordering, authority) plus aligned valid proof conclude compound value from sum after normal PutValue; exact other checker interaction pending candidate pin. Not runtime or proof kernel claim.

### Exact abstract Reference phase checker
- RPC 90f73c12b0f65dc4065bbe438522bc90ffd9db3a / P 44537b94d4377d4421c2a650afa7fb397d0dbcc7 independently archived 10/10 combined abstract/finite/emission checks (~/esm-v5-recovered.xEu01C/reference-phase-final.XIPFNF/focus.log). Checker SHA-256 c82b241d4b3c3d6063c4ac26ce730330ef86ee68197be86462891970417d858e independently accepts held correct object and denies fifteen malformed objects on both harnesses 2/2. Three typed abstract derivation cases with trace reassociation, fixed immutable Ref and exact post-step store/phase order. Normal PutValue returns unit then compound returns sum; abrupt Put keeps completion and recorded effects. Frozen phase instantiations compatible, not a soundness/kernel proof; finite standalone separately checked. Broad in progress when observed; no runtime edits.
- Next parity seam: bridge shared async adoption/completion with real lexical try/finally whose cleanup itself awaits. Existing pure scalar reaction/owned async return lanes distinguish bare return vs awaited adoption, while lexical finally has its own completion state; combine via shared FIFO/source-bound continuation. Held functions return pulse() vs return await pulse() in try, both cleanup observe(2), await cleanupPulse(), observe(3): bare starts cleanup before body result; awaited starts cleanup after body reaction; both controlled success traces/value equal, private pending completion/queue owner differ. Cleanup rejection precedence held separately (avoid intentional native unhandled rejection). Fixed two local gates only, no generic host scheduler/species/thenable effects or authority. No implementation started.

- Exact abstract Reference phase RPC90f73c12/P44537b94 prepared broad 558/558 (143 files; 105.41s) `~/v6-reverify.3tvC2I/structural-reference-phase-proof-full.log`.
- Independent bare/awaited return through suspending finally exact `f05713c52c0ab3e6edb04b298b22366b727a2fd1`, isolated `~/esm-v5-recovered.xEu01C/adoption-finally-oracle.wFP41n/rpc` branch `codex/adoption-finally-independent`. Both harnesses 3/3, six fixed Node native paths under --unhandled-rejections=strict, bounded Promise checkpoints not time assumptions. Side guard attaches to held original promise only and native code still returns that original; no forced adoption or engine hooks. Bare synchronously opens cleanup/observes2 before body settled, await waits for body then enters cleanup. Both success [2,3]/6, body rejection [2,3]/17, cleanup rejection [2]/17. Separate abstract model distinguishes saved promise handle vs typed Return/Throw, one ordered cleanup resume, separate bare-subscription/adoption reaction and cleanup rejection discard. Equal scalar failure keeps different provenance; model-only overwritten body rejection cannot produce later adoption/replay. Not a generic proof, no runtime edits/authority.

### Exact shared held async adoption and lexical chained reaction next
- P `e66efbdb6b96e5cc06c78e650e3ac6d6b86655ef` / RPC `c18e984016f939bd124fd34f25ba35d58ac7cd09` exact independent archive 14/14, `~/esm-v5-recovered.xEu01C/adoption-final-audit.1scJ4q/focus-final.log`; prepared full 564/564 (145 files; 105.42s) `~/v6-reverify.3tvC2I/structural-adoption-finally-full.log`. New and legacy lexical await/finally share closed-scalar-reaction and FIFO, preserve separate return-adopt subscription and reaction: bare body may already settle while awaiting cleanup with no early adoption; cleanup failure overrides, actual emitted bounded AST and local Cap’n align. Independent f05713c5 authored/oracle files cmp byte-exact. No native microtask identity/auth claim; historical full differential journal compatibility reported by producing worker separate from independent archive predecessor tests.
- Next standalone two-stage lexical reaction held model/native draft `24d4efeeab1ee2da8160010871a607abb99c2fc6`, `~/esm-v5-recovered.xEu01C/lexical-reaction-oracle.NoiVk7/rpc`, branch `codex/lexical-reaction-independent`. Owned first success/rejection handlers mutate common lexical count4→5 and may throw17; second handler pair reacts to resulting typed completion and reads exact capture, same observable [5]/11 across four schedules, different actual owners/jobs. Both harnesses 2/2 incl four bounded native Node paths. Proposed named function-expression grammar pending implementer alignment; pure model rejects scalar-equal wrong capture and owner, two turns checked, not generic Promise/species/host semantics. No runtime edits.

- Final independent chained lexical reaction oracle `3f125031518bb9ae49c5cf1ed4e73790eae76a7d` agrees exact main source with implementation worker (main named handler source unchanged from 24d4efee). Node/Bun harnesses 4/4, eight fixed strict Node child invocations across held ordinary and native-only alternate capture. Both flags/outcomes maintain [5]/11. Same-valued shadow captured by recovery handler changes source-bound lexical identity even when dormant (raw runtime events identical); when taken, same numeric read with different owner. Private-only independent queue marker already ready after stage1 enqueued must run before stage2 appended by stage1; native source has no marker and makes no host microtask ordering inference. No candidate/runtime edits. Local isolated prior branch and paths unchanged.

### Exact lexical chained reaction and next typed assimilation seam
- P d92e1b78468f9a9c335c62d1eeb6c4b0315f9b26 / RPC dbc6a96af883edfe8a5ee698c9155867a6752e7b independent exact archive17/17 with predecessor Reference/adoption, ~/esm-v5-recovered.xEu01C/lexical-then-audit.3qLi54/focus.log; prepared full 571/571 (147 files; 106.63s). Five oracle/native files cmp identical to 3f125031, alternate and main source actually admitted, all 16 exact neutral and 16 local port paths, bounded marker only in fixture. Ordinary lexical bound closure bodies, shared held scalar helper and queue; dormant alternate capture defined, not executed in false branch. Eight Node positives public, no claim private/native jobs identity. Prior compatibility describes 11 byte-identical plans. No rights or general Promise parity.
- Next highest reuse: typed authored single held thenable assimilation combining already-shared descriptor/Receiver Get with lexical callable and checked reaction FIFO. Existing owned-thenable helper separates synchronous Get and later invoke but interprets canned program recipes. Held local value 6 and getter then observes1, returns named lexical resolver callable reading receiver and observing2; immediate code observes3 after intrinsic resolution; native positive [1,3,2]/6. Capture exact callable and Receiver at once-only Get, invoke in distinct queued assimilation job, queue downstream reaction separately as resolver actually resolves. Equal-valued wrong callable/receiver, optional retained callable despite replacement after Get; getter numeric17 abrupt before queue vs called lexical body throws same17 after queue are phase/ownership falsifiers. Restrict normalized owned descriptor, fixed resolver pair and no arbitrary host thenable, constructors/species, effects, protocol/authority, generic microtask or nesting claim.

- Independent owned thenable phase oracle `e2694db103a3d98f907d47ae42946f96684b6d28`, `~/esm-v5-recovered.xEu01C/thenable-phase-oracle.I7b4JU/rpc` branch `codex/thenable-phase-independent`, exact authored named getter/callable and downstream two handlers agreed v6. Node/Bun harnesses 3/3 with four trusted Node children under strict rejection mode and bounded Promise predicates, no wall-clock ordering assumptions. Sync initial [1,3]; one native checkpoint adds2 if callable was admitted and downstream terminal remains held; final fulfills6 or rejects17. Separate pure model preserves exact Get-once captured callable/Receiver and separate assimilation/call/reaction transitions, Getter throw17 suppresses assimilation while callable throw17 waits for it; scalar-equal wrong owner/callable witnesses refused. No arbitrary host thenables, first-resolver/later mutation profile or runtime changes.

### Exact lexical thenable assimilation and common async evidence next
- P e31fef1cf283f5bb9ef6599cf62a68e112aa5bb3 / RPC 3617516058c221e3363ec03173ea9c74e3df4c17 exact archived focused14/14 including older recipe/lexical then/adoption; prepared full 578/578 (149 files; 106.85s). Independent normalized historical scalar helper differential 50 cases old→new outcome/read/effect-order checked, lock set before internal resolver action and reentrant choice declined. Logs ~/esm-v5-recovered.xEu01C/thenable-final-audit.K70ZLU/{focus,latch}.log. Local fixture constructs internal resolver callbacks from decoded admitted schema; fixture only snapshot/step of owned queue, no remote callback or manual settlement authority. Get before immediate observe, retained callable/Receiver, actual queued assimilation followed by reaction, suppress call on Getter throw and one-shot first accepted resolution; model/natively compared within bounded profile. No generic microtasks, host object resolution, Promise species, formal parity or admission.
- Anti-churn next verification: common async source/plan/run phase certificate over held lexical reaction, owned assimilation and bare-return adoption with cleanup. Link original AST identities/declarations to canonical plan, independent checked job grammar tracks committed terminal outcome/origin, blocking/ready dependency and FIFO boundary; exact fixture raw observations/tags checked separately from symbols. Rules: Getter throw suppresses later call; captured callable/Receiver immutable; first settlement, dependent stage released behind existing ready work; bare subscription only after normal selected cleanup followed by independent reaction. Held false witnesses preserve output but swap equal private origin or receiver, subscribe before cleanup, omit/skip marker, add terminal resolver overwrite, or use valid source with different dormant body against old bytes. Explicit replay/projection bounds, no new plans/protocol/authority, no implementation pending alignment.

- Common independent async phase/effect oracle `32fddba55639755e7fc7974ea044a94c7e68830f`, branch `codex/async-phase-independent`, `~/esm-v5-recovered.xEu01C/async-phase-oracle.70Gdco/rpc`. Imports only standard deep equality and three previously independent held models, no producer/decoder/runtime/port. Replays command sequence and each actual snapshot: held source-derived callback/receiver/slot roles, authorized phase outcomes and trace, exact FIFO wait/enqueue/deliver/take with ticket and payload match and journal prefix immutable, one prior ready head per step. Frozen candidate hooks imported by integration test only; Node/Bun 1/1 across 28 actual held neutral paths (16 lexical .then, four thenable, eight adoption); six altered equal-output witnesses rejected including wrong dormant capture, marker order, false getter origin, duplicate resolver, premature adoption chronology, missing queue journal. Source/plan and port custody/authenticity concerns separate. No arbitrary profile, runtime, authority or kernel claim.

### Exact joined async graph/phase evidence and generator frontier
- RPC ded766c48c522bc1a315cfeb5219834f7b52b503 / P e31fef1cf283f5bb9ef6599cf62a68e112aa5bb3 archived independent 4/4, ~/esm-v5-recovered.xEu01C/async-evidence-audit.GS1IB8/focus.log; prepared 582/582 (152 files; 107.15s). Both raw-phase files byte-exact to independent 32fddba5. Six exact source plans prove closed original AST→roles/bytes; 23 actual paired harness runs / 109 frames per path (8 chain, 4 thenable, 11 adoption), distinct from wider independent neutral 28. Actual transport driver uses tickets of its own fixture run; verifier checks a consistent packet-bound generation and frame/ticket shape per path before normalizing only that generation, invalid mixed-run or different-packet transcript denied. Separate wholly coherent equivalent run can be alpha-equivalent by design; no authentication/attestation or assertion that transport tries the other path's receipt in these joined tests. Controlled actual raw with all other fields compared. No runtime/admission changes.
- Reusable continuation theorem target: typed immutable artifact/run/owner/frame/site/occurrence/job correlation, exact head removal; delivery only transitions matching waiting item, append to ready FIFO without disturbing any other items; step expects previous ready head; consistent fresh generation renaming commutes with local transition rules. Need explicit issuance invariant (new occurrence means fresh tuple, never reactivating retired one): existing queue duplicate check is among active items only, not a universal spent-ticket tombstone. Finite two-owner/two-run complement and abstract typed transition proof, not host fairness/replay/authenticity theorem. For next substantive unadmitted language semantics, favor synchronous generator continuations over new async fixtures: data-only owned Generator identity and next/throw/return with pending return traversing finally/yield; no host/native generator import, async generator or full scheduler claim. No code started.

- Independent local FIFO custody finite model and symbolic held objects `ef80dbc8da3459ae3f0c7f9c572445e516de23ed`, branch `codex/fifo-custody-finite-independent`, `~/esm-v5-recovered.xEu01C/fifo-custody-finite.KQQdhv/rpc`. Explicit two process-local runs, two owners, same packet/payload, a second occurrence only after first retirement for owner a in each run, exact tuple correlation, fresh issuance/retired/monotone delivered history outside queue. Four atomic commands plus denied cross-run/site/artifact/job attempts. Declarative relation vs separate operational/computation across 11,664 reachable states, 839,808 command edges and all corresponding fixed generation swaps, 36,720 accepted / 803,088 denied, digest `709d66e81b5dd7d974dfb1ed92c018ab6fe3a5777392d61b0a5642e98e2debdc`; shortest held first witnesses for mixed-run, equal-value wrong owner, skipped head and explicit stale tuple reissue. No actual queue or runtime import, no general replay/auth theorem. Read-only isolated candidate symbolic checker snapshot SHA-256 `8776c62c355814bde97f6d55c52d30158696e618fbfe3531d55220ea9cc30ef1` accepts wrapped/distributed independent exact proof and refuses 14 malformed objects on Node/Bun held 2/2; snapshot not yet final worker commit. Finite wrapper terminal harness rerun started. No solver/install, publication or rights.
- Both exact finite harness reruns completed 2/2 (Node and Bun), pinned digest and counterexample lengths verified.

### Exact symbolic FIFO and bounded Generator oracle
- RPC `5240a4256cc81436aa034147fadd390ee1342676` / P e31fef1 exact archive6/6 plus independent held Node/Bun each2/2. Immutable checker hash 8776c62c355814bde97f6d55c52d30158696e618fbfe3531d55220ea9cc30ef1 matches reviewed snapshot. Prepared full 589/589 (155 files;115.21s), archive logs `~/esm-v5-recovered.xEu01C/fifo-final-audit.AZCIzo`. Explicit ghost delivered history and no-reissue outside queue; actual bounded bridge demonstrates queue WILL correlate an issued older structured tuple when trusted caller reissues it, so stale safety isn't generic tombstone, unforgeability, authority or across-run authenticity proof. Valid wrapped/distributed forms, 14 malformed held denied; model-local typed abstract rules only.
- Independent authored synchronous Generator oracle `9b1736fd848bc5a241d542263e2ce75fce513cfe` at `~/esm-v5-recovered.xEu01C/generator-oracle.o0hRGc/rpc` branch `codex/generator-held-independent`. Both Node/Bun 3/3, two fixed Node native scenarios and 14 explicit commands. Two instances A/B of same function both yield4 in body and cleanup, then output6 stops; A retains injected return6 and B ordinary normal pending, sent next arguments unused. Natural .return(7) during body yields cleanup4, second .return(8) during cleanup overrides prior and closes, .return(9) before start closes without body, completed next yields undefined/done. Separate private model ties pending completion to local owner/phase and refuses shape-cloned invalid handle; actual receipt authority not inferred or native internals inspected. No Generator throw/async generator/candidate runtime edits.

### Exact Generator next/return and independent throw frontier
- P `50ec03d7745c81bbff6564034dab9d6c95bfb868` / RPC `2a6b344678350e9ace69777cb0aa2502a084cffd` independently archived 11/11 incl FIFO proof, generator/native and held tests `~/esm-v5-recovered.xEu01C/generator-final-audit.7bW7jf/focus.log`; prepared broad 596/596 (157 files;114.92s) `~/v6-reverify.3tvC2I/structural-generator-full.log`. Four original 9b1736fd oracle/native files cmp exact. Stable generator identity, retained injected Completion vs ordinary same-yield/same-output, stale/wrong instance receipt rejects, explicit undefined result property in neutral/port, no auth. Shared lexical binder/Completion region on synchronous explicit continuation stack, no Promise scheduler.
- Independent bounded synchronous Generator injected throw/catch/finally oracle `9d988d48c8b8af8011ca6bb4f63359aa9c6ac721`, `~/esm-v5-recovered.xEu01C/generator-throw-oracle.MlNClv/rpc` branch `codex/generator-throw-independent`. Both harnesses 4/4 incl four controlled Node children/19 commands. Authored catch binds injected throw once, yields4, then same lexical reason returns through finally yield4; native-only source throw6 foil yields exact same four result records but private catch origin differs. Throw during catch must not re-enter catch, retained throw through finally; throwing at suspended finally overrides caught return6; throw before start bypasses body and later next is undefined/done. Model tracks exact instance/phase/pending/catch origin, no native private-state claim. No runtime edits, async generators, delegated yield, host/native iterator as portable authority.

- Proposed next owned yield-star oracle draft `025bb1096fdb5fd5dd7a3c93bdd7bf8bafcf9f18`, `~/esm-v5-recovered.xEu01C/generator-delegate-oracle.nlpgk7/rpc`, branch `codex/generator-delegate-independent`. Agreed reference source: fixed local inner generator binding sent=yield4 in try and yield4 in finally, outer stores yield* result and returns result+1. Native Node 12 held commands (both harnesses3/3). Two outer/inner owner pairs start with initial next args ignored. A forwarded return(6) yields done:false during delegate cleanup; later outer next forwards next and receives delegate done:true value6, resumes ordinary outer tail =>7 (not direct return6). B forwards next(6) binding sent and source return6, same full results but different private origin/sent cell/owned inner. Another forwarded return(9) during delegate cleanup returns done:true and bypasses tail (9), prestart return bypasses opening inner. Model-only state/owner witness denies substituted delegate. No actual runtime changes or generic iterator/throw forwarding/host/async generator; implementation remains future request.

### Exact generator abrupt and real IteratorClose composition frontier
- P `f4b07b1fd39ecf531e05c4e977beef98b594d7cb` / RPC `15ddf66e5aa55612fe5600f07b6cf38104b5e48a` archived independent 12/12 including prior /1 and held native/oracle `~/esm-v5-recovered.xEu01C/generator-throw-audit.rzv3vZ/focus.log`; prepared broad 604/604 (159 files, 116.38s). Both authored source throw and injected throw yield identical result records but actual bound catch reason origin/slot differs; catch arena survives suspension then deallocates before finally, typo/foreign origin rejected; exact previous /1 compatibility checked in candidate. No host error objects, generic delegation, auth/durability, or proof.
- Next genuinely common object/continuation seam after held yield-star: consume actual owned synchronous generator in authored bounded destructuring then shared IteratorClose. Current owned-generator-iterator.mjs wraps earlier Values generator and explicitly rejects close return whose done=false; IteratorClose is satisfied by any object result and doesn't force second return/next. Native trusted scratch confirmed `function* g(){try{yield4;}finally{yield4;}return6;}; const x=g(); const [head]=x; x.next()` yields head4, then exact done:true/value:undefined, because destructuring closes once with return(undefined) that yields cleanup and leaves generator suspended. Test actual structural generator handle, not historical recipe stand-in; outcome/public-binding can match incorrect eager cleanup, private parked pending return/done false/one close and actual later next must distinguish. Existing iterator-binding parser/phase and selectIteratorCloseCompletion reuse; optional next-abrupt/no-close/default-primary precedence later, no generic external iterator/property, auth or runtime change in audit. Existing aligned yield-star held 025bb109 retains exact delegated ownership and done:false vs done:true path falsifiers.

### Exact owned yield-star and held Generator IteratorClose oracle
- P 0529b466ef04f5cc2c08a34e77f722d45d0981cc / RPC 44543a69ceeaa680d9ed4ab83ab9ddb213d742a1 independently archived 14/14 including owned delegation, held native/oracle, abrupt /2 and /1 rings (~/esm-v5-recovered.xEu01C/generator-delegate-audit.qj2oYR/focus.log). Owned inner returned done:false in cleanup keeps delegated state; next forwarded later resumes ordinary outer tail (7); return with done:true bypasses tail; earlier profile checks exact. First next ignored; input-valued inner yield accepts numeric next only; no delegated throw, async case, general iterator behavior, authority, or proof.
- Independent IteratorClose pin 0130bd2e21027d2c1866a402b8d5a0a12dd197c5 at ~/esm-v5-recovered.xEu01C/generator-close-oracle.yYOJua/rpc. Node/Bun 2/2 per harness. Authored normal entry binds head4, observes [4], and only subsequent next returns own undefined value/done:true. Abstract private trace distinguishes single return(undefined) accepting an object with done:false and parking cleanup versus equal-terminal false owner/extra advance/repeated return/wrong completion origin. Abrupt first next via flag guard before try throws17 and does not call close or observe. Native only observes public effects and properties. Nonobject close is not representable for genuine owned Generator intrinsics and was not executed here; old adapter was intentionally narrower than generic IteratorClose.
- Prepared same-pin broad 610/610, 161 files, in 115.35s: ~/v6-reverify.3tvC2I/structural-generator-owned-delegation-full.log.

### Generator binding IteratorClose exact audit and cross-profile evidence cut
- P 4d35fa6546e5b5a8a17e63a7b4eefb85bf70dbec / RPC 98e73d09d42f2c4a0d3d51c3eb1de8bd4fcf0e52 independently archived 17/17 (five generator/native/predecessor files) at ~/esm-v5-recovered.xEu01C/generator-close-audit.FuoLJs/focus.log. Four held files cmp byte-identical to independent 0130bd2. Actual exact local port and neutral select real shared IteratorClose completion with physical Generator suspended but binding iterator marked closed; subsequent explicit next returns own undefined and done, with same retained physical Completion. First next abrupt skips close; separate authored cleanup throw gives same outward 17 but invokes exactly one close then no observation or explicit next. Wrong record fails before trusted completion adapter; model validates exact same-run record and owner, not authentication.
- Next anti-churn evidence: freeze four admitted grammars (sync next/return, catch/finally, one owned yield-star delegate, one-head binding close), retain original source and exact runtime bytes. Independent AST-derived lexical owner, site, region, typed slots/or child/cursor links and root tag reproduce existing plan shape with no imports from producing lowerer. Separate trace checker shares a finite Generator control relation (suspended-start, suspended-yield with phase/owner, completed; typed Completion and retained/current frame) plus small boundary rules for forwarding and IteratorClose; derive expected step from previous phase and exact command, validate selected actual raw events/snapshots and projections. Normalize generation only by per-episode bijection tied to issued handles; preserve delegate identity, binding iterator-done versus physical generator poststate, yield site, pending origin, receiver/parent and own undefined. Falsifier: same outward 17/empty trace from first-next throw and cleanup-return throw, or same done:false value4 from delegated return and binding close, then transplant plane-local event/Completion or owner; reject despite equal public projection and distinguish independently rejected source/artifact swaps. Fixture-bound, synchronous, no general iterator semantics, runtime changes or registry expansion.

- Same-pin Generator binding broad terminal 616/616 (163 files, 115.15s), ~/v6-reverify.3tvC2I/structural-generator-iterator-close-full.log.
- Independent common bounded continuation model b51448b9aa007c8ca038e35b6b68b937d08aaa92 at ~/esm-v5-recovered.xEu01C/generator-phase-oracle.JxTUdT/rpc, both Node/Bun 4/4. Sync/catch/delegate/binding commands with shared direct state machine and distinct façade flow. Exact per-episode verified-caller issuance mapping keeps handle artifact and kind, rejects duplicates/foreign and does not confer authority. Adversarial same public first-next/cleanup-return17, wrong delegated child or pending origin, authored/injected catch origin and missing own undefined all rejected. Real source/raw/wire adapter remains independent worker integration; no broad conjecture or general generator proof.

### Generator joined evidence exact audit; next common language mechanism
- P 4d35fa6546e5b5a8a17e63a7b4eefb85bf70dbec / RPC ecdde32f8882eb1e8237cc3ae008a0e02014b4d1 independently archived 17/17 incl paired source/canonical/continuation bridge and legacy close/delegation/abrupt, ~/esm-v5-recovered.xEu01C/generator-emission-audit.Pn48Ny/focus.log. Both authored model files cmp exact b51448b9; prepared broad 622/622 (165 files/115.12s), ~/v6-reverify.3tvC2I/structural-generator-emission-full.log. Independent parser walk and exact canonical bytes, nine bounded neutral and actual MessagePort episodes per path, raw role/slot/prefix checks before model comparison. Separate from runtime/admission; no general program proof, host/native authority, arbitrary generator semantics.
- Recommended next common IR seam: ordinary Call evaluation, not another generator or API façade. Common lowerer currently has distinct and frequently numeric one-argument factory/open/local function/method/construct lanes; reusable reader gates profile combinations (e.g. property References cannot mix with local closures). Integrate first-class owned call-target/reference and bounded ordered scalar argument list into reusable-lexical-lowering.mjs + reusable-lexical-program.mjs using existing frame/slot binder, own Reference receiver and completion machine; one new syntax-agnostic Call node, share for owned direct functions and own data-method calls (not constructors yet). Closed two scalar args, no Spread/eval/proxy/ambient host/recursion or new wire grant. Derive reference/GetValue + receiver once before evaluating args left-to-right; on argument abrupt, no later operand or call. Held original authored pair: same terminal returned number from equal-shaped a.m/b.m but selected receiver reference differs; log key evaluation and args privately, put same scalar after reassigning receiver selector in first arg to disprove late lookup; an early arg throws17, so second arg marker and actual callee never run. If using mutable selector requires a new object type, keep a direct fixed receiver and compare captured references plus argument-side benign write before evaluating second. Preservation target: caller environment/effects/callee owner and continuation for a finite argument vector, not only scalar result. Preserve original fixture bytes/admission.
- Alternative: generalize shared owned BindingInitialization (existing iterator-binding-composition.mjs, owned-iterator.mjs and structural Generator binding) into shared simple nested array patterns with two bound slots and default; exact undefined vs null and partial initialization, right-time close once on default abrupt, default failure taking precedence over close failure. Use no user iterators or structured host returns. Wider ESM SCC/reexports and JS Type/Number/conversion families remain substantive, but already have independent cuts; prioritize the common CALL linkage that removes a composition gate across expressions, closures, references, eventual classes and async.

- Independent common Call authored/native and phase relation fee92c4732f626e0aca96fc02036309cd9b67379 at ~/esm-v5-recovered.xEu01C/common-call-oracle.SMWNGR/rpc, branch codex/common-call-independent. Both Node/Bun harnesses 3/3; eight native entry runs. Ordinary direct closure and owned own-method call have one or two numeric arg expressions; paired x/y are identical outward [6,12]/12 but distinct private acquired owner and method Receiver; noncommutative right update independently exposes order as [15,12]/12; direct-first and method-first argument carry same public throw17/no observe but distinct prior acquired callable and first capture mutation, no right or target invocation. Fixed own data method selection timing cannot be seen directly natively, so acquire-before-arguments is a private model assertion not an observed getter/Proxy/lookup effect. Runtime/wire work separate, no new invocation/access authority.

- Ordinary Call exact P 76acc6f22957a4282c14e78176bd46fa2f80d43e / RPC 9522c30e01d71996501fdb085237fe9916070938, independently archived 5/5 including real neutral/MessagePort at ~/esm-v5-recovered.xEu01C/ordinary-call-audit.Z7HLUJ/focus.log. Exact held files cmp fee92c47; broad log checked did not have a terminal footer. Existing closure bytes are directly compared by candidate. Acquisition before args asserted through raw continuation and held model, not otherwise native-observable for fixed datatype property.
- Independent accessor Call source/model pin 234536289a94ffc9c7bd62234e8afac1fa10c8f0 at ~/esm-v5-recovered.xEu01C/accessor-call-oracle.Rkdffh/rpc. Node/Bun 2/2. Exact original x owns a/b same numeric result; getter returns this.a before first arg increments captured choice, second getter returns this.b; actual receiver x required to read v. Getter throw17 skips operands and invoke, no observe. Separate instrumented authored native probe exposes Get-before-arguments and retained target; exact fixture native exposes only public values. Held equal-public wrong callable, wrong Receiver, late choice and effects after getter throw fail. No arbitrary host access or candidate edits.

- Accessor Call exact P 8643bddcd010c0998834e466c298417219fec8ec / RPC 6f26a722cc93a687e5f5edab4a4617bb6a421bc2 independently archived 6/6, ~/esm-v5-recovered.xEu01C/accessor-call-audit.gXEPje/focus.log; 4 held files cmp exact 23453628. Same bytes actual port/neutral show frozen getter-produced owned callable before operand write, retained selected receiver, abrupt getter skips all operands and invoke. Prepared same-pin broad 631/631 in 115.80s, ~/v6-reverify.3tvC2I/structural-accessor-call-full.log. Recovered ordinary Call broad 627/627, 167 files in 116.08s, ~/v6-reverify.3tvC2I/structural-ordinary-call-recovered-full.log.
- Independent ordinary Construct pin 96aa00e333140bea72a77d9327471575c68a5b1a at ~/esm-v5-recovered.xEu01C/construct-oracle.ht3EYr/rpc, Node/Bun harness 2/2. Two exact closed single-Boolean original sources differ only primitive return6 vs object return with v5; both construct twice and publish [15,5,5]/5. Distinct fresh receivers, primitive returns retain Receiver, replacement identities differ; early first arg writes then throws17, no right arg, allocation, body, or publication. Separate bounded native identity probe exposes rule, model captures constructor target before arguments and denies same-public wrong receiver/selection or allocation on abrupt. No prototype/new.target/derived class/host or engine-general proof. Runtime composition remains separate.

- Exact Construct P e77130113a1e75e980f3c2e2947f2e7e204b1792 / RPC fd4c42dac9a2798fd654cffe29e8070ecce3d04f: independently archived 14/14 over six files incl original native oracle (all 5 files cmp), TS parameter property, shared and prior invocation controls, ~/esm-v5-recovered.xEu01C/construct-audit.ZcWOfU/focus.log. Prepared broad 635/635 in 115.91s (171 files). Ordinary constructor receiver is allocated after operands and initially lacks v; explicit constructor body first field write; primitive return retains it, object returns fresh replacement; equal public projection, distinct real identity. Scope not new.target, derived classes, arbitrary constructor/host, or proof.
- Independent joined invocation phase pin fcffbbd5d2769ad468fcffb982ec247902a69ceb in ~/esm-v5-recovered.xEu01C/invocation-oracle.BzaRbY/rpc. Common stack/retained target and receiver, ordered operand completion, abrupt prefix, post-operand receiver allocation and object/primitive selection followed by independently authored exact profile checks. Both Node/Bun 2/2 across 14 modeled lanes/flag combinations and five equal-public tamper negatives; no producer/runtime imports. Actual source-byte/adapters still separate v6 join, no authority.

- Joined invocation exact P e7713011/RPC d879f6fc80a4f408bd08311af9a13b1f27581652 archived 10/10; ~/esm-v5-recovered.xEu01C/invocation-audit.uihCCl/focus.log; both independent checker files cmp fcffbbd. Prepared broad639/639 (173 files, 116.34s). Seven source digests/exact plan comparison, fourteen scoped actual paired MessagePort and neutral episodes per path, independent phase evidence and native bounded control. No new admitted grammar/production authority/general theorem.
- Independent Nested Pattern pin ceea600122255b5c9f40240669a12aac7ef718bb at ~/esm-v5-recovered.xEu01C/nested-pattern-oracle.FIRHB7/rpc. Both Node/Bun 2/2, twelve native authored outcomes. Object leaf first, nested Get undefined vs null/default; default and close both throw17 and default wins, tail is never advanced/bound, no publication; first next and tail next abrupt no IteratorClose (tail variant retains prior private v:null); separate close-origin 17 after both binds; normal close done:false parks then explicit next owns undefined/done:true. Native public results distinct from model slot/control provenance. No arbitrary iterable/host or generic proof.

- Exact nested Pattern P ff645fde0c035b835b911681c069c76e41c43c80 / RPC d2c351c661d637c8c6b89ab919f17710f1c44291 independently archived 8/8 incl all six held lanes/Prior IteratorClose ring at ~/esm-v5-recovered.xEu01C/nested-pattern-audit.mHt4us/focus.log; all 9 copied files cmp ceea600. Prepared full 643/643 (175 files, 116.34s). Includes actual paired artifacts with tail-next abrupt retained private slot, no close; default-vs-close same 17 chooses default and no tail. No host/registry expansion.
- Independent Object Rest fixture+model exact 2739de98d495706fa087b63ac20ea5e0946f3baa at ~/esm-v5-recovered.xEu01C/object-rest-oracle.bSZh5G/rpc. Node/Bun each 2/2, six authored exact outcomes and separate native keys/freshness probe. Unsorted source integer keys 2 then 1 copied 1 then 2, followed by insertion names, named v excluded. Default updates source.keep to 9 before copy, subsequent source.keep=8 leaves copy9; null skips default and copy4; abrupt prior write survives without rest/observation. Same-output reordered names and wrong exclusion/stale value/early allocation rejected. No proxies/accessors/ambient symbols, generalized enumerability or invocation rights claimed.

- Object Rest exact P 03c4aeda629e7eaf6c33509702833ecce8ded71e / RPC 10ac783b7a21609a851d78efa009e34727c4a031 independently archived 6/6 incl nested predecessor at ~/esm-v5-recovered.xEu01C/object-rest-audit.1CkDq4/focus.log, six original held files cmp 2739de98. Prepared broad647/647 (177 files/116.19s). Actual paired neutral/Cap’n descriptor/get/define decisions use ordinary key order, v excluded, fresh rest and postcopy alias separation; prior default write remains after failure without rest allocation; bounded own scalar enumerable data only.
- Independent Array Rest/elision exact cd53dfe79ce33f7ec42a71d7d3f456e1b15bf2a7 at ~/esm-v5-recovered.xEu01C/array-rest-oracle.DtxnHY/rpc, 2/2 under Node and Bun across ten native original outcomes plus separate owned-undefined-index probe. Skip elision advances without binding; rest drains actual yielded 6/8 or undefined/8, not terminal return9, naturally exhausted with no close; later next owns undefined/done. Default17 vs rest next17 keeps exact initialized v and unbound rest separately; dual same-17 close throw cannot override default. Candidate reuse pending, no general iterator or authority claim.

- Exact Array Rest P 532274542aade0c26434a79f93f4cb6210757b6c / RPC feca27a6dcc3bc4ae3fe48e7954c2a4e9f21db11 independently archived 8/8 incl both rest and nested predecessor at ~/esm-v5-recovered.xEu01C/array-rest-audit.Cbxzqw/focus.log, all eight original files cmp cd53dfe7. Prepared broad651/651 (179 files/116.27s). Actual same-byte local routes preserve skip-without-value-read; own undefined dense index, natural exhaustion with excluded return9 and no close. Same17 pending default overrides close while rest-step abrupt skips close. No registry expansion.
- Common independent Pattern phase checker 0beb334b9f14b2fb87febe479effe5f8ab11e935 at ~/esm-v5-recovered.xEu01C/pattern-phase-oracle.wEUdfu/rpc. Both Node/Bun 2/2; all 28 bounded model episodes and six same-public falsifiers across nested/object/array rest. Shared binding/abrupt/no-publication and iterator-open/failed/closed/exhausted relations; validates object key exclusion/descriptor/Get/create own data, dense undefined as own vs hole. Exact held expectation preserves source-specific details; raw iterator handles and source/typed-byte bridge remain separate, not a proof or authority grant.
- Next parity wave recommendation: common reusable lexical CFG labels/loop completions, not more pattern profile variants. Existing structural counted CFG only one loop/region without labels; earlier labeled-switch and nested labeled regions are independent cuts. Lower two bounded nested counted loops plus a labeled outer continue/break through one inner finally into stable target IDs and existing Completion machinery. Hold same total and cleanup count but different ordered (loop target, iteration) traces under inner-continue vs outer-continue; positive outer continue runs inner cleanup then advances only outer control; selected same output with forged target rejected. Dormant unknown label or continue targeting non-loop fails before any effects. No arbitrary dynamic code, unrestricted loops, async or wire rights. Future: extend same mechanism to abrupt control crossing iterator scopes and loops without duplicating semantics.

- Joined Pattern exact P 53227454/RPC 1582c9db5b3e9e6425c9fbcca8b43216ee1bc3c6 archived independent 8/8 at ~/esm-v5-recovered.xEu01C/pattern-evidence-audit.B4FfOR/focus.log (held two common files cmp exact 0beb334b); prepared broad655/655 (181 files/116.56s). Exact source/typed bytes and actual neutral/MessagePort projection, 28 scenarios per path, complete same-public swapped source/typed bytes or forged phase cannot join; no admission or generic proof.
- Independent nested labeled CFG held exact cbdb0599af2546023d418a7de46e6d06534df846 at ~/esm-v5-recovered.xEu01C/labeled-cfg-oracle.fyo73g/rpc. 2/2 Node and Bun; original two sources times both flags, plus separate native cursor probe. Same [2,0]/2 but outer continue consumes at (0,0),(1,0), foil inner continue then outer break uses (0,0),(0,1). Both abrupt same 17/no publication, distinct pending target overridden by cleanup and no target consumption. Dormant unknown/non-loop label source controls stored .txt only, never imported. Finite model not runtime/change or proof.

- Nested labeled CFG exact P 952e8b0acd1bd90462bbb71fe791328915868205 / RPC 2519c9b3217389aefe6fee1faecb2c01d069686a archived 6/6 incl old counted CFG in ~/esm-v5-recovered.xEu01C/labeled-cfg-audit.2BiNNE/focus.log; all seven held files cmp. Prepared broad659/659 (183 files/116.77s). Actual neutral/MessagePort preserve target, owned cursor and cleanup, dormant unknown/nonloop static rejection, alpha labels same bytes; no general CFG proof.
- Independent switch CFG pin 5a43124a02fe6ffaa8495fa0f412c1bcdcf06bff at ~/esm-v5-recovered.xEu01C/switch-cfg-oracle.PQgRdy/rpc. Node/Bun 2/2 each, original four combinations + separate ordered case/body probe. i0 selects first and falls through break body without evaluating before(4); switch break does not end outer. i1 evaluates both pre-default expressions and following case expression before default selection, matched post-default foil skips default body. Equal [5,2,2]/2 but private scan/selection/body/target distinguishes routes. Throw17 during post-default expression prevents its body or default, still runs cleanup and prevents publication. No runtime edits or generalized switch claim.

- Middle-default Switch exact P 698c71732c89e1456cc6ec3280f00193f4c1d461 / RPC ed6c4b9ca88948ae3e44754462ad91f11edbd51c archived 8/8 incl labeled and counted predecessors, ~/esm-v5-recovered.xEu01C/switch-cfg-audit.f19LIG/focus.log; 5 held files exact cmp. Prepared broad663/663 (185 files/116.11s). Actual paired byte paths retain selector order, matched vs unmatched default, switch break vs outer continue, and cleanup after abrupt case independent of body effects; no general switch semantics or authority.
- Independent Switch lexical TDZ oracle fd50690962dbb1d52a5e1ae2e6a5ee9259fb19e1 at ~/esm-v5-recovered.xEu01C/switch-tdz-oracle.wPxbbl/rpc, both Node/Bun 2/2 across six authored native outcomes. Single case lexical block creates uninitialized shadow before dispatch; fallthrough initializes inner value4; direct later case reads TDZ, no inner publication; scope pops before finally so native cleanup observes outer9 then retained ReferenceError prevents late effects. Same public [4,4,4,1]/4 can represent distinct outer vs inner read; private ownership checked separately. Duplicate lexical declaration fixture is static text only, never executed. No runtime/auth/proof claim.

- Exact Switch TDZ P 0310b366d982c1ecb5393bda142bce0e3754118a / RPC 86cdaed57900339ad1b68ffd731be4ed78455179 independently archived 8/8 plus same-pin broad667/667 (187 files/115.97s), ~/esm-v5-recovered.xEu01C/switch-tdz-audit.hLIuHD/focus.log; seven held files cmp fd506909. Actual paired phase restores scope before cleanup, classifies typed ReferenceError vs static duplicate rejection. No general runtime or rights.
- Independent joined CFG projection 33344ef116f83a49f473ed2dce19bdcce9f01e9e at ~/esm-v5-recovered.xEu01C/cfg-phase-oracle.8YTUqh/rpc; both harnesses 2/2, 14 modeled scenarios/5 equal-public falsifiers across labeled/switch/TDZ. Common pending cleanup, cursor, case scanning and scope enter/init/pop relations plus exact source-specific held trace; raw owner/byte derivation remains separate and not an authorization grant.
- Next large reuse frontier: tagged primitive binary operators in the reusable lexical AST/IR (currently numeric PlusToken and narrow specialized comparisons), reusing preserved Number/BigInt/String/undefined/special-Number tags and established coercion/evidence rather than extending switch fixtures. First finite operator grammar plus and minus (explicit Type/ToPrimitive → string concatenation for plus only, otherwise ToNumeric → same-tag arithmetic or TypeError); operand expressions use existing ordinary Call ordered effects; no user hooks until tagged operators composed. Held AST natives: “4”+2 => “42” vs “4”-2 =>2; -0−(+0) preserves native -0 through tagged wire, NaN round-trip; 1n+2n => 3n and mixed 1n+2 throws before observation but both operand effects already happened, unlike left operand abrupt that suppresses right. Start finite literals with pure/owned logged helpers, no ambient BigInt constructor/host object/eval, and preserve old bytes. Later reuse same operation classifier for comparisons/equality, compound assignments and actual owned primitive hooks. Existing Values coercion cuts deliberately separate named ToPrimitive/ToPropertyKey and do not implement operator parity.

- Joined CFG exact P 0310b366/RPC fcb869f76d47dd411e75c1b9bcbd457772e912db archived 10/10 (five files), ~/esm-v5-recovered.xEu01C/cfg-evidence-audit.CpgRs4/focus.log, both held common files cmp 33344ef. Prepared same-pin broad671/671 (189 files,116.61s). Exact original AST/typed bytes and actual fourteen local paired episodes, dormant/foreign and equal-public wrong evidence refused. Local scoped check/no admission or proof.
- Independent primitive arithmetic exact e7fd88b44b7b11f451e36002baf001cacd465bfc at ~/esm-v5-recovered.xEu01C/primitive-arithmetic-oracle.ntvdtl/rpc. Both harnesses 2/2; twelve original native outcomes (string-add, string-sub, negative-zero, nan, bigint, mixed × Boolean). Explicit portable string/number/special/bigint expected tags independent from interpreter. Signed -0 and NaN cannot collapse; mixed TypeError occurs after both logged operands, left throw17 suppresses exactly right and operator; reorder/wrong tag rejected. No host hooks or formal general arithmetic claim; integration separate.

- Exact tagged primitive arithmetic P 1d50337efac51b30b731a7c907dca6f0318e3484 / RPC 4d2088ca062e5cced99e66e943d7dab4bdf0be40 independently archived 6/6 at ~/esm-v5-recovered.xEu01C/primitive-arithmetic-audit.NxVOIZ/focus.log, all 9 held files cmp e7fd88b; prepared broad675/675 (191 files/117.04s). Actual paired same-byte route checked, numeric/string same-result different typed conversion and mixed late TypeError vs earlier operand throw. No arbitrary numeric scope or admission.
- Independent owned hook arithmetic model 074105f024d9daad8a480ea2ccafaeadc7a4afda at ~/esm-v5-recovered.xEu01C/owned-coercion-oracle.HtB6DB/rpc; Node/Bun 2/2 each across eight original native results. Own source-defined @@toPrimitive on ordinary owned record, not OrdinaryToPrimitive valueOf fallback. Both operand effects before conversion; plus sends default hint, minus number; left hook throw occurs after both operands and no right hook/op. Same scalar4 control still distinct visible hint and exact receiver provenance; swapped owner or eager conversion disallowed. No ambient symbol except fixed language intrinsic, Proxy/registry/proof.

- Owned @@toPrimitive exact P 90d2209a65b49fc3790e216ead76a4d2c03ec11e / RPC ba79f53a9c29140aa0bbfc7a0f3703cef3e46993 archived 6/6 at ~/esm-v5-recovered.xEu01C/owned-coercion-audit.H3liz9/focus.log, all seven oracle/native files cmp 074105f. Prepared full679/679 (193 files/117.25s). Actual typed factory/hook receiver and intrinsic fixed language symbol, operand-before-conversion and default/number hint, right conversion suppressed on left17. No ambient symbol or arbitrary hook authority.
- Independent ordinary coercion exact b0d199403b25f34c12845a03eef70cbc7f559d82 at ~/esm-v5-recovered.xEu01C/ordinary-coercion-oracle.Zi88g2/rpc. Node/Bun 2/2 each, eight native plus/minus/skip/dual cases. Default+number both valueOf-first with zero method args; returned current owned Receiver is nonprimitive and leads to toString; primitive result skips it. Two object returns produce modeled TypeError after both evaluated operands; left thrown17 or two-object failure excludes right conversion. Same owned receiver and copy of exact phase only; no general object hook/authority/proof.

- Exact OrdinaryToPrimitive P 3c895066ba98352f14830489173e14d6fc24a79a / RPC 1d6e9552da16770eecf2218fae9e4e12aab31b30 archived 8/8, ~/esm-v5-recovered.xEu01C/ordinary-coercion-audit.mDpvZb/focus.log, seven held files cmp b0d19940; prepared broad683/683 (195 files/119.27s). Real paired routes preserve no-arg valueOf-first fallback/owned receiver and failure timing; primitive/exotic predecessors tested, same frozen vectors.
- Independent common arithmetic custody d36dace63ea18c6531c70a5494959c0e5dd58521 at ~/esm-v5-recovered.xEu01C/arithmetic-phase-oracle.hFGpdb/rpc. Both harnesses 2/2 across 28 bounded models, five equal-public bad trace controls. Shared ordered operand/start-ready vs conversion, actual projected Receiver/hint, exotic vs zero-argument ordinary fallback, object-skip ordering and abrupt boundary, apply on exact tags; held lane then exact-checks observations. Actual source/byte/role bridge separate; no generalized proof or authority.
- Next shared spec seam: relational operators (<,>, <=, >=) over the same binary operand/call/ToPrimitive machinery instead of new coercion fixtures. Start < vs > with source-owned logged hooks returning string or Number, both expression and observable conversion orders remain left-to-right despite comparison argument swap for > (native distinct operands and known Boolean); left hook abrupt still observes both expressions only, never right hook. Extend one core comparison kernel with ordered primitive-string lexicographic vs Number domain, unordered NaN sentinel before Boolean projection (e.g. NaN <= x is false, not negated false->true). Hold exact same Boolean with lexicographic '10' < '2' vs numeric 1<2 and swapped-hook same Boolean to falsify domain/order. Broader BigInt–Number mathematical compare and abstract equality can follow; keep initial cut clearly bounded, no ambient coercion hooks or general comparison proof.

- Joined arithmetic exact P 3c895066/RPC 3b11dcd47f400ad2b1b624616f89dd528407ea79 archived10/10 at ~/esm-v5-recovered.xEu01C/arithmetic-evidence-audit.nnuVvP/focus.log, both held common files cmp d36dace. Prepared broad687/687 (197 files/117.51s). Exact original source/typed-byte joins and all 28 actual local paired episodes; generic security/admission/theorem not asserted.
- Independent relational checkpoint 9fa7329a35f2b2100fdc46117a140a03213306ea at ~/esm-v5-recovered.xEu01C/relational-oracle.lBreDF/rpc. Node/Bun 2/2 each across 16 native original results, all four operators, lex/numeric same Boolean foil, both unordered <=/>= false. Observable hook/operand ordering stays left→right despite abstract > and <= argument reversal, left abrupt no right hook after both operands; ground early left masks right operand itself. Exact model distinguishes abstract unordered from false (null marker) and wrong compare input roles/domain. No cross-domain BigInt, host or arbitrary coercion claim.

- Exact relational P 31b60e7ee147b515f0c7444db221e7622eb44797 / RPC 679cbed66a2b6d9ed5425924d25aead1d71be14e independently archived 10/10 at ~/esm-v5-recovered.xEu01C/relational-audit.fYJgJQ/focus.log; eleven held files cmp 9fa7329a. Same-pin broad691/691 (199 files/116.81s). 16 actual paired episodes and coercion predecessors, observable left-first preserved despite comparator role swaps and unordered null distinct from false. No BigInt relational, host extension, or generalized proof.
- Independent Equality exact ec96f1071550ef264760a7f226cb843247ef20bb at ~/esm-v5-recovered.xEu01C/equality-oracle.mD4dQA/rpc, both harnesses 2/2 covering 24 exact native outcomes. Strict/loose numeric/string, signed zero, NaN, nullish, bounded BigInt-string/Number incl invalid decimal; two owned objects use identity without conversion even in loose path, strict object/scalar no conversion, loose object/scalar only left default-hint hook after both operand effects. Equal outcome wrong domain/alias trace refused; no ambient hooks or generalized equality claim.

- Equality exact P 2e93d443c7c2c26b527b439920019b98188630bd / RPC 99b7e87385e651a6fdd0190877c44e01b238c64b independently archived 10/10 (5 files) at ~/esm-v5-recovered.xEu01C/equality-audit.Ky0V5W/focus.log, all 15 held files cmp; prepared broad695/695 (201 files/117.43s). Actual paired bounded 24 keeps owner vs coercion routes and hook no-op controls; additional local object-nullish/Boolean and BigInt fraction checks, no generalized equality claim.
- Independently held logical short-circuit exact 74f023f2bd77dea896c70d505729cf83c11a801b at ~/esm-v5-recovered.xEu01C/logical-oracle.ya0FFY/rpc. Both harnesses 2/2, 24 actual native results incl optional and-nan/owned-nullish; left17 abort before decision, and/or both return 0 with different RHS effects, -0 and NaN preserve tags, empty string || evaluates while ?? retains, null/undefined ?? evaluate. Owned a/b objects never use their dormant conversion hooks; alias compares actual retained identity without raw public object. Model separately refuses wrong role or hidden extra effects, no broad semantic proof.

- Logical exact P 8eb94aa44af98cf0ae22593a02c1de5288b00ddf / RPC e3922e7122457af097593d91b1e82dc015924770 independently archived 8/8 at ~/esm-v5-recovered.xEu01C/logical-audit.AGXJgi/focus.log; all 15 held files cmp 74f023f2; prepared broad699/699 (203 files/116.89s). Actual paired 24 and optional falsy/selected-right throw controls; strict retained alias and dormant invalid packet/illegal ?? mix preflight. No host/authority/general proof.
- Independent common Decision phase exact 2bda724ade01ef689d8f31467081c26b85c652dd at ~/esm-v5-recovered.xEu01C/decision-phase-oracle.uOgGLa/rpc. Node/Bun 2/2, 64 held lanes and six unchanged-public negatives. Checks right operand activation, exact retained operand/alias, left-first receiver conversions, reversed comparison roles and unordered Boolean projection before full held relation; exact source/bytes/actual adapters separate.
- Next shared language cut: optional chains over the existing Reference and Call helpers with one explicit chain guard, not another Boolean operator profile. Real bounded owned nullable base plus `base?.[key()](arg())` and `base.method?.(arg())`: first must suppress both key/arg on nullish base, second performs property/descriptor resolution before testing callable and suppresses arg if method missing; successful method must retain receiver through call. Throw from key/getter on non-nullish path prevents arg and propagates; false/0 are non-nullish and must not accidentally skip (use guarded record field returning 0 plus no suffix host lookup if primitive property access not admitted). Strong equal-public undefined foil: actual owned method returns undefined after key/arg markers versus nullish short-circuit before effects; source-invalid dormant syntax and parenthesized chain boundary as static/explicit continuation controls. Scope just in-memory objects/fixed named/computed key and existing trusted owned functions, no broad ECMAScript parity or host grant. Current coverage ledger remains feature-scoped not Test262 or toolchain proof.

- Joined Decision exact P 8eb94aa4/RPC ddae7e20f446bf71df1a0e961c55527afca0fc35 independently archived11/11 incl exact raw/path and earlier profile ring at ~/esm-v5-recovered.xEu01C/decision-evidence-audit.0LuBhV/focus.log, common files cmp 2bda724a. Prepared broad704/704 (205 files/116.72s). 64 bounded paired source+byte traces; wrong equal-result lane refused. No general proof/admission.
- Independent optional chain exact 67cd863b161ec6e9e7166261694fed65ac4139c3 at ~/esm-v5-recovered.xEu01C/optional-chain-oracle.kV2ucn/rpc. Both Node/Bun 2/2 across eight original native results. Nullish base skips computed key and arg; owned b.call undefined resolved first then skips arg; matching undefined+trace but different guard/reference. Live both method styles and grouped expression retain Receiver, throw key17 prevents arg, grouped null ends optional boundary and runs arg then TypeError. Exact owned role and effect falsifiers independent from producer. No broad runtime/host claims.

- Optional Chain exact P c1c1fff19906b0f736d1adad1fd4da6c82a7047f / RPC fb52b4299bee6faf2dd662cbf6116126e241a5b8 archived 6/6 in ~/esm-v5-recovered.xEu01C/optional-chain-audit.Sk78aC/focus.log, all seven held files cmp. Prepared broad708/708 (207 files/117.89s). Actual eight local paired episodes attest base/callable guard, key-throw and grouped-null continuation; live retains Receiver. No whole-language or host claim.
- Independent Logical Assignment exact 69c260c267f5730e03e96c75179cb85c78dbeef0 at ~/esm-v5-recovered.xEu01C/logical-assignment-oracle.dY9vyj/rpc. Node/Bun 2/2 across fourteen exact native results. Retains computed key Reference acquired once; skip on readonly skips RHS and Put; selected RHS may lock descriptor before Put, failing as TypeError even with equal incoming value. Already locked and RHS-lock same result/trace but distinct private descriptor-write origin; ambient effects not needed. Null/undefined activates and signed-zero ??= retains. No general property/accessor/proof.

- Logical assignment exact P 1383b0174635655b93d3cb01ee4ce7a204b53533 / RPC 7d3896211ec08684a0585fd99e1f570398a4c0ce independently archived10/10 at ~/esm-v5-recovered.xEu01C/logical-assignment-audit.Zre9Wt/focus.log incl optional and descriptor predecessor, ten held files cmp 69c260c2. Same-pin broad714/714 (209 files/117.47s). Exact paired fourteen plus test of RHS abrupt after mutation with no Put/observe. Current-descriptor Put failure or lawful skip differentiated; no effect authorization.
- Recommended next scope: common Construct with two closed local classes and simple derived `super`. Reuse ordinary Construct argument/frame/selection and own-data Reference plus TS parameter-property/class initialization evidence, not a class statement exact-output template. Explicit derived receiver cell starts uninitialized, evaluates super arguments before base body, binds only actual object selected by base construction, then derived body gets/writes that same Receiver. Freeze one base, one direct super call, no computed extends, prototype mutation/private/new.target reflection or cross-realm. Native held order marker: super arg logs 1, base writes own v and logs 2, derived observes v logs 3; early `this.v` before super -> ReferenceError without markers/constructor assignment; base throw after its own effect leaves derived cell uninitialized and skips later derived effects. Strong equal result foil base constructor returns a local object literal with same v, downstream derived field/read sees same scalar but substituted receiver identity; this tests selection at the super boundary, not allocation-count alone. A derived *explicit object return before super* is valid without receiver bind; a primitive/undefined return before super fails differently (non-undefined primitive TypeError vs undefined/normal completion requires bound-this and ReferenceError). Add that only if existing Construct return-completion representation can express owned object selection and separate typed abrupt path cleanly; do not require super dynamically on valid early object return or implement a second behavior machine just for fixture.

- Independent Derived Construct authored/native+phase oracle 939f2e5e53418164bf8a9542da9f03cb08aadd78 at ~/esm-v5-recovered.xEu01C/derived-construct-oracle.uYP8FZ/rpc; Node/Bun2/2 each across six original outcomes with separate native identity probe. Final agreed value/n+1 source. Equal [1,2,5]/5 base falling through vs base returning owned replacement; independent probe verifies initial receiver stays value4 when replacement is incremented, and actual selected object equals derived this. Pre-super ReferenceError with []/no arg or base effect; base throw17 after native trace [1,2] and private base write leaves derived slot unbound and no post-super update. Equal public wrong Receiver or early bind refused. Local held fixtures, no candidate edits or generalized class proof.

- Derived Construct P 7dde02c75dc5d92d9603b1169649d237ba283851 / RPC c9f1ff24cb0dd8bc15536a36bf0031b1431f5fda archived 8/8 at ~/esm-v5-recovered.xEu01C/derived-construct-audit.Eud7iN/focus.log, all six original held files cmp 939f2e5. Prepared broad720/720 (211 files/117.19s). Actual same-byte routes check six exact scenarios plus two owned super operands evaluated L→R and failure before receiver allocation. Exact successful replacement vs original identity, pre-super TDZ and base throw.
- Independent derived fields phase/native d87a7e622841d970147f60f73a0877a7255ac2df at ~/esm-v5-recovered.xEu01C/derived-field-oracle.b81XCN/rpc. Node/Bun 2/2 each, four uninstrumented exact fixtures + separate trusted native identity/descriptor probe. Base own value defined before constructor reads it, derived extra defined after super selects/binds exact receiver and before body resumes. Both success [4,5,5]/5, replacement leaves initial untouched without extra; constructor throw17 after base observe4 prevents derived initialization. New fields own/writable/enumerable/configurable. No inherited descriptor/proxy/new.target effects or broad class proof, candidate integration separate.

- Derived fields exact P 17c01b3490a1ac3c704dc2d5972d3df52f44dc97 / RPC 0686cc2507b1feb7c6eea09bc2a73a0648959090 independently archived 11/11 at ~/esm-v5-recovered.xEu01C/derived-field-audit.U0XW8h/focus.log, five held files cmp d87a7e62; prepared broad725/725 (213 files/117.45s). Exact same-byte phases define base field before body, bind replacement then own derived field before continuation; throw leaves private derived field uninitialized; prior Construct paths unchanged.
- Independent closed super.method exact 54f8b78993782b5e8de32ddc53ac90657672ca56 at ~/esm-v5-recovered.xEu01C/super-method-oracle.me8GbM/rpc; Node/Bun 2/2 each across six authored native results and three separate holder/Receiver probe routes. All successes [1,2,6]/5; Base lookup via Derived home for super.method vs Derived lookup via allocated this.method, independent of selected Receiver (replacement or allocated). Argument throws after acquiring reference/callable but before target invocation; model preserves exact reference mode/holder/receiver. No virtual lookup on non-inherited replacement, static super, prototype mutation, or host/ambient proof.

- Exact super.method P 78a2b7f255787dfc0759a304e0764855ca81bcfc / RPC e50b8a4a3af61143665de8dfd5bb243527697fe8 independently archived13/13 incl derived fields/constructor at ~/esm-v5-recovered.xEu01C/super-method-audit.7exo4y/focus.log; all six held files exact cmp. Prepared broad731/731 (215 files/117.74s). Actual paired traces and held phases, extra two operands and abrupt first before method invocation. No general class/prototype authority.
- Independent common Class phase aac9a711ac92d70e6818cd820f4c1d36c2df16ed at ~/esm-v5-recovered.xEu01C/class-phase-oracle.qWOCcU/rpc, checkClassEpisode. Node/Bun2/2 across sixteen existing normalized scenes and four equal-output negative controls. Common check covers uninitialized/selected/bound derived receiver, Base and Derived field timing, holder versus Receiver, exact acquired method/arg; raw actual identities and source/projection bridge separate, no proof.
- Recommend next major frontier: bounded async generator request queue, combining actual existing synchronous Generator continuation/Completion with common owned Promise/reaction FIFO rather than adding class lanes. First cut only authored local async generator with held intrinsic pulse and two early next requests, isolated process-local identities/no external scheduling: both requests actually queued before release, first await blocks second body advancement, explicit first/second result fulfill order and receiver/cursor ownership; pulse rejection settles correct head, next drains completed generator rather than old body. Equal public final tuples under two independent generator owners plus swapped request/receipt must fail ledger evidence. Then exercise `.return()` during suspended await and finally yields (done:false), but not generic AsyncIterator adapters, Promise species, host event-loop parity or stale receipt auth. This reuses separated machinery; Map iterator mutation now covered in older values-specific profiles and would be next alternative (composing common iteration and tagged object keys), not another special class.

- Joined derived class exact P 78a2b7f2/RPC a0118c8ce57878cf6e6c1eb513804d602bee568e independently archived25/25 across nine files at ~/esm-v5-recovered.xEu01C/class-evidence-audit.tXqCPk/focus.log; common held files cmp aac9a711. Prepared broad737/737 (217 files/117.75s), structural-class-evidence-full.log. Exact authored typed bytes, same-public receiver/holder/field evidence and actual paired paths; no registry/proof widening.
- Independent async Generator queued next pin 006c293d2cf75dc4fb03f83c739979e8f1bdb32d at ~/esm-v5-recovered.xEu01C/async-generator-oracle.ZfDwzs/rpc. Both harnesses 2/2, exact authored async function* await pulse/yield4/return6 and two native held cases; two next requests per A/B pre-release, B can complete while A remains pending, fulfilled head yields 4/done:false and queued next 6/done:true, or rejected head 17 and tail own undefined/done:true. Provable private owner and head sequence discriminator rejects wrong head, stale, and same-output substituted yield owner; no native introspection/job-count claim or authorization.

- Async Generator next exact P 15d92ab5ce736a37c94f4e428a3004419940c739 / RPC 945f17c20309c0610a031b1b27ccf434619709e6 archived11/11 at ~/esm-v5-recovered.xEu01C/async-generator-audit.y5FIFp/focus.log; four held files cmp 006c293. Prepared broad744/744 (219 files/118s). Actual common FIFO concurrent-ready order, ownership/receipt constraints, unchanged previous sync Generator. No general async or host.
- Independent async return/finally exact f093549412a9c8a5761f392bf2196547cf859df3 at ~/esm-v5-recovered.xEu01C/async-return-oracle.u5y1T7/rpc; Node/Bun 2/2 across four held original native schedules. first next yields4; #2 return9 or 6 suspends cleanup while #3 next pending. Success settles #2 cleanup yield4 false then #3 retained return value true; normal-next same output as return6 but distinct Completion provenance. Cleanup reject17 overrides pending return then queued next own undefined/done true. Witness denies wrong request owner/head; no runtime authority or job-count generality.

- Pending async return exact P 0062d5ecdae097183b0dce6b840223612f3e7b46 / RPC a4f11db36c88017b243f23e3ebfc0a6c5aa43fe5 independently archived12/12 at ~/esm-v5-recovered.xEu01C/async-return-audit.q74Avk/focus.log, four held files cmp f0935494; prepared broad749/749 (221 files/118.44s), structural-async-generator-return-full.log, not earlier mixed log. Actual /1+/2 typed queues preserve held request/Completion, same public return6 vs normal, native ordering and rejection. No host/wire grant.
- Independent bounded ForAwait/AsyncIteratorClose pin 0a6f26fff1470e865e375280fbcb01be3223c41e at ~/esm-v5-recovered.xEu01C/for-await-close-oracle.KXLduT/rpc. Both harnesses 2/2, six controlled native schedules. Close awaits return before post-loop work and accepts done:false object; body throw17 preserved against same close17 or close18; normal break close17 rejects. Leading first-next abrupt native/model-only yields17 without close/observation. Held readiness confirms only trace [4] and unsettled until pulse, handlers attached under strict unhandled mode. No runtime edits/ambient source/generic async iterator proof.

- For-await exact P dbfb2dc0a624a4e3913e14db3b30b927536a2ac2 / RPC 2304c5c8c01533e830825f32901cf8b3194531c2 independently archived 9/9 at ~/esm-v5-recovered.xEu01C/for-await-audit.dM1lau/focus.log, all five held files cmp; prepared same-pin broad754/754 (223 files/118.83s). Main five local paired episodes use actual unchanged async Generator /2 child with separate close and caller continuations; first-next throw remains native-only, not general adopted syntax.
- Independent common async iteration phase d835d238b28e88c51b24e9a2deb47a71651791c9 at ~/esm-v5-recovered.xEu01C/async-iteration-phase.NNjgi5/rpc. Node/Bun2/2, twelve held including native-only next-throw plus five unchanged-public falsifiers. Checks exact issued request/owner/head, no delivery or settlement while wrong owner/sequence, pending preserved and no continuation before AsyncIteratorClose; done:false object accepted without drain. Normalized owned Generator records have own value/Boolean done, not asserted as a general AsyncIteratorClose prerequisite. Raw bytes/role custody external to checker.
- Next major frontier: reusable local Map intrinsic cursor in common lexical iteration, rather than more async episodes or disparate TS lowering forms. Current live Map evidence is Values-only (5c085880/4705ed15 and 6e2a7aa2/be3e64cc) and doesn't establish common AST/callable integration. Compose closed `new Map(...)`, owned get/set/delete/keys and a bounded for-of cursor; use existing portable tagged object/number key identity, retain Map storage and cursor as private owned values. Falsifier delete+reinsert not-yet-visited key appends and may shift next observed key; integer-looking string and Number remain distinct. Add equal-key/value aggregate twin where SameValueZero signed zero/NaN or two same-shape objects produce same outer scalar but different map slot, appended sequence or cursor owner. Once first path proven, share adapters with Set iterator and for-of precedence. No arbitrary host Map wrapper, weak references, proxies/user iterables, or restrictions on future TS phase. TS runtime front-end is important but already enum and parameter-property cuts and should follow intrinsic/iteration shared seam rather than broaden one-off transformations.

- Joined async iteration exact P dbfb2dc0/RPC 4983a5b214d804441d8eb7abd080af6231320618 independently archived19/19 at ~/esm-v5-recovered.xEu01C/async-iteration-evidence-audit.zIj1NI/focus.log; common checker two files cmp d835d238. Prepared broad759/759 (225 files/118.50s). Eleven actual paired held routes and exact nested artifacts, first-next leading throw excluded from portable bridge. No host admission/proof.
- Independent Map live cursor hold 50f3a01e7c1335630f87c1b62d7336145aa4954c at ~/esm-v5-recovered.xEu01C/map-cursor-oracle.xYmxUM/rpc. Node+Bun 2/2, four exact native routes plus two extra SameValueZero signed-zero/NaN native-only probes. Numeric1 and string1 remain separate, update stays in place vs delete/reinsert appends and skips tombstone; same total17 but ordered trace swap. Same-public foil writes numeric1 before cursor; wrong storage owner decoy equal terminal rejected. Exhaustion cannot revive old cursor after table append. No generic tagged key realization or authority claimed from native-only probe.

- Lexical Map exact P 222b255969b4de1814418fad2acc653f5207b507 / RPC 08ab411245928a2d61f208baecb1029328ac646f archived 8/8 incl earlier scalar/live Map at ~/esm-v5-recovered.xEu01C/map-cursor-audit.deNZvQ/focus.log; all five original held files cmp 50f3a01e. Prepared broad765/765 (227 files/118.99s). Actual paired originals and same-byte tagged -0/+0/NaN overwrite vs string0. Cursor stays done after later add; no general key/object proof.
- Independent lexical Set pin 7f59373e065bfa11051a87c797644f83e7ae334f at ~/esm-v5-recovered.xEu01C/set-cursor-oracle.ymvJeN/rpc. Node/Bun each 2/2 incl four exact original native outcomes. Normalize initial -0 to +0; NaN and zero duplicate retain original slot; numeric2 delete/readd appends; numeric0 and string0 separate; scalar values rather than pairs, postdone add cannot revive retained cursor. Same-public prior duplicate add foil and wrong storage/slot and non-revival corruptions refused. No object identities beyond named storage or host scope.

- Lexical Set exact P a2cdbb7d1ad6e41929b54003f250506dffe8fca5 / RPC 3be88debda389665d13065806c409bb38a8ca4f3 independently archived13/13 at ~/esm-v5-recovered.xEu01C/set-cursor-audit.Dgtc4r/focus.log, five held files cmp. Prepared broad770/770 (229 files/118.84s). Common ordered Map/Set cursor shared and strict NaN unrelated no-match differentiated from SameValueZero key match; tagged native held, no general collection admission.
- Independent owned identity collection pin c6de6f15184181b2f9d762e80f677ac6d9883fb8 at ~/esm-v5-recovered.xEu01C/identity-collection-oracle.D6rXhe/rpc. Both harnesses 2/2 across four exact native cases plus distinct-object/alias probe. Equal record shape never implies identity. Map same [4,4,8]/8 despite update alias(left) vs right. Set same [4,4,2]/2 despite right retained vs moved after delete/reinsert, alias dedupes left. Postdone append not revival. Private owner ID/tag and raw scalar projection, not JS host object over wire or generic authority. Falsifies outsider storage with same values.

- Exact owned identity P 7a60a69e5898b0b79fca9210cd18115869cb7eec / RPC 08b60f93c4e96d25ad820920cc936aaaab4089d3 independently archived12/12 at ~/esm-v5-recovered.xEu01C/identity-collection-audit.JWXeRK/focus.log, five held files cmp c6de6f15, prepared broad775/775 (231 files/118.72s). Original candidate separately asserts alias-before-third raw order then projects into held allocation grouping; actual paired keys refer to independent exact allocated roles, no host object transmitted.
- Common collection phase hold e7fcf4ebdb1b91fea9aa48f2f094444f19f82ca4 at ~/esm-v5-recovered.xEu01C/collection-phase-oracle.rWJuZv/rpc. Node/Bun 2/2, sixteen scalar/identity cases incl grouped/original and exact-source alias-before-third identity chronology, four same-output false-slot/owner/liveness controls. Shared explicit tombstone/append/update/retain/next/owned alias verification; source/bytes/raw adapter independent, no new admission/proof.
- Recommend next cohesive semantic family: reusable owned ArrayBuffer/typed view aliasing and byte-scalar semantics. Historical DataView and resize lanes (98acd3e2/b067bb00, 40d6a59a/b4b13731) show private memory evidence but not common lexical/module call composition. Start one fixed tiny ArrayBuffer, two overlapping locally owned DataView/Uint8Array views, literal offsets, writes/reads through normal lexical operators or known intrinsic call, frozen bounds, no import of host buffers/ArrayBuffer transfers, no shared memory/resizing initially. Controlled native: DataView setUint16(0,0x0102,false), one owned byte view write aliases byte1 and changes observed Uint16, equal-scalar foil reads a genuinely distinct same-byte buffer and model rejects owner swap; out-of-bounds DataView read throws RangeError whereas bounded typed index read yields undefined and no mutation. Reuse canonical tagged scalar and Reference/Call coercion order; then optionally resize/fixed-vs-tracking. JSON stringify lacks prior evidence but is alternative only once tighter reusable object OwnPropertyKeys/get/order and toJSON/replacer policy are explicit; buffer cut avoids whole serializer/host-sprawl and better leverages known historical mechanisms.

- Joined collection exact P 7a60a69e/RPC 0b51f369356e14336af045c8d4afbc246066375a independently archived17/17 across six files at ~/esm-v5-recovered.xEu01C/collection-evidence-audit.iTHgUN/focus.log, both common held files cmp e7fcf4eb. Prepared broad780/780 (233 files/119.06s). Twelve actual normalized paired scenarios, seven exact canonical artifacts, identity alias-before-third source chronology checked. No authorization or general proof.
- Independent structural Array hole exact 6e6236b0fde18d52ae6551fa2cb11fe84ff3fed2 at ~/esm-v5-recovered.xEu01C/array-hole-oracle.QdLFVt/rpc; Node/Bun2/2, both exact native branches plus own-presence probe. Delete middle element vs write own undefined yields exact same [4,undefined,6,3]/17 with preserved length, actual also gets Object.hasOwn privately. Different own slot, original cursor, and tags needed to attest semantics; not array growth or generic host proof.

- Array /1 exact P fd156b08263cdfcf7ea8984cbcd16a6cec10a013 / RPC 5fc6e9e161f9a539ad8a99843f8753afa1775804 archived9/9 incl lexical Map at ~/esm-v5-recovered.xEu01C/array-hole-audit.vvhQ5j/focus.log, four held files cmp, prepared broad785/785 (235 files/118.74s). Actual paired hole vs own undefined retains exact slot/length and same value iteration, no authority.
- Independent Array length/cursor 042ebf6bc4eae7c739af2b67ed82dcd0c21ad8d6 at ~/esm-v5-recovered.xEu01C/array-length-oracle.V7ZsgU/rpc; Node/Bun2/2, two exact native and separate own-index probe. Retained cursor already advanced once; shrink 4→2, optional grow→4 yields holes rather than original 6/7, final length6 after exhaustion never revives cursor. Private descending index3→2 deletion discriminator, native only lawful absence/iteration effects; no descriptors obstructed deletes, no general array proof.

- Live length /2 exact P 78ba21ef2d628df6804d0dfd791a26548ce1a4d4 / RPC 8e69ebac2139b9c14fe99c8aa10b578988b21e80 independently archived9/9 at ~/esm-v5-recovered.xEu01C/array-length-audit.nRrtWb/focus.log, all four held cmp. Prepared broad789/789 (237 files/119.40s). Actual local same-byte shrink/grow ordering, alive vs done cursor, early source length/slot commitment and prior /1 exact.
- Independent blocked ArraySetLength exact de4a5da7ff86595e4d1963208c4c786ef320b2ca at ~/esm-v5-recovered.xEu01C/array-blocked-oracle.97xmvQ/rpc. Both harnesses 2/2 incl eight controlled native endpoint combinations and one native separate caught descriptor check. Shrink target0 blocks nonconfigurable1, commits length2 and indices3,2 remain deleted. Reflect false vs strict TypeError before observation; separate result-free failed shrink and literal target2 successful same [2,4,5]/17, private difference exact. Model refuses restoration, wrong length, and same-value wrong blocker authority; no generalized descriptors/proof.

- Exact partial ArraySetLength P de971e811bfa0ee5aeefff82cd0e9b7723e36ba3 / RPC 6dca6a7702770b0869f9665fe0a5765e0e02d7c8 independently archived13/13 incl indexed/live predecessors at ~/esm-v5-recovered.xEu01C/array-blocked-audit.nQyJcH/focus.log; seven held files cmp. Prepared full793/793 (239 files/119.62s). All eight exact paired bounded schedules, wrong restoration and case bound reject; previous vector bytes retained.
- Shared Array phase pin 0d312d4255c9df410014a649f356a57654be73a3 at ~/esm-v5-recovered.xEu01C/array-phase.OFJ6Zr/rpc. Both harnesses 2/2 across twelve held and five same-output falsifiers. Reconstruct exact owner/own slot vs absent, live pointer and terminal, descending deletes, blocker+1 commit, false vs strict TypeError; exact lane comparison denies equally projected direct shrink. Actual raw and source bytes remain separate checks, no authority nor general proof.
- Next buffer integration: shared lexical New/Call and owned ArrayBuffer plus DataView/Uint8Array views, one fixed four-byte buffer and trusted small literal bounds. Primary source writes d.setUint16(0,258,false), then byte view[1]=3, observes d.getUint16(0,false)===259 and byte0/1 =1/3; twin variant equal public after writing separately owned copy to 259 but DataView points to different buffer (observable source memory after a separate write probe, private allocation+offset identities retained). OOB DataView getter RangeError vs typed index undefined should be separate cut if exception transport type unsupported; retain integer index offset and capacity in private role. Reuse historical bounded DataView codec/storage evidence and current lexical/reference/effect phase, no arbitrary host buffers, shared memory, transfer or resizable features in this cut.

- Joined Array exact P de971e81/RPC f1787d86 independently archived11/11 at ~/esm-v5-recovered.xEu01C/array-evidence-audit.nPD4wC/focus.log, common held pair cmp 0d312d42; prepared broad797/797 (241 files/119.22s). Exact paired source/byte/slot evidence differentiates normal target2 from blocked commit2; evidence not admission or language proof.
- Independent fixed owned Buffer/View exact 0442029cbca849c06ff15206a4a4775d89569453 at ~/esm-v5-recovered.xEu01C/buffer-view-oracle.xNg430/rpc: both harnesses 2/2, four original native outcomes. Uint8Array and DataView overlap ownership, little-endian set258 writes [2,1], byte write1=3 yields little770 vs big515; disjoint stays258. Same public swapped-buffer ownership foil. Typed byte OOB own undefined projection vs DataView getUint16(3) RangeError after prior observations and no new effects. Native scalar-only, exact private backing bytes independent; no host/shared/resizable/transfer claim.

- Fixed owned byte storage P 17e9092fc0b422807782f4f5472edcd8172e0baa / RPC e43e913a65edb1cfca0dfa14a84bd10dfc74e5b6 independently archived9/9 incl historical DataView/resize at ~/esm-v5-recovered.xEu01C/buffer-view-audit.RbuxTC/focus.log, five held cmp. Same-pin broad801/801 (243 files/122.66s). Paired actual raw storage reads and different OOB semantics; closed typed private ownership.
- Independent resizable Uint8Array hold 3723a4c7644f975802ffd677d569b8e0696400e8 at ~/esm-v5-recovered.xEu01C/resizable-view-oracle.vXYbqq/rpc. Both Node/Bun harness2/2; direct native Bun driver also exactly matches Node observations all four routes and independent DataView OOB TypeError/length geometry probe. Shrunk fixed OOB length0/undefined ignores write, tracking length1 writes surviving byte, growth restores fixed geometry and zeros discarded bytes. Exact same public read-order foil private fixed-vs-tracking and lost byte accounting. DataView probe native-only, no claims over host, shared buffers or arbitrary resizing.

- Resizable exact P 73d96efdf802231cd00221867d8d7f2f5856547a / RPC d485877f0093b419a369e53caf6e8ee21984c03c independently archived11/11 at ~/esm-v5-recovered.xEu01C/resizable-view-audit.eP4v6h/focus.log, five held files cmp 3723a4c7; prepared broad806/806 (245 files/119.63s). Actual paired paths geometry/ignored write/discard and regain; old fixed /1 artifact unchanged. No portable external buffer authority.
- Independent fixed transfer exact 6dedc721f66ede8d47255306a52c7068c47cd797 at ~/esm-v5-recovered.xEu01C/byte-transfer-oracle.m14Kks/rpc; Node and Bun harnesses 2/2, direct native scripts byte-identical for 6 authored combinations plus caught negative probe. Transfer preserves min bytes, expansion zero fills, truncated byte9 lost, new physical fixed owner and old detached/length0/undefined. Invalid -1 RangeError does not allocate or detach, separate native probe confirms [6,0,9,0]. Same public wrong owner/detachment tamper denied. No SharedArrayBuffer, external host source, arbitrary transfer/resize proof.

- Exact fixed transfer P c9f1a08ee6233ec6d269070eef7008a8ed0ec176 / RPC 93aab17262ecf0c8bc0b895c14523ccf45bc5f0e independently archived11/11 at ~/esm-v5-recovered.xEu01C/byte-transfer-audit.wBzzZF/focus.log incl held plus fixed/resize predecessors, six held files cmp, prepared full811/811 (247 files/119.91s). Worker same-pin focused14 Node/17 Bun with new candidate; actual paired six exact, min copy/failure unchanged plus previous byte vectors.
- Shared byte lifecycle 85ef4f5e08144ede9eb60ed5c158c2667ff5871b at ~/esm-v5-recovered.xEu01C/byte-phase.GIi71T/rpc; Node+Bun2/2, 14 frozen modeled + four same-public negatives. Independent backing byte ledger, geometries, min copy/fresh owner/detach and failed old intact, exact held metadata reads separately. No runtime imports or authority.
- Next high-leverage family closed JSON stringify as a reusable owned serializer, not another memory variant: existing ordinaryOwnPropertyKeys/descriptor/copy logic and Array own-hole/undefined tags, and exact special Number encoding already exist. First cut closed own enumerable numeric/name string keys and nested arrays only; order numeric indices then string insertion, omit object undefined, turn array holes/undefined/NaN/Infinity into null, -0 into 0. Compare equal output hole vs own undefined while trace observes actual index Get/presence, and scalar order foil via object declaration order. Tiny authored source assembles object with numeric-looking keys and nested sparse array, calls fixed modeled language JSON.stringify, never actual host object in portable path; no cycles/proxies/toJSON/replacer/getter in first cut. Later separately model Get-before-replacer, active ancestor cycle vs repeated alias, and well-formed escaping via native oracle.

- Joined byte exact P c9f1a08e/RPC fbc157af independently archived12/12 at ~/esm-v5-recovered.xEu01C/byte-evidence-audit.tM7hTb/focus.log, two common checker files cmp. Prepared broad815/815 (249 files/119.51s). 14 exact native-held/actual paired processes, private backing/geometry/old attached failure checks, no scope admission/proof.
- Independent closed JSON stringify pin cf411f838a57494d4c493ec4bd1b9bb10d647ca3 at ~/esm-v5-recovered.xEu01C/json-stringify-oracle.RiHg9e/rpc. Both harnesses 2/2, four exact authored native cases plus separate native-only duplicate insertion, Infinity, numeric-key probe. Root object owns nested fixed object/Array keys; numeric indices sort ahead of insertion names, object undefined omitted, sparse hole vs own undefined gives same exact string with different presence, NaN→null and -0→0. Held lexical bytes and exact per-role gets/omit/token events independent, no native JSON delegation in runtime or arbitrary host object/getter/replacer claim.

- Closed JSON.stringify exact P 93b0908c/RPC 07762b27 independently archived8/8 at ~/esm-v5-recovered.xEu01C/json-stringify-audit.16zOhj/focus.log; all five held files cmp cf411f83; prepared broad821/821 (251 files/119.66s). Actual paired shape checks including own hole/undefined, key order, negative zero and separate bounded escape/Infinity witness, no JS host stringify delegate or data admission widening.
- Independent JSON.parse exact 4537000c55f89e7ea2b26910ff40f1d86ff3f10e at ~/esm-v5-recovered.xEu01C/json-parse-oracle.h2TvR1/rpc. Node+Bun2/2 incl eight authored native combinations and separate signed-zero/ordering probe. Duplicate b replaces in first insertion slot, numeric1/2 first output despite source, negative zero retained in both owned member and array until serialization; escaped x/duplicate foil same bytes. Malformed missing brace throws before owned materialization; staged prefix expected relation separate from raw failure if adapter only emits start/abrupt. No reviver, host evaluation, or generic parse proof.

- JSON.parse exact P 69941ee961a02a38ac639918d8c649a09492e5ce / RPC f114cfe0e331340261a7ce72bf462e6c0af02ac0 independently archived11/11 at ~/esm-v5-recovered.xEu01C/json-parse-audit.7YnGft/focus.log, original seven files cmp exact; prepared broad826/826 (253 files/120.23s). Actual malformed parser tape records staged prefix with no committed runtime allocations; exact duplicate/negative-zero/escape phase proven for bounded literal input only.
- Independent reviver current pin 77143db9e15bdc52ecd1875e819748ac69e377f0 at ~/esm-v5-recovered.xEu01C/json-reviver-oracle.iICPmB/rpc. Node/Bun2/2 six original exact native; separate native holder probe visits drop, list 0/1, list, keep, wrapper ''. Child return undefined deletes array slot (true hole) or object field; foil replacement null same packed bytes; throw at keep stops root/remainder. Root callback returning undefined returns undefined WITHOUT deleting wrapped root member; separately verified native closure-captured holder retains own ''. Model explicit root final return vs parent application. No context.source, unrestricted host callback or generalized proof.

- Reviver exact P 2ae3b4f293e1dc927e49cb934d688af7c8c3e7ef / RPC ce9c9e6f3e53fdf5fb852a11b70b9c0d0ba1c11a independently archived16/16 across six files at ~/esm-v5-recovered.xEu01C/json-reviver-audit.k5enga/focus.log, all six current model/native files cmp 77143db. Prepared broad831/831 (255 files/120.09s). Six actual paired original episodes; root wrapper keeps empty-name slot even on undefined root result; exact child traversal/owner and throw boundary, right native controls. No context.source or generic callbacks.
- Common JSON normalized phase pin 329e235c34559ec2f36e80b19db23f98b4028a48 at ~/esm-v5-recovered.xEu01C/json-phase-oracle.kGu7dF/rpc. Node/Bun2/2 across 18 bounded states and six unchanged-public negatives; shared staged vs committed parser, duplicate first slot, frozen key traversal/own hole, root vs child reviver. Detailed source/tape/tag identity rests on exact raw bridge and held lane models; not proof/auth.
- Major integration frontier option: build one common compositional AST→portable section across existing owned source families rather than another JSON lane. Strong thin slice ESM exported owned derived class imported by local fixed caller, parameter property lowered from original .mts independently, live module scalar observed by legacy lexical call, native emitted ESM compared to real portable+Cap’n. Use existing closed module resolver, structural class Construct, local slot/field and source emission verifier; no host resolution. Stress exact same numeric outcome if two shape-equal exported class bindings or alias imported, require defining-module/field-owner evidence; abrupt Base prevents Derived field/publication. Equally important ceiling: 800+ test count is mostly bounded variants and exact closed grammar, not whole TS/ESM. A feature-by-entrypoint matrix with locality/negative, independent native oracle, typed-byte bridge and proof flags distinguishes completed scope from unsupported cases while allowing the pilot to partially fail in a way that guides architectural unification. Pin practical subset and do not infer wider support from one joined example.

- Joined JSON exact P 2ae3b4f2/RPC ff1f05d0 independently archived14/14 at ~/esm-v5-recovered.xEu01C/json-evidence-audit.na2DvH/focus.log, two held common files cmp 329e235c. Prepared actual broad835/835 (257 files/119.93s). Shared 18 source/byte/native-held phases incl array hole, duplicate first slot/escaping, malformed no materialize, and root reviver return separate from parent application. No unrestricted parser, decorator, or host admission.

- Independent bounded structural ESM matrix cbd8ce693b978d93853456f36bc4ff14aad260c5 at ~/esm-v5-recovered.xEu01C/esm-matrix-oracle.dsaTA8/rpc. Node/Bun each 2/2 over eight original native source graph+held pulse combinations. Closed three authored modules: shared-DAG evaluates state once with awaited provider; near twin alias reads actual state.right vs state.left but same [1,7,13]; independent sibling publishes [1,7] while provider waits, reverse [7,1], shared side initially [1]. Reject17 blocks actual dependents, retains completed independent sibling, never publishes entry. Native host readiness is observational, no exact microtask claim. Finite role/graph oracle independent, no cycle/host resolver/registry support inferred.

- Parametric ESM DAG P 609f8685b2a313b6862c3a00d91a4626fdf2e79f / RPC 391b6fc8f3c8f08a8ce55c4ccd7d3f510723d653 independently archived6/6 at ~/esm-v5-recovered.xEu01C/esm-matrix-audit.ymj226/focus.log; fifteen held files cmp. Prepared broad841/841 (259 files/120.79s). Actual neutral/local transport covers eight portable paired lanes with real held shared vs independent source graph and exact live alias. No cycle/async-host parity.
- Independent synchronous structural SCC exact 52a0dd7568f02d0a81b3cb9846bbe46356071858 at ~/esm-v5-recovered.xEu01C/esm-scc-oracle.PE2xCM/rpc: Node/Bun2/2 harness across five controlled native deferred/early/explicit/sibling-first/sibling-last. Two-module cycle has hoisted peer read and untouched entry live slot until initialization; earlier peer access throws TDZ but explicit17 separate origin, late reads observe4 then6. Ordered sibling earlier runs [9,1] before rejection vs later never runs [1]. Same outward early/sibling-last insists true graph/cell ownership; bounded plain sync only, no async SCC or generic loader.

- Sync SCC P 91307af2e4977fb4d430040115cb23647a4707b7 / RPC 82aa1adad7937f29b45b694d4c1b05ffbf63caa8 independently archived9/9 at ~/esm-v5-recovered.xEu01C/esm-scc-audit.YvMoOf/focus.log, 15 held files cmp; prepared broad846/846 (261 files/121.20s). Three-member control and preeval async SCC refusal in predecessor; known DAG bytes unchanged.
- Independent one-pulse async SCC hold 594e72f5d31f50a2a40cff64602ad963b64c930a at ~/esm-v5-recovered.xEu01C/esm-async-scc-oracle.gJh1Lx/rpc. Both harnesses 2/2 using eight Node native children; direct Bun native six agree, side-last diverges: Node pending [1,9], fulfills [1,9,2,4,6], rejects [1,9]; Bun pending [1], fulfills [1,2,9,4,6], rejects [1]. Scoped spec inference ECMAScript 2026 InnerModuleEvaluation traverses later requested sibling after suspended peer rather than awaiting inside graph loop. Peer body-complete then entry ready/root component-complete; no entry export while held; reject-await17 vs source-throw23 after pulse separate, no claims of host timing or Bun parity. No multi-await/loader/deadlock scope.

- Async SCC exact P b2068416fa5520cc10dc62c113b696cf8dbce5f5 / RPC ea02fe99cf54925efd51fafa6d7c11a225970c8a archived11/11 in ~/esm-v5-recovered.xEu01C/esm-async-scc-audit.7SKBK2/focus.log; all fourteen held files cmp. Prepared same-pin broad850/850 (263 files/121.71s). Both actual local routes follow Node eight authored and scoped ECMA graph inference; Bun direct six only, two known side-last outcomes excluded from portable projection and documented. Retained root rejection after held sibling body settlement and exact former bytes; no generalized TLA cycles/host scheduling.
- Common parametric ESM graph phase e4e17d0b7decc4e8dbb3064b1f407d5bb0e778e2 at ~/esm-v5-recovered.xEu01C/graph-phase-oracle.PZYVy0/rpc. Both harnesses 2/2, all 21 original bounded Node-held models and four same-output false graph/binding/wake/reject traces. Independent common graph/cell state project with exact role model; Bun side-last divergence remains observation not a valid portable witness. Exact source-map/byte/raw transport remains separate; no broad proof/auth.
- Next reusable edge: named indirect re-exports in the parametric binding resolver before adding .mts class imports. Minimal closed three module graph: state exports live mutable left/right values then after held awaited cue writes both to6, middle re-exports one as selected; entry imports selected from middle plus state direct read, observes both. Alias swap to state.right equal outward but defining slot differs; missing re-export or wrong exported name fails linker phase before initializers/effects; install real indirection not copy. Reuse current closed resolver/scheduler and historical ResolveExport (separate sidecar evidence), preserving source import visit order and owned live binding. Then star conflict with same-target diamond vs ambiguous independent sources; first isolate named alias without dynamic/host resolution.

- Joined graph exact P b2068416/RPC 05b343ee independently archived13/13 at ~/esm-v5-recovered.xEu01C/graph-evidence-audit.6OHla0/focus.log, both common hold files cmp e4e17d0b. Prepared full854/854 (265 files/121.97s). All 21 actual original graph outcomes source/immutable-plan/held and private queue phase verified; earlier known side-last native Bun divergence remains scoped, no general loader/proof.
- Independent named re-export exact f536d1b9590760264085e95616dcfa03159e558e at ~/esm-v5-recovered.xEu01C/esm-reexport-oracle.tEMmx6/rpc. Node/Bun harness2/2 over six original Node native routes. Closed entry/bridge/state reexports left/right aliases via exact ownership; one held provider and direct+indirect locates same state instance, same [1,7,12] public with different selected live slot; reject leaves [1], missing name raises SyntaxError before any init/pulse. No stars, namespace enumeration, external resolver or generic authority claim.
- Next dynamic parametric registry: entry starts literal imports of installed owned state and side concurrently; side statically imports same state. Real common closed linker/registry must share one held state evaluation/live cell across direct dynamic vs transitive static routes, with distinct request continuations. Side cannot evaluate during held state; after fulfillment both resolve, rejection reaches both and no side/export or fabricated namespace. Same-output second definition foil select distinct live source cell; decline host/module-path user input, cycles, dynamic constructor or dynamic-target loading. Distinct from earlier standalone cached or static-eager probes: actual async DAG scheduler and graph plan owns dependency and publication.

- Named re-export exact P 0eff248a66ba14c624f3354a57e60fd1663ca38e / RPC fb804d28737b9bb05318a5c9aef040aa48fe32e8 independently archived4/4 at ~/esm-v5-recovered.xEu01C/esm-reexport-audit.jbiz5w/focus.log; all 12 held source/support files cmp f536d1b9. Audit cwd isolated archive rpc/experiments/durable-follow-up; exact command ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" bun test structural-esm-reexport-oracle.test.mjs structural-parametric-esm-reexport.test.mjs. These selected tests use only adjacent hand-authored Node modules and same-byte in-process MessageChannel Cap'n, no external service, host loader path or credentials. Existing prepared scoped broader footer 858/858 (267 files/122.03s) was read, not rerun here; root broad/auth/network tests quarantined and never run by this audit.
- Independent direct dynamic plus transitive static provider exact 1d044155bab34ee9f1f8f403c00077c0d2ff01b7 at ~/esm-v5-recovered.xEu01C/dynamic-provider-oracle.SvDsW8/rpc. Executed only from isolated rpc/experiments/durable-follow-up: DO_NOT_TRACK=1 bun test structural-esm-dynamic-provider-oracle.test.mjs and DO_NOT_TRACK=1 node --test structural-esm-dynamic-provider-oracle.test.mjs, both 2/2; two controlled success Node subprocesses resolve hard-coded local adjacent authored fixtures, bounded strict unhandled mode and PATH-only env; no network or credentials. Shared state runs/pulses once despite concurrent direct state and transitive side dependency. Later cached request same result18 despite state/side defining owner false route. Rejection is independent model only for native side (no unhandled listener); actual candidate expected separate graph failure and request delivery, no late import/publication. Implementer reported candidate smoke scoped only from scratch rpcgit/experiments/durable-follow-up with DO_NOT_TRACK=1 ORDINARY_PROGRAM_CUT_ROOT="$R/primGit/experiments/inline-program" node --test structural-parametric-esm-dynamic.test.mjs and matching bun test; local authored modules and socketless MessageChannel only. Do not use repo-root tests or credentials.

- Dynamic shared registry exact P 5d717451ce6037b8820fff14b6bd6aedd5e91be3 / RPC ff7b5ed60bfcca107f2174faa5381019fbdb81f3 isolated archive ~/esm-v5-recovered.xEu01C/dynamic-provider-audit.8J7UnH (all nine held files cmp 1d044155). Commands executed only with cwd its rpc/experiments/durable-follow-up: DO_NOT_TRACK=1 ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" node --test structural-parametric-esm-dynamic.test.mjs and identical env with bun test structural-parametric-esm-dynamic.test.mjs. Both 4/4: exact paired success, model rejection, AST bounds and duplicate request sharing controls. Native success uses adjacent authored modules only; reject native not executed. Private carrier socketless MessageChannel to own fixture, not an endpoint, no external service, credentials, root tests or full rerun. No scoped broad footer independently identified during audit.
- Reusable next named/star resolver: bounded four enrolled modules (explicit cap increase from prior three, no host expansion): entry imports named x from barrel; barrel star re-exports provider A and provider B; B either named re-exports A.x (identical underlying binding through two paths, not ambiguous) or owns its own equal-valued x (ambiguous despite same value). Require failure before any initialization/effect for explicit named import in ambiguous lane; positive A once with x tied to owner, B indirect edge retains original and mutations reflected. Exclude namespace synthesis initially (ambiguous exported names omitted is separate contract), no loader/reflection/host. Optional explicit named override on barrel should outrank stars only after resolving same-vs-distinct binding with current parametric registry. This ports existing historical finite ResolveExport, rather than inventing external artifact discovery.

- Dynamic shared registry prepared scoped footer is 864/864 (269 files/122.54s), ~/v6-reverify.3tvC2I/structural-esm-dynamic-provider-scoped-full.log. Read terminal only; not rerun. Separate named reexport actual scoped-footer path is structural-esm-reexport-scoped-full.log, 858/858.
- Independent common parametric registry relation ff9eb789717f4817d9777ce4a2014e25a84a5af6 at ~/esm-v5-recovered.xEu01C/registry-phase.WC9LBL/rpc; executed DO_NOT_TRACK=1 bun test structural-esm-registry-phase-oracle.test.mjs and DO_NOT_TRACK=1 node --test structural-esm-registry-phase-oracle.test.mjs from checkout's experiments/durable-follow-up only. Both model-only harnesses 2/2 incl ten frozen named/dynamic source scenarios + five same-outward false provenance controls. Verifies entry named reads original defining cell, provider no repeat/reuse correct graph state, request-ready/reject only after terminal proper owner, no new requests after failure. Reexport missing preeffects and wrong cached alias/early readiness denied. No endpoint, host tool, external network, credentials or repo-root. Candidate byte/raw adapter independent. Planned star shape unchanged (four closed local modules, shared identical resolution vs independent equal-value ambiguous) and not implemented.

### Exact parametric ESM registry evidence + independent star witness
- Registry evidence RPC `d3057ff2cb63e799c16de06c64ee0d0bf1ad0681`, P `5d717451ce6037b8820fff14b6bd6aedd5e91be3`: archived isolated `~/esm-v5-recovered.xEu01C/registry-join-audit.o55P6G`, cwd `rpc/experiments/durable-follow-up`; executed only `DO_NOT_TRACK=1 ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" node --test structural-parametric-esm-evidence.test.mjs structural-esm-registry-phase-oracle.test.mjs` and the matching `bun test` with same explicit filenames/env. Both 4/4; 17 original canonical plans and 29 paired socketless MessageChannel episodes. Prepared separately scoped log `~/v6-reverify.3tvC2I/structural-esm-registry-evidence-scoped-full.log` terminal footer 866/866 (270 files, 122.80 s), read only, no independent broad rerun. No external endpoint, credentials, or root/network/auth tests.
- Actual join negative replays refuse same-result complete source/artifact swap, correct source with wrong canonical bytes, generation/ticket mismatch, wrong named defining owner and cached namespace origin, wrong import delivery target, and altered held settlement despite internally consistent queue payload. The evidence is scoped to local held cases; dynamic rejection modeled, no native equivalent asserted, and prior Bun SCC side-last divergence explicitly remains outside native agreement.
- Independent star pin `93729ea5395c3d03859c609e50e923030ce5655f` at `~/esm-v5-recovered.xEu01C/esm-star-oracle.SYvKWQ/rpc`, named `structural-esm-star-oracle.test.mjs` under `experiments/durable-follow-up`, `DO_NOT_TRACK=1 node --test` and `DO_NOT_TRACK=1 bun test` each 2/2, each running six controlled adjacent native replays (3 lanes × Node and Bun); pure private relation separately rejects wrong defining owner, aliased route shortened or prelink eval. Shared slot and explicit override both produce [1,2,6]/6 yet route to left versus right identity. Distinct equal-valued cells are ambiguous at link with SyntaxError and zero effects. No runtime candidate modifications by independent worker; no generic star, host resolution, or formal proof claim.

### Bounded star /4 audit and independent ResolveExport cycle witness

- P `b51349fb5389543bb14426cdfb392a59ace50734` / RPC `1f720d854afb93835b44eb77fc962a02a817ead5`, archive `~/esm-v5-recovered.xEu01C/star-cut-audit.eaYpzK`, cwd `rpc/experiments/durable-follow-up`. Ran only `DO_NOT_TRACK=1 ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" node --test structural-parametric-esm-star.test.mjs structural-esm-star-oracle.test.mjs` and matching `bun test` with same environment and named files, each 4/4. Fixture uses local native authored modules and socketless MessageChannel. Matched direct/indirect same defining slot; equal independent definitions ambiguous before held effects; explicit different owner wins. /4 rejects default-through-star and cyclic graph, does not reject unqueried ambiguity. Scoped sibling log footer `~/v6-reverify.3tvC2I/structural-esm-star-scoped-full.log`: 870/870 across 272 files, 123.19s, read only; no duplicate broad, no root/credentials/service.
- Independent ResolveExport finite graph/model + 6 authored native graphs: `c392219ce50db7714a08cce1f7f4e93d6c4fc23a`, `~/esm-v5-recovered.xEu01C/esm-star-cycle-oracle.nFXxGP/rpc`. Only `DO_NOT_TRACK=1 node --test structural-esm-star-cycle-oracle.test.mjs` and matching `bun test` in `experiments/durable-follow-up`, both 3/3 (each drives 12 finite local native invocations). Cyclic query skips exact repeated module/name then C resolves, initialization [2,3,1,6]; direct child ambiguity blocks later direct same-valued C and all initializers; exact explicit override resolves C but still evaluates D and B, [3,4,2,1,6]. Indirect chain [3,2,1,6]. Missing cyclic and default through star fail pre-init (default native-only for planned candidate). Pure model distinguishes revisiting module under a new export name from revisiting exact query; models shared-binding route with reused visit set and rejects false owner, missing repeat and pretended evaluation. Independent proof scope finite, not kernel or full JS/ESM; no candidate edits.

### Post-reconnect exact /5
- Verified prior ledger `ea4ccea921577b160541dd945d5493b8d28674f0` intact; exact P `9b26f578e94e6830be73ccfa63c93ab352ddf977` and RPC `f956e5fe4cdecc3b07708bdfac212aad0cbf2df8`. Isolated archive `~/esm-v5-recovered.xEu01C/resolve-audit.0ZbG2d`; cwd `rpc/experiments/durable-follow-up`; only `DO_NOT_TRACK=1 ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" node --test structural-parametric-esm-resolve.test.mjs structural-esm-star-cycle-oracle.test.mjs` and corresponding `bun test`; both 6/6. Local authored fixtures and socketless MessageChannel. Independently read prepared `~/v6-reverify.3tvC2I/structural-esm-resolve-scoped-full.log` footer 876/876, 274 files, 123.68s, no broad rerun or repository-root/auth/network/credential path.
- Coordinated separate /4–/5 evidence crosschecks with candidate worker: wrong repeated module/name, missing ambiguous-child propagation under same public SyntaxError, or accidental resolution of precedence-shadowed star dependency even though evaluation still legitimately runs it; separately malformed dormant original declarations and valid source with different canonical bytes. Candidate join not claimed or verified at this checkpoint.

### Exact /4–/5 star evidence and baseline provenance
- RPC `d0ba8e92e9ccfc190695bbacf547122d29ac0f19`, P `9b26f578e94e6830be73ccfa63c93ab352ddf977`. Isolated archive `~/esm-v5-recovered.xEu01C/star-evidence-audit.UAyIm5`. Cwd `rpc/experiments/durable-follow-up`: `DO_NOT_TRACK=1 ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" node --test structural-parametric-esm-star-evidence.test.mjs structural-parametric-esm-resolve.test.mjs structural-parametric-esm-star.test.mjs` and matching `bun test`: both 7/7; local authored tests and MessageChannel. Prepared read-only scoped broad footer 877 pass / 1 fail (878 across 275, 126.73s), not green.
- Both Git provenance source and test byte-identical on prior RPC `f956e5fe`; separate archived candidate and baseline, in each archive's `experiments/durable-follow-up` cwd, `DO_NOT_TRACK=1 INLINE_PROGRAM_YAML="$HOME/projects/primitives.org.ai/node_modules/.pnpm/yaml@2.8.2/node_modules/yaml/dist/index.js" ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" bun test test262-provenance.test.mjs` each 1 pass/1 fail at same line126 first metadata load. Exact wrapper says local Git object unavailable or read limit exceeded; root cause not confirmed. Test creates only local authored Git fixture under time/read caps, no external corpus/endpoint/credentials, no test edits or bypass, no repo-root retry.
- Next bounded seam proposed: strict TS .mts import derives constructor from one of two structurally equal provider classes with parameter property; preserve private defining-cell/constructor identity, argument then base/derived effects, optional replacement receiver and absent import as fail-before-effect. Reuse parametric linker and owned Construct rather than another shape-only tracer.

### Independent strict typed derived-class import witness
- Held pin `7a2a8b7f05d24e3b274589c23670961d5007ba35`, clone `~/esm-v5-recovered.xEu01C/esm-derived-oracle.C7h1uW/rpc`. Cwd `experiments/durable-follow-up`; `DO_NOT_TRACK=1 HELD_TSC="$HOME/projects/primitives.org.ai/node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/bin/tsc" node --test structural-esm-derived-oracle.test.mjs` and matching `bun test` each 2/2. Local exact TS version checked; --strict --target ES2022 --module NodeNext --useDefineForClassFields true --noEmitOnError with separate trusted observe declaration; four exact controlled emitted graphs, each executed once per engine per harness. Missing export TS2305 with no emitted program or native execution. Native only witnesses public trace/terminal and emitted initialization syntax; separate finite private oracle checks selected owner/receiver and phases. First/Twin or allocated/replacement produce [2,5]/5; equal-public forged owner or parameter initialization on discarded receiver fails. Base argument0 gives [2]/throw17 with no derived parameter init or entry observation. No runtime changes or endpoint; actual candidate/Cap’n evidence pending.

### Imported derived runtime and held exact type-only ESM edges
- Imported derived P d128101ef0f75c8b980b6f2cf32624b1188ffe7a / RPC 2f404eb02e3f9fb5e4c904da6d37fd600476c230, isolated archive `~/esm-v5-recovered.xEu01C/linked-class-audit.Vr3NdZ`. In archive `rpc/experiments/durable-follow-up`, only `DO_NOT_TRACK=1 HELD_TSC="$HOME/projects/primitives.org.ai/node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/bin/tsc" ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" node --test structural-linked-class.test.mjs structural-esm-derived-oracle.test.mjs` and same named `bun test`; both 4/4. Read-only prepared scoped log `structural-linked-class-scoped-full.log` records 881 pass / 1 fail, 882 across 277; same previously independently reproduced authored local provenance test, not broad green.
- Independent held TS5.9.3 verbatim edge pin 026d451cdb439d34baf6c42fa1f886a5a4ef11a9 at `~/esm-v5-recovered.xEu01C/esm-erasure-oracle.CN32UZ/rpc`; same `HELD_TSC` and `DO_NOT_TRACK=1`, only `node --test structural-esm-erasure-oracle.test.mjs` and corresponding `bun test` under `experiments/durable-follow-up`, each 2/2. Strict target ES2022 module NodeNext verbatimModuleSyntax + noEmitOnError. Mixed import retains scalar alias only; declaration-level import type/export type erase entire declaration with trace [1,6]; inline all-type import and inline reexport each emit empty runtime edge preserving [9,1,6], but caller of retained edge differs (entry vs provider). Dormant value read TS2693, no emit/native run. Runtime candidate not claimed; original fixture sources controlled, no external environment, corpus, network, or credential use.

### Exact type erasure + common independent typed graph phase
- Exact RPC ed358bda3173e8b82ab7486a3db586d6dcaa22cc / P d128101ef0f75c8b980b6f2cf32624b1188ffe7a isolated archive `~/esm-v5-recovered.xEu01C/typed-erasure-audit.w9YbDo`. Cwd archive `rpc/experiments/durable-follow-up`; only `DO_NOT_TRACK=1 HELD_TSC="$HOME/projects/primitives.org.ai/node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/bin/tsc" ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" node --test structural-parametric-esm-erasure.test.mjs structural-esm-erasure-oracle.test.mjs` and matching `bun test`: both 4/4. Prepared scoped footer 885 pass/1 fail in 886 across 279; unchanged baseline local authored provenance test. No root or broad retry. Strict verbatim held native emit stays outside lowerer.
- Independent common typed graph phase 24f17f61abe0087f6ef5e8d02dfcb2a27876ca6a `~/esm-v5-recovered.xEu01C/typed-phase-oracle.qwduZd/rpc`, only `DO_NOT_TRACK=1 node --test structural-typed-graph-phase-oracle.test.mjs` and matching `bun test` in named fixture cwd, both 2/2. Ten frozen scopes including two compile-only negatives. Distinguishes wrong imported constructor or discarded base receiver, empty import vs empty reexport despite same effects, dropping a retained edge despite intact trace, and executing dormant negative. This finite relation accepts existing independent projections (not raw producer evidence), separate from source/artifact and Cap’n provenance.
- Recommended next parity slice: use original GraphDL code-as-data plus a closed typed module map through the shared parametric lowerer, not another TS syntax fixture. Check identical artifact bytes vs direct typed source, genuinely compose named import + local closure/owned work with one present vs omitted type-only dependency; exact parse-time zero effects and authority scoped to existing mock runner. Require each chosen case to lower structurally and test original end-to-end user entry; no generic host/module resolver or new endpoint.

### Typed evidence join and independent GraphDL-style module envelope
- Exact RPC 79e395c69c81aedd485ebce59fb8011dbaf8c23e / P d128101ef0f75c8b980b6f2cf32624b1188ffe7a, archive `~/esm-v5-recovered.xEu01C/typed-join-audit.ex2Sg7`. Cwd archived `rpc/experiments/durable-follow-up`; with DO_NOT_TRACK=1, exact installed TS5.9.3 HELD_TSC and ORDINARY_PROGRAM_CUT_ROOT pointing to archived P's experiments/inline-program, ran only `node --test structural-linked-class.test.mjs structural-parametric-esm-erasure.test.mjs structural-typed-graph-phase-oracle.test.mjs` and corresponding `bun test`, both 6/6. Prepared scoped footer read only 887 pass, 1 fail (888 across 280): same previously reproduced authored provenance negative.
- Held GraphDL-style code-as-data `57b7c418278040ae29ca67ccd3ac0b4bf90d104a` in `~/esm-v5-recovered.xEu01C/graphdl-typed-oracle.UVfmJe/rpc`, exact named `structural-graphdl-typed-oracle.test.mjs` with DO_NOT_TRACK=1 and installed YAML 2.8.2 INLINE_PROGRAM_YAML, Node/Bun each 2/2 from named fixture cwd. Three at-rest source fields exactly match preexisting closed direct TS fixtures, alternate YAML trivia/order leaves modules byte-identical, source trivia changes entry bytes alone. Separate finite relation distinguishes envelope/normalized source/plan/phase identities and rejects wrong attestation. Missing entry, duplicate module ID and dormant type value are held negatives. No compiler, runtime, authority or public schema edit; candidate artifact equality/live local execution and mutable TOCTOU controls pending actual integration.

### Private GraphDL typed bridge and entrypoint coverage
- RPC 9ab135996bd190ea04080625cbd60a4d74dbaf29 / P d128101ef0f75c8b980b6f2cf32624b1188ffe7a. Archived `~/esm-v5-recovered.xEu01C/graphdl-typed-audit.qfp0us`; cwd `rpc/experiments/durable-follow-up`. With DO_NOT_TRACK=1, INLINE_PROGRAM_YAML pointing to installed yaml@2.8.2, ORDINARY_PROGRAM_CUT_ROOT archive P inline-program, only `node --test inline-graphdl-typed-program.test.mjs structural-graphdl-typed-oracle.test.mjs` and matching `bun test`, both 4/4. Prepared scoped footer 891 pass / 1 fail of 892 (282 files); same previously reproduced historical authored provenance failure. No broad/root or external access.
- COVERAGE.md records tested/unsupported/outside-host/proof status grouped by actual entrypoint and three priorities. No percentages, claims of full language support, or publication.

### Guarded callable and held same-result live callable
- RPC a175f1d9447b04cfee2d73495d6fd0cf3329934b + ad804133e6145b732fcf482972ec805e470a95c5 / P d128101e, isolated `~/esm-v5-recovered.xEu01C/import-call-audit.jVGthE`: in archive `rpc/experiments/durable-follow-up`, DO_NOT_TRACK=1 and known local INLINE_PROGRAM_YAML 2.8.2, HELD_TSC 5.9.3, ORDINARY_PROGRAM_CUT_ROOT archived P, named `node --test inline-graphdl-callable.test.mjs structural-esm-import-call-oracle.test.mjs` and matching Bun both 4/4. Prepared scoped read-only footer 893 pass / 1 fail of 894, same historical authored provenance. Main and foil equal public [6,6]/6 but read different owned provider callable/capture; dormant imported scalar invocation TS2349 preflight, no native emission. Held original source/GraphDL fixture pin 0c9245fa.
- Live callable independent original source plus GraphDL-style YAML and model da6c790e5c3d0347ead8185ebeceecfbd50ca37c in `~/esm-v5-recovered.xEu01C/live-call-oracle.XCBh4a/rpc`; cwd fixture dir, `DO_NOT_TRACK=1 HELD_TSC=<local TS5.9.3 bin/tsc> node --test structural-esm-live-call-oracle.test.mjs` and matching Bun 2/2 each. Strict ES2022 NodeNext verbatim emit only for original owned positives, original dormant importer assignment TS2632 no emit/run. Public [6,6,6,6,12]/12 equal while one old local closure snapshot remains read/live vs rereading selected/other/spare. Separate model denies switched first private receiver/capture and forged snapshot after reassignment. No candidate/runtime/wire-handle admission from this authored hold.

### Live callable actual and consolidated independent GraphDL phases
- Exact P d6f83126f93c2983524d270af046561aa3577286 / RPC b477d2554f294721dde9e54ff2ead724ef2c3706. Archive `~/esm-v5-recovered.xEu01C/live-call-audit.lRYr26`. Cwd archive `rpc/experiments/durable-follow-up`, DO_NOT_TRACK=1, known local INLINE_PROGRAM_YAML 2.8.2, HELD_TSC 5.9.3, ORDINARY_PROGRAM_CUT_ROOT archived P; only `node --test inline-graphdl-live-call.test.mjs structural-esm-live-call-oracle.test.mjs` and matching Bun, each 4/4. Read-only prepared scoped footer 899 pass /1 fail across 286 files, same historical authored provenance. Actual source/YAML, neutral and MessageChannel use same artifact; fixture snapshots remain internal; no wire callable or generic host.
- Common independent modeled phase 375db0ccda3aaed2517b5a1d54435d079fa9aa00, `~/esm-v5-recovered.xEu01C/graphdl-callable-phase.E2xs7G/rpc`, cwd fixture directory, `DO_NOT_TRACK=1 node --test structural-graphdl-callable-phase-oracle.test.mjs` and matching Bun 2/2, 13 frozen scopes and six falsifiers. Separates raw/normalized intake provenance, frozen named callable/capture, and saved-before-owned-assignment vs fresh-after. No production parser/runtime imports. Not canonical-byte or raw wire evidence by itself.
- Next structural priority: write versioned common Program validation contract for one actual admitted intersection, not a new fixture profile. Have independent checker validate source-derived binding kind, defining owner, mutability, and lexical ScopeId/SlotId references before signing off any transport. Canonical wire bytes and public admission remain separate. Assemble an exact existing direct .mts / YAML → one shared lowerer → neutral check and Cap’n test with a previously unlisted composition (typed graph + owned callable snapshot + one lexical branch). Decide whether existing metadata suffices before introducing a new version; prior byte vectors remain exact. Stop claims at capability matrix: broad syntax/runtime requires a general evaluator and provenance-safe corpus, full verification requires a mechanized proof chain and actual kernel, production admission separately owned.

### Consolidated GraphDL callable and new compositional branch hold
- Exact RPC 4c5c8bfd8d7c2c9f082e28ed3b36b8f1b3ccc6ac / P d6f83126, archive `~/esm-v5-recovered.xEu01C/graphdl-call-join-audit.FSzUTQ`, cwd `rpc/experiments/durable-follow-up`, only named `node --test inline-graphdl-call-evidence.test.mjs inline-graphdl-callable.test.mjs inline-graphdl-live-call.test.mjs structural-graphdl-callable-phase-oracle.test.mjs` and matching Bun with DO_NOT_TRACK=1, known INLINE_PROGRAM_YAML 2.8.2, HELD_TSC 5.9.3 and archived ORDINARY_PROGRAM_CUT_ROOT, both 7/7.
- Independent original .mts + private YAML closed named callable/lexical branch held pin 9cd0b2adad098acdb46ebee50f71c78e58000598 under `~/esm-v5-recovered.xEu01C/graphdl-branch-held.o1iDQK/rpc`; in scoped experiment cwd exact named `structural-esm-call-branch-oracle.test.mjs` under Node and Bun (DO_NOT_TRACK=1, local HELD_TSC 5.9.3) both 2/2. Same [6,12]/12 while true saved closure vs false live closure; dormant imported scalar call TS2349 preemit. Pure finite machine checks 72 combinations (two old/new identities each, two cells in {0,1,2}, two branch routes), 576 labeled transitions, no counterexample. This is finite comparison, model assumes exactly one successful owned update and fixed two environments; no target/runtime or kernel proof. Held same-result branch and owner mutation rejected.

### Exact actual branch and next finite bridge requirements
- Exact P e7183bb12190537ce9b727f5bdfddd8556eeb49f / RPC ddc0744882ec67e0725d8132e135d82f26713930, archive `~/esm-v5-recovered.xEu01C/call-branch-audit.6lMxKI`, scoped cwd `rpc/experiments/durable-follow-up`. Only `node --test inline-graphdl-call-branch.test.mjs structural-esm-call-branch-oracle.test.mjs` and matching Bun with DO_NOT_TRACK=1, known local INLINE_PROGRAM_YAML 2.8.2, HELD_TSC 5.9.3, archived P's ORDINARY_PROGRAM_CUT_ROOT. Both 4/4. Prepared scoped footer 906 pass / 1 fail of 907 across 290; same independently reproduced baseline authored provenance failure. Neutral and socketless Cap’n validate a forged immutable-slot write even in a nonselected arm before fixture effects.
- Aligned finite bridge review with v6: require all 2×2×3×3×2=72 actual compile/run cases (separate 36 pairs if every route compiled), verify 576 normalized model steps are not raw wire/job count, distinguish same-owner updates from real replacement, and challenge equal-public/unequal defining-cell path. No duplicate bridge implementation.
- Browser-free proof prerequisites: no lean/lake/swipl/z3 seen on PATH in targeted local check, no downloads/access requested. Freeze an abstract pure two-closure store with explicit immutable saved handle and only one authorized write under the provider slot; state the per-step preservation relation, total execution under this fixed cut, and projection to observed publication. Separate proof of abstract correspondence from a refinement theorem for actual parser/validator/runner and from wire parser or authority. Existing local JS can check typed rewrite certificates or exhaust this finite domain, not substitute for a pinned proof kernel. Kernel claim requires later availability of an authorized local immutable toolchain and project source, trusted kernel/version recorded, actual kernel output and independent review with no axioms/sorries. No external resources accessed.

### Actual finite callable bridge, independent symbolic holds
- RPC 7891109aa113ca98acada76c19ed1733a8ce5c14 / P e7183bb1 independently archived `~/esm-v5-recovered.xEu01C/call-finite-audit.MJNEZ3`. Named `inline-graphdl-call-branch-finite.test.mjs` via Node --test and Bun test only inside archive `rpc/experiments/durable-follow-up`, env DO_NOT_TRACK=1, known local HELD_TSC 5.9.3 / INLINE_PROGRAM_YAML 2.8.2, archived P ORDINARY_PROGRAM_CUT_ROOT; both 2/2 no skip. 72 actual original typed sources typechecked noEmit, distinct source and plan digests, 576 projected neutral transitions. Six same-public distinct-owner cases. Canonical JSON evidence digest 583e2c96d3ff4cb2fd6ee9ba88cf885c1f1aa9a8835c34963c0d2b596e70b037. Only eight selected cases (0,1,18,19,22,23,42,43) actual GraphDL and socketless Cap’n, not 72 across wire. Prepared scoped read-only footer 908 pass/1 fail out of 909, same baseline authored provenance failure; no broad rerun.
- Held fixed theorem proof objects 0fac5f60a6169ec55b45fc1377a9a6814c8e861d in `~/esm-v5-recovered.xEu01C/call-proof-held.ikxpx7/rpc`. Four observer/closure equations, ten independently authored rewrite steps, eleven malformed objects: wrong/missing ownership premise, swapped or stale stores/captured env, wrong selected branch, bad position, missing prior binding, trailing rewrite. Module shape validated locally; actual symbolic checker pending separate pin. Statement is conditional on a pure one-write abstract store and independent pair labels, no runtime/effect rights implied. No Lean install or kernel result.

### Exact conditional snapshot checker, next structural integration
- RPC 1154a0507749186e62685a301c58ce1083b9437e / P e7183bb1; isolated `~/esm-v5-recovered.xEu01C/call-symbolic-audit.YkJD5D`. Cwd archive `rpc/experiments/durable-follow-up`; only `node --test callable-snapshot-proof.test.mjs callable-snapshot-proof-bridge.test.mjs` and matching Bun, env DO_NOT_TRACK=1, local INLINE_PROGRAM_YAML 2.8.2, HELD_TSC 5.9.3 and archived P ORDINARY_PROGRAM_CUT_ROOT, both 4/4. Independent held objects cmp byte-identical and all 11 negatives matched. Prepared scoped read-only footer 912 pass / 1 fail of 913 (293 files); same authored provenance baseline. Fixed proof checks formation and exact local rewrites for four closure/tag equations using old binding and external Owns premise; env identity, not frozen values. Bridges two actual frozen source/neutral/socketless episodes but does not prove refinement or confer authority. No kernel.
- Next structural milestone: one typed closed provider exports (a) a derived class with parameter property and (b) an owned callable-valued live slot. Both reach one importer through the same explicit typed named reexport resolver, with the same defining module used for constructor selection, owned slot update, and captured-vs-fresh reads. Avoid independent class and callable dispatch paths by normalizing one binding declaration/initialization table with typed roles, stored callable identity, and explicit deferral of runtime evaluation. Falsifier: two same-shape constructor exports or two same-valued callable targets resolve through alternate barrel paths, same scalar/ordered public observations, wrong defining cell or selected Receiver fails; an invalid dormant named role fails before any module effect. Keep one-hop aliases, sync evaluation, named methods only, no public GraphDL schema/host.
- This is higher leverage than adding namespace behavior or enlarging async SCC now: it tests actual shared binder/validator substrate across existing disjoint class and callable paths. Namespace objects need one real identity with dynamic/read-only live export behavior and key enumeration; async SCC expansion requires readiness/dependency obligations and scheduler evidence beyond tail-only hold. A general evaluator + version/unsupported contract, safely acquired differential corpus, and mechanized parser→IR→runner refinement remain separate parity/proof gaps.

### Held single typed reexport graph, constructor + callable
- Independent held pin 8d188cb64c7899845d33ccf95dbd39a0829e576b in `~/esm-v5-recovered.xEu01C/typed-barrel-hold.xkSpJF/rpc`; each original private GraphDL-style YAML plus .mts entry/barrel/provider. Scoped `DO_NOT_TRACK=1 HELD_TSC=<local typescript@5.9.3 bin/tsc> node --test structural-esm-typed-barrel-oracle.test.mjs` and corresponding Bun both 2/2. Strict ES2022 NodeNext verbatim noEmitOnError and separate trusted observe ambient declaration; three positive exact emitted graphs run on both engines, dormant wrong-role class called as function gives TS2348, no emit/execution. Three equal public outputs [6,2,17]/17 distinguish main First/captured read, Twin class alias only, and fresh live call only. Independent symbolic provenance checks constructor owner and initialization on returned replacement (not discarded Base receiver), same barrel path retains mutable callable slot ownership and captured-vs-fresh epoch. Native tests attest public trace and compile diagnostics, not private internal IDs. No runtime edits, expanded admission, or wire claim.

### Actual shared typed barrel and independent route/kind relation
- Exact P 8026a52779da0e1c2de6697d206f326440759382 / RPC 3c9daf2f494604f37d05b137b0fff884ed82c91a; isolated `~/esm-v5-recovered.xEu01C/typed-barrel-audit.qxxY6d`, archived cwd `rpc/experiments/durable-follow-up`, only `node --test inline-graphdl-typed-barrel.test.mjs structural-esm-typed-barrel-oracle.test.mjs` and matching Bun. Env DO_NOT_TRACK=1 and precise local INLINE_PROGRAM_YAML 2.8.2, HELD_TSC 5.9.3, ORDINARY_PROGRAM_CUT_ROOT archived P; both 4/4. Prepared scoped read-only footer 916 pass / 1 fail of 917 (295 files), same baseline provenance. Exact original binder consumes class declaration rows in shared typed module path; main + same-output class/call foils through same-byte authored YAML/direct neutral/MessageChannel. Not generic TS or graph/runtime admission.
- Independent bounded named route/kind table 7e115d47d6892d466c104e4f6baf8f64b1ed3fc4 in `~/esm-v5-recovered.xEu01C/typed-barrel-routes.NS9Ctx/rpc`; only DO_NOT_TRACK=1 named structural-typed-barrel-routes-oracle.test.mjs via Node/Bun, both 3/3. One-hop route pairs and actual provider local identity; only scalar read, callable/live-callable capture or call, construct-only construct. Reject wrong-kind dormant use, skipped alias leg, same-output Twin route, duplicate alias/query cycle, receiver initialization on discarded allocation and same-result fresh callable. Independent checker on supplied rows, not source parser, wire decoder, or authority.
- Next large semantic gap worth local work: real static namespace identity over same shared binder, where namespace read immediately after an owner write sees live slot, repeated namespace aliases agree, explicit name outranks star and ambiguous/unexported keys do not appear. Limit to authored one-hop deterministic read-only view and native/model comparison; no generic module loader, dynamic effects or expanded authority. Prioritize further semantic features only if they retire duplicated linker/evaluator paths. For whole-language claim, remaining decisive prerequisites are a versioned compositional frontend/runtime contract and vetted corpus evidence across that path; for verification, a pinned kernel and actual end-to-end refinement chain remain absent. Greater bounded fixture numbers cannot close either prerequisite.

### Typed barrel exact evidence + static namespace independent hold
- RPC 5e8f6f08b46ced6bb76385ebb8268bb15646b9b4 / P 8026a527, isolated `~/esm-v5-recovered.xEu01C/typed-barrel-evidence-audit.qbegN9`, archived cwd `rpc/experiments/durable-follow-up`; named inline-graphdl-typed-barrel.test.mjs structural-typed-barrel-routes-oracle.test.mjs structural-esm-typed-barrel-oracle.test.mjs via Node --test/Bun test, DO_NOT_TRACK=1 and pinned INLINE_PROGRAM_YAML/HELD_TSC/ORDINARY_PROGRAM_CUT_ROOT, both 7/7. Prepared scoped footer 919/920 with same previously reproduced authored provenance failure; no broad rerun.
- Independent static namespace original pin fd61ec411d1528c54bdf6ee11c900e9b2180d70e in `~/esm-v5-recovered.xEu01C/esm-namespace-held.s1WG0G/rpc`, DO_NOT_TRACK=1 named structural-esm-static-namespace-oracle.test.mjs both Node/Bun 2/2. Four closed modules each original: two same namespace aliases vs barrel/direct same defining live scalar, owner bump 4→6 between reads, same public [6,0,10]/10 while private namespace identity differs. Distinct equal-valued clash star names absent (no own key), explicit override [6,1,10]/10. Native-only ambiguous-absent vs known-own undefined read indistinguishable by value but own boolean distinguishes; not candidate admission. Independent model rejects wrong owner despite equal scalar, no namespace writes/host/runtime edits.

### Static namespace actual and held static/literal-dynamic shared namespace
- Exact P afb16f34abe4bd0f706d6f61317057c765e225dc / RPC 5a3e73031dc70b061a8f5228cddc1bafb08ad92f; archive `~/esm-v5-recovered.xEu01C/namespace-audit.155sd4`, `rpc/experiments/durable-follow-up`. Only `DO_NOT_TRACK=1 ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" node --test structural-parametric-esm-static-namespace.test.mjs structural-esm-static-namespace-oracle.test.mjs` and matching Bun; both 4/4. Prepared scope footer 923/924, same known baseline Test262 authored provenance only; no broad retry. Runtime acyclic synchronous static namespace only for this cut, exact actual owned update and sparse ambiguity.
- New independent paired original modules/model 7e14d6f9e85e8a0e391737aa5cdabfa1fa7812c7 `~/esm-v5-recovered.xEu01C/esm-shared-ns-hold.fG1uPA/rpc`. Named structural-esm-shared-namespace-oracle.test.mjs via Node and Bun in fixture cwd, DO_NOT_TRACK=1, both 2/2; eight adjacent authored native replays per harness. Holding left TLA before entry gives pending [1] and one opened promise. Fulfillment writes retained left:value from 4→6; static barrel and late barrel same namespace while late direct left separate, both exposing same defining cell; exact same public [1,0,12]/12. Native controlled rejection immediately handled on sole top-level import gives 17 and [1] with no late request; modeled private path/identity independently, no runtime/authority edits or raw native microtask count claim.

### Shared static/dynamic namespace actual and finite member relation
- RPC ae0222752636db7cc8dc24ac890d09885eb8bb3f / P 23711f0892f24d80ea8443f330a6940eacc8f3b9 exact archive `~/esm-v5-recovered.xEu01C/shared-namespace-audit.JhaynC`, cwd `rpc/experiments/durable-follow-up`; only `DO_NOT_TRACK=1 ORDINARY_PROGRAM_CUT_ROOT="$a/prim/experiments/inline-program" node --test structural-parametric-esm-shared-namespace.test.mjs structural-esm-shared-namespace-oracle.test.mjs` and matching Bun both 4/4. Prepared scoped read-only footer 927 pass, 1 baseline local provenance fail across 300 files, no rerun/root. Actual member Map identity same for static/dynamic barrel, different for late left despite same live scalar defining cell and no repeated provider evaluation.
- Independent finite namespace model b97c8caaf69f4ea04617d5acc52f4239e7e115f2 under `~/esm-v5-recovered.xEu01C/ns-member-hold.DxwBsT/rpc`, explicit named `structural-esm-namespace-members-oracle.test.mjs` in scoped cwd, DO_NOT_TRACK=1 Node/Bun each 2/2. Finite GetExportedNames/ResolveExport filter: cycle cutoff, sorted names, ambiguity suppresses key, same definition collapses, default omitted through stars but named override valid. Reported reached alias rows must retain actual defining cell, not a copied value; raw identity evidence separate, zero reached aliases on rejection does not rule out private link allocation. Rejects wrong namespace target, copied slot, added ambiguous own key or postreject acquisition.
- Next high-impact closed ESM cut: join over two independently held dependencies (not immediately await one staged fixture), using shared readiness count and waiter/cell identities rather than hardcoded event order. Both providers opened before either released; one completion must not start importer, both release orders allow one importer, failure from either blocks importer even if sibling completes and preserves effects. Observe TS/native only controlled state progress and partial orders, private FIFO role in local model/Cap’n; no generic host resolver or async SCC theorem. This is a stronger reducer premise than more syntax profiles, and a prerequisite before formally decomposing async SCC readiness.

### Exact namespace evidence and held two-provider DAG readiness
- RPC edb3476f / P 23711f08 exact archive `~/esm-v5-recovered.xEu01C/namespace-evidence-audit.tJViGj`. Archived experiment cwd, only DO_NOT_TRACK=1 and archived ORDINARY_PROGRAM_CUT_ROOT, `node --test structural-parametric-esm-namespace-evidence.test.mjs structural-esm-namespace-members-oracle.test.mjs` and matching Bun, both 4/4. Prepared scoped footer 931/932, same local provenance failure; no rerun. Evidence compares actual per-read origin and raw keys, not unseen member origin or public namespace API.
- New independent hold 5f57a5b2a422da4b5ca388c75cf8dc18d8fce2c1 in `~/esm-v5-recovered.xEu01C/esm-two-dag-hold.5DX5Me/rpc`, scoped `DO_NOT_TRACK=1 node --test structural-esm-two-dag-oracle.test.mjs` and matching Bun, both 3/3. Six exact authored settled Node schedules, two early helds [1,2], fulfill either order [1,2,3,4,13] / [1,2,4,3,13], one success critical no-early-start, failures either order/owner preserve sibling effect and no publication. No native unhandled rejection (handler attaches immediately to sole entry import). Bun directly did not open the second provider before released first: explicit first-open then setImmediate diagnostic [1], one open, no completion; six bounded full-schedule Bun staging attempts timed out while waiting for second open (not claimed general scheduling semantics). Harness passes by checking divergent prefix and executing full independent native comparison with Node. Held model track owner, pending and result; no exact native microtasks or runtime edits.

### Actual two-provider readiness and bounded exhaustive model
- Exact P 5c712ee37be30aa8bf8e1f394b9bf6dedc8a6a2b / RPC ae72d988c5110a09648e1a2a1df3012c2afa4623, archive `~/esm-v5-recovered.xEu01C/two-dag-audit.syj7mF`. In archived experiment cwd only named `structural-parametric-esm-two-provider.test.mjs structural-esm-two-dag-oracle.test.mjs` via Node --test and Bun test, DO_NOT_TRACK=1 and archived P ORDINARY_PROGRAM_CUT_ROOT, both 5/5. Scoped prepared footer 936 pass/1 fail of 937, same known authored provenance failure. Exact native six Node schedules and separate Bun prefix divergence; exact actual fixture custody not generic SCC.
- Independent finite model e070b4c01a7f9007691f2509b460fe66682d90a0 in `~/esm-v5-recovered.xEu01C/dag-readiness-finite.ekLC7a/rpc`, named `structural-esm-finite-readiness-oracle.test.mjs` under experiment cwd via Node/Bun each2/2, DO_NOT_TRACK=1. All 20 schedules (2 singleton leaf choices×2 outcomes, 2 ordered two-leaf imports×2 delivery orders×4 outcome assignments), 56 projected frames and 36 deliveries; no counterexample against direct declarative prefix relation. Explicit start BFS is separate: singleton 4 states/3 edges/2 terminal, two fixed order 13 unique states/14 edges/6 postdrain terminal (some schedules merge). Illegal early start, duplicate role, wrong first-failure despite same reason, later sibling write retained and no dependent publication tested. This graph has one direct parent; transitive descendant-to-own-parent failure is not covered here. Actual wire/runtime finite bridge and kernel proof not part of this hold.

### Actual finite DAG bridge and independent conditional symbolic readiness holds
- Exact RPC 6d48eb8 / P 5c712ee3 isolated `~/esm-v5-recovered.xEu01C/readiness-evidence-audit.3cz8AD`, cwd archived experiment directory, only with DO_NOT_TRACK=1 and archived P ORDINARY_PROGRAM_CUT_ROOT `node --test structural-esm-readiness-evidence.test.mjs structural-esm-finite-readiness-oracle.test.mjs` and corresponding Bun both 5/5. Actual finite: 20 authored controlled Node schedules including dual rejects; 20/56 neutral, 8 exact selected socketless routes, raw equality up to verified generation relation separate from projected witness. Aggregate f294f484d72a4e8bf37572de00727508738132f3e72891f1d2f6795351f95fd3. Prepared read-only scope 941/942 (306 files), same established baseline local provenance, no broad rerun.
- Independent symbolic object pin 0ea1cb6046c4ca28bba9d2f859c80078737ac3b1 under `~/esm-v5-recovered.xEu01C/readiness-proof-held.TIAgcb/rpc`: positive uses direct prefix specification for both orders × four outcome orders (8 paths/18 edges), plus 14 malformed objects covering freshness premise, permission boundary, unsupported fairness, premature start/writes, missing case or consumer, double start, same-rejection origin and preserved sibling writes. Local shape verified, actual checker forthcoming. Meaning: readiness iff all eligible dependencies fulfilled and start still unconsumed; start once at most, eventual start requires scheduler fairness and is not assumed. First failure and effects tagged by owner; freshness is a premise, not runtime authority, no transitive/runtime/kernel theorem.

### Conditional readiness symbolic audit and held transitive diamond
- Exact RPC 7c4b1e20 / P 5c712ee3 scoped archive `~/esm-v5-recovered.xEu01C/readiness-symbolic-audit.AK7ouw`; DO_NOT_TRACK=1 and archived ORDINARY_PROGRAM_CUT_ROOT, only `node --test structural-esm-readiness-proof.test.mjs structural-esm-finite-readiness-oracle.test.mjs` and corresponding Bun, both 4/4. Independently held input cmp byte-identical; 8 proof paths/18 steps and 14 malformed objects check as expected. Start consumable, no arbitrary scheduling/fairness, witness label provenance scoped, no runtime verification or kernel. Prepared scoped read-only 943 pass/1 fail of 944, known baseline authored provenance.
- Independent four original ESM modules and transitive hold dc5d0644fef4e062135b57d2462a426f598926f6 `~/esm-v5-recovered.xEu01C/diamond-transitive-held.9RasJu/rpc`. Scoped DO_NOT_TRACK=1 named structural-esm-transitive-diamond-oracle.test.mjs via Node/Bun 2/2 (five controlled native Node runs per harness, direct Bun not asserted). One shared leaf evaluated and held once; after leaf fulfillment both ready paths observe but second hold on A still blocks root while B has completed. Leaf reject 17 blocks both and root on [1]; A reject same 17 retains B effects [1,2,3,4] but root still blocked/rejected. Sync-parent and held-parent successes both [1,2,3,4,12]. Independent private model detects omitted/repeated leaf, false branching or wrong failure/resolved sibling custody. No actual integration, scheduler semantics, or microtask claim from the held model.

### Exact transitive diamond and held two sequential TLA sites
- RPC d9c84ba9 / P a622f6aa archived at `~/esm-v5-recovered.xEu01C/held-diamond-audit.04T9d4`, cwd `rpc/experiments/durable-follow-up`, only named `structural-parametric-esm-held-diamond.test.mjs structural-esm-transitive-diamond-oracle.test.mjs` via Node --test/Bun test, DO_NOT_TRACK=1 and archived P ORDINARY_PROGRAM_CUT_ROOT, both 4/4. Prepared read-only footer 947/948 (309 files), known baseline authored provenance failure. Actual root/parents reject on leaf failure; later parent failure preserves sibling ready/cell.
- Independent sequential diamond ebeca21d356acb58c920b67501e8d86d7186881e in `~/esm-v5-recovered.xEu01C/sequential-diamond-held.zvO86I/rpc`; DO_NOT_TRACK=1 named structural-esm-sequential-diamond-oracle.test.mjs in fixture cwd, Node/Bun harness each 2/2 (three exact native Node originals per harness, no direct Bun agreement claim). Distinct no-arg TLA sites same leaf and scalar0 delivery; held [1] then [1,2] with live6, success [1,2,5,3,4,12]. First/second reject same17 but first live4/[1], second live6/[1,2], neither starts parents/root. Native repeated resolver ignored; independent typed finite receipt check separately refuses stale/wrong-owner/site/occurrence (not authentication). No runtime changes or endpoint access.

### Exact sequential diamond and common phase
- RPC 75e2d07fc8fb000ee90d7e228e7b98715b7560be / P 4ff1df76fb44149d34da00cec051bad2ba4762ab, archive `~/esm-v5-recovered.xEu01C/sequential-diamond-audit.MXBhmP`, archived experiment cwd. Only named `structural-parametric-esm-sequential-diamond.test.mjs structural-esm-sequential-diamond-oracle.test.mjs` via Node/Bun with DO_NOT_TRACK=1 and archive ORDINARY_PROGRAM_CUT_ROOT, both 4/4. Prepared scoped footer 951/952 known baseline authored provenance. Actual distinct same-owner sites pulse-3 and pulse-6 both local occurrence1; second hold retains immutable settled first effects; stale release rejected before mutation. Independent projection uses overall trace labels, not raw protocol time/site/authority.
- Common held phase pin 49027770cbca9c0be59ef49ebaf2f5495cd30bac under `~/esm-v5-recovered.xEu01C/common-diamond-held.VdcJpS/rpc`; DO_NOT_TRACK=1, named structural-esm-diamond-phase-oracle.test.mjs via Node/Bun 2/2. Eight frozen normalized controls and five tamper checks: lost sibling readiness, same reason wrong stage, old site occurrence, wrong read owner, premature root. No producing runtime/parser imports.
- Next non-TLA milestone: compose ordinary lexical control/typed imported callable with an explicit authorized mock RPC effect in the private typed GraphDL carrier. Use published primitive Program effect contract (only owned synthetic cap, independently count compile/link zero invocations), true and false branch differentiated effects and async-free error path/no unselected effects. Reuse one neutral validator and actual socketless transport; first freeze capability authorization/byte admission separately from syntax/trace. Coverage matrix's typed YAML vs historical registered local gate are separate today; this closes a concrete user-visible compositional gap more than further hold patterns. Proof and production admission remain separate.

### Exact transitive/sequential consolidated evidence
- RPC f18479648d2e19113e5417edc47c72fecd109aaa / P 4ff1df76 scoped archive `~/esm-v5-recovered.xEu01C/diamond-evidence-audit.MDauKV`, cwd `rpc/experiments/durable-follow-up`, only with DO_NOT_TRACK=1 and archived ORDINARY_PROGRAM_CUT_ROOT `node --test structural-parametric-esm-diamond-evidence.test.mjs structural-esm-diamond-phase-oracle.test.mjs` and corresponding Bun, both 4/4. Prepared wider log did not have terminal footer at disconnect/reconnect checks; no result asserted. Original source trees, exact plan bytes and same-byte local neutral/socketless phase checks, no runtime authority claim. Next controlled mock effect cut pending final approved capability mapping.
- Final scoped consolidation footer 955 pass / 1 fail (956), historical authored provenance only. Synthetic mock RPC typed GraphDL composition not currently admissible: existing isolated request, opportunities.current, and ai.reconnectRequest allowlist is a separate legacy operation engine; joining it to typed module imports would require a new reviewed effect/binding contract, not merely existing permission. Explicitly deferred; no new endpoints/authority. Proceed only on the module-owned scalar-parameter function fallback.
- Independent module-owned scalar fallback 597e47cf94d1cc9bf1c8e68ff3807b054ca902eb at `~/esm-v5-recovered.xEu01C/typed-scalar-owned-hold.b5p6ko/rpc`. Only DO_NOT_TRACK=1 and known HELD_TSC 5.9.3, named structural-esm-owned-scalar-oracle.test.mjs in scoped cwd via Node/Bun both2/2. Six original two-module private YAML/.mts graphs; five strict ES2022 NodeNext verbatim emitted positives (including controlled throws), exact dormant spelling unknown(n) is TS2693 built-in type-only, no emit/native. Main/twin same [15]/15 differ defining owner and captured cell; chained second argument derives from first result7 ([20]/20), not static fixture matching; first/second failure same17 but private cell4/5 and no observation. No RPC mock authority, compiler/runtime edits, or deployment.

### Actual typed scalar fallback audit
- Exact P 5e6c6c842ca6988684ab1a6d5844b4e4f5ad832e / RPC f4bcca75ab61452f749fd65216885102b0d15b3f, archive `~/esm-v5-recovered.xEu01C/typed-body-audit.rJfObk`; archived experiment cwd, only named `structural-esm-typed-body.test.mjs structural-esm-owned-scalar-oracle.test.mjs` via Node --test/Bun test, DO_NOT_TRACK=1, known local YAML/HELD_TSC and archived P ORDINARY_PROGRAM_CUT_ROOT. Both 4/4; named original/direct GraphDL/neutral/socketless evidence, module-owned effects only. Prepared broad had no footer at this checkpoint; do not infer broad score. Next independent activation grammar proposal sent to implementation worker, no wider authority.
- Unary scalar body prepared scoped terminal confirmed 959 pass / 1 fail (960), known authored provenance baseline. No broader suite rerun.
- Independent binary original .mts + private YAML and phase witness 96e668ca79e0f7c878e1e4fc5d6f729e8c5ed647 under `~/esm-v5-recovered.xEu01C/typed-binary-owned-hold.q8Uoz7/rpc`; only DO_NOT_TRACK=1, exact local HELD_TSC 5.9.3 and named structural-esm-owned-binary-oracle.test.mjs via Node/Bun; both2/2. Exact strict NodeNext original argument order and no emitted dormant unknown(n) TS2693. Both positives [10]/10, same owned count9/live5, differ ordered count writes 4→6→9 vs 4→7→9. First zero stops both right and outer, count4/live4; second retains count6/live4 and suppresses outer, both throw17 without entry observe. Pure independent model tags outer target selection before operands and local activation prior4→5 separate from owned live5. Actual candidate not asserted; no host or runtime edits.

### Exact binary invocation and independent bounded owned countdown hold
- RPC bd5ba5d2a596ee0d83f4929091446c87978832c6 / P 0095775e307e50184739029cc714af58b256e533, archive `~/esm-v5-recovered.xEu01C/typed-binary-audit.iMs1Vy`, archived experiment cwd. Only named structural-esm-typed-arguments.test.mjs structural-esm-owned-binary-oracle.test.mjs via Node --test/Bun test, DO_NOT_TRACK=1, known local HELD_TSC/YAML and archived ORDINARY_PROGRAM_CUT_ROOT; both 5/5. Actual two operands, mutable local but immutable param/const validation, selected exact abrupt prefix. Prepared scoped read-only footer 964/965 (317 files), known baseline provenance failure.
- Independent bounded countdown hold c3fc328a97ab60679c02c696aec370f38fdebb52 under `~/esm-v5-recovered.xEu01C/typed-countdown-held.PtrZA6/rpc`, only named structural-esm-owned-countdown-oracle.test.mjs in fixture cwd via Node/Bun DO_NOT_TRACK=1 and pinned HELD_TSC5.9.3, each2/2. Four decreasing exact .mts + private YAML inputs0..3 and equal-rate plain input3 with live7/result7 but one activation vs four; strictly compiled ES2022 NodeNext verbatim and native run. Increasing mutator n+1 at input0 typechecks with noEmit (not an invalid TS syntax claim), deliberately never native run, desired compile admission reject. Pure model explicit max four activations, fresh parameter/local scope, prior read and unwinding; budget3/input3 prefix writes live7/no observe. This abstract activation count is not actual runtime fuel, no generalized termination claim.

### Exact typed countdown and common body phase
- RPC 3d0e2c996396afba231633ee3abd149f56729b15 / P e1acccdcd7b0ea6915b6c238d844d3f2125cd026 isolated `~/esm-v5-recovered.xEu01C/typed-countdown-audit.EGlowL`. Archived experiment cwd, DO_NOT_TRACK=1, known local HELD_TSC/INLINE_PROGRAM_YAML and archived P ORDINARY_PROGRAM_CUT_ROOT, only named structural-esm-typed-countdown.test.mjs structural-esm-owned-countdown-oracle.test.mjs via Node/Bun both 4/4. Prepared scoped footer 968/969 known authored provenance. Actual exact plan gate, four activations and fresh LIFO unwind for n=3, equal result plain foil; bounded syntactic guard not general termination. No broad rerun.
- Independent common body phase model 2bfb68c4a03b87526b9083bdc1c5fc9b28ed34a4 under `~/esm-v5-recovered.xEu01C/typed-body-phase.wQnbgi/rpc`; named structural-esm-typed-body-phase-oracle.test.mjs with DO_NOT_TRACK=1 under Node and Bun 2/2. Seventeen frozen phase/compile rejection scopes, separate abstract budget cutoff, six same-output/timing/wrong-owner/invalid-decrease/unwind negatives. No runtime imports.
- Next high-leverage proof: prove a conditional abstract bounded countdown invariant, not another body production. With n in the admitted natural range, pre-live k, rank n, available activation budget b, and correct local defining owner as premise, prove every entered non-base uniquely writes exactly once, live equals k+decrements, and normal completion returns k+n with exactly n+1 unique frames and LIFO unwind. At b≤n, prior writes remain and no publication; reject malformed nondecreasing rank/aliased frames, not conflate abstract visit count with neutral runner's concrete fuel or auth. Run actual four source/neutral/Cap’n cases against an independent projection before claiming refinement; general TS, unbounded recursion, kernel source and corpus are separate barriers.

### Exact consolidated typed activation evidence
- RPC e0cb840 / P e1acccdc archive `~/esm-v5-recovered.xEu01C/typed-activation-audit.kbdG6E`. From archive's experiment cwd only DO_NOT_TRACK=1, pinned YAML/TS and archived ORDINARY_PROGRAM_CUT_ROOT, named structural-esm-typed-activation-evidence.test.mjs structural-esm-typed-body-phase-oracle.test.mjs via Node/Bun both 4/4. Independently derived original AST/direct document exact bytes and typed body operand/activation custody across neutral and local socketless. Prepared wider footer pending at audit check; no broad conclusion or retry.
- Consolidated typed activation prepared terminal now verified read-only: 972 pass/1 fail of 973, 321 files, only previously reproduced authored provenance failure. No broad retry.
- Independent conditional countdown offset proof object pin 5165927689ac285834948dc9c3b2f6172a14f270 at `~/esm-v5-recovered.xEu01C/countdown-proof-held.cqDdJi/rpc`. Shape checked locally in experiment cwd only; 20 rank/budget paths and 80 explicit steps, injective alternate frame names, direct offset formulas relative to arbitrary initial scalar. 16 forgeries target incorrect rank, exhausted budget, owned writes, stale/aliased prior, premature completion/cutoff rollback, active stack loss and LIFO. Pending actual checker pin; no kernel or runtime invariant claim. Correct defining owner and fresh frame names are model premises, finite abstraction not actual byte validator or auth.

### Exact bounded countdown proof and parameterized named barrel hold
- RPC b017703c / P e1acccdc exact archive `~/esm-v5-recovered.xEu01C/countdown-proof-audit.q0UQef`, archived experiment cwd. DO_NOT_TRACK=1, known local INLINE_PROGRAM_YAML and archived ORDINARY_PROGRAM_CUT_ROOT; only named structural-esm-countdown-proof.test.mjs structural-esm-countdown-proof-bridge.test.mjs via Node/Bun, both 3/3. Independent held input cmp byte-identical, all 20 cases and 16 forged shapes checked, separate actual same-byte bridge. Prepared read-only scoped footer 975/976 known historical authored provenance. Finite custom checker only, no kernel or runtime fuel theorem.
- Independent original named barrel typed parameter hold 64d4baf998f43113d4f447e3e78e12e3d088b011 under `~/esm-v5-recovered.xEu01C/typed-parameter-barrel-held.YMe5yC/rpc`. Named structural-esm-parameter-barrel-oracle.test.mjs via Node/Bun each 2/2 inside experiment cwd, DO_NOT_TRACK=1 and exact local HELD_TSC. Six closed .mts/YAML originals: one-hop aliases to choose or twin same [15]/15 but different provider/export cell; second0 throw17 retains prior store; prior countdown n3 maps through same arity1 route; wrong arity TS2554/missing name TS2305 no emit/run. Pure phase independent from transport, exact named route+arity as well as inner activation.
- Next reusable constraint: route-independent callable declaration descriptor (owner ID, scalar argument/result shape, invocation arity, mutable capture) shared by direct named imports, barrel routes, local nested calls and saved callable slots. Verify across two paths and a pre-effect negative whose route resolves but use is invalid. Keep exact arity as bounded subset, not JS arity semantics (JS permits missing/excess). Avoid per-profile validators and any wire callable/host expansion until this seam is demonstrably shared.

### Named typed body barrel actual and independent try/finally hold
- RPC e7cfb74f0b2c899858d7cad6ab4080f62f5ad96a / P 6073dae97d5934768341e87812b88c49109a91f9, archive `~/esm-v5-recovered.xEu01C/typed-body-barrel-audit.g7p9VO`, archived experiment cwd, only named structural-esm-typed-body-barrel.test.mjs structural-esm-parameter-barrel-oracle.test.mjs via Node --test/Bun test with DO_NOT_TRACK=1, known HELD_TSC/YAML and archived ORDINARY_PROGRAM_CUT_ROOT, both 4/4. Prepared read-only broader 979/980 (325 files), same historical authored provenance failure. Real one-hop resolver supports original named typed unary/countdown and implementation paired binary fixture, not added native coverage for latter.
- Independent held typed try/finally a2c0f6d0a36084548574fa7ed481eb98f7a12f65 in `~/esm-v5-recovered.xEu01C/typed-finally-held.megAXL/rpc`; named structural-esm-typed-finally-oracle.test.mjs via Node and Bun 2/2, experiment cwd, DO_NOT_TRACK=1 and local TS5.9.3 strict ES2022 NodeNext verbatim. Four exact owned source/YAML cases. Normal cleanup preserves body throw17 (n0) and return17 (n2), abrupt cleanup overrides return with throw17 (n1), optional cleanup-return17 replaces original equal return with same outward and distinct private origin. Captures prior provider live4→5 and cleanup cleaned0→1 for all, no rollback, no observation on either throw. Native evidence only public outcome, independent private-phase model checks tagged regions plus owned write chronology; no runtime or endpoints.

### Exact typed finally and independent strict catch shadow hold
- RPC d07e560e75fceaafdd293df96364ae5fe85b7878 / P 10d3329dd2b950a7253ea0537eb9228603ef916b, archive `~/esm-v5-recovered.xEu01C/typed-finally-audit.6oAY9P`, archived scoped cwd and DO_NOT_TRACK=1/local YAML/TS/archived ORDINARY_PROGRAM_CUT_ROOT, only named structural-esm-typed-finally.test.mjs structural-esm-typed-finally-oracle.test.mjs via Node/Bun both4/4. Prepared 983/984 read-only scope footer same baseline authored provenance. Actual normal/normal fallthrough only paired local, not native control.
- Independent held typed catch ea9b48de6ab926e2b1bd12949f753143c3e6d373 under `~/esm-v5-recovered.xEu01C/typed-catch-held.6o71Sd/rpc`; DO_NOT_TRACK=1 HELD_TSC exact local 5.9.3, only named structural-esm-typed-catch-oracle.test.mjs Node/Bun both2/2. Private YAML and exact strict ES2022 NodeNext .mts originals. Body throw17 enters catch shadow reason, writes live17, uses caught scalar to rethrow (not new literal) or return, leaves catch before finally reads outer reason4/sets cleaned4. Catch-rethrow vs cleanup throw preserves same public17 and no observe, distinct origin; normal return publishes17. Private phase rejects recatch, wrong restored outer binding or owner. Type assertion only authored numeric slot, no generic casts, no runtime edits.

### Exact typed catch and shared region phase
- RPC d8d37050 / P 186570bb exact archive `~/esm-v5-recovered.xEu01C/typed-catch-audit.MIkSeu`, archived experiment cwd; DO_NOT_TRACK=1, exact local HELD_TSC/YAML and archived ORDINARY_PROGRAM_CUT_ROOT, only named structural-esm-typed-catch.test.mjs structural-esm-typed-catch-oracle.test.mjs via Node/Bun both4/4. Exact original typed catch shadow slots, finally restored source binding, same bytes through private route. Pending broader terminal footer at this audit, no conclusion or retry.
- Independent frozen region checker 3f8004bb023cc4d81156b422ed846c92f9ddff98 under `~/esm-v5-recovered.xEu01C/typed-region-held.OfvbM2/rpc`; DO_NOT_TRACK=1 only named structural-esm-typed-region-oracle.test.mjs in experiment cwd, Node/Bun both2/2. Thirteen normalized scopes plus six tamper controls (same-terminal route or completion origin, wrong cleanup activation, stale catch binding, wrong write owner). Exact pending/cleanup precedence and lexical exit modeled over known observations, not raw transport/authority or general proof.

### Region evidence exact and bounded typed async held
- RPC d55b4ca / P 186570bb exact archive `~/esm-v5-recovered.xEu01C/typed-region-audit.V5uAUd`, archived experiment cwd, only named structural-esm-typed-region-evidence.test.mjs structural-esm-typed-region-oracle.test.mjs Node/Bun with DO_NOT_TRACK=1, known local YAML/TS and archived ORDINARY_PROGRAM_CUT_ROOT, both4/4. Prepared scoped footer 991/992 historical authored provenance only. Same original AST/typed region source→canonical bytes and private phases, not generalized region or authority.
- Held async typed original pin 1e291d1f807400126bfa084c6c2273f91386d8e9 under `~/esm-v5-recovered.xEu01C/typed-async-body-held.hr1B8f/rpc`. DO_NOT_TRACK=1 and local HELD_TSC5.9.3, only named structural-esm-typed-async-oracle.test.mjs in experiment cwd, Node/Bun both2/2. Exact authored .mts and private YAML choose/twin via barrel with strict NodeNext verbatim TS5.9.3; trusted driver ambient pulse/observe declared outside source. Both runtime engine original positives held no observation and live/spare4, fulfill [7]/7 and only selected provider cell5, reject17 leaves both4 and no observation, rejection handler attached immediately on sole entry. Independent modeled provider-pulse vs caller-resume roles, source-bound retained prior4 before await; no native job count, arbitrary host, authority or runtime changes.

### Actual typed async and independent async finally held
- RPC b16d85c82bc0c1b544d991102f18a9c2ab06e0fb / P 6291f61b3b066feb6a39401673177c314bb03dd1 exact archive `~/esm-v5-recovered.xEu01C/typed-async-audit.s3utFv`, archived experiment cwd, only named structural-esm-typed-async-body.test.mjs structural-esm-typed-async-oracle.test.mjs via Node/Bun, DO_NOT_TRACK=1 exact local YAML/TS and archived ORDINARY_PROGRAM_CUT_ROOT, both 4/4. Four owned actual held cases, distinct caller/provider phase. Prepared scoped footer pending at checks; no result or retries.
- Independent typed async finally hold c59b6e0f97ec8573eb30eb029643fddd73529b7a at `~/esm-v5-recovered.xEu01C/typed-async-finally-held.Si8edj/rpc`, DO_NOT_TRACK=1 exact local HELD_TSC5.9.3 named structural-esm-typed-async-finally-oracle.test.mjs via Node and Bun both2/2 in fixture cwd. Exact two .mts+private-YAML cases times synthetic pulse fulfill/reject, tested both native engines with separate ambient harness only. Pending body return17 or pulse throw17 selects normal cleanup or cleanup throw17. n0 vs n1 on rejected pulse both same private terminal scalars/live4/cleaned1/no observation, but different retained/replaced completion provenance; on fulfilled then overriding throw live5 retained. Caller modeled only after selection, no native microtask claims, no host effects or runtime write.

### Actual typed async finally exact
- RPC 24eb7eac669027b8c7c22f832525a5b9210b9bc0 / P 1af8560593a981616b3b256571e6896fc6acad7c exact archive `~/esm-v5-recovered.xEu01C/typed-async-finally-audit.nzAaSU`, archived experiment cwd DO_NOT_TRACK=1, local HELD_TSC/YAML and archived ORDINARY_PROGRAM_CUT_ROOT, named structural-esm-typed-async-finally.test.mjs structural-esm-typed-async-finally-oracle.test.mjs via Node/Bun both4/4. All four original fulfilled/rejected protected-region dispositions, actual provider pulse and distinct caller resume. Prepared wider log pending at first audit; no result inferred or duplicate broad check.
- Prepared read-only typed async body footer 995/996 and actual async finally footer 999/1000 (335 files), only known original authored provenance baseline; no duplicate broad.
- Independently held typed async ordered pair 021392aff6f7d3690b89cdafed810d5eefc6df3c at `~/esm-v5-recovered.xEu01C/typed-async-pair-held.Nj99sV/rpc`. DO_NOT_TRACK=1 exact local HELD_TSC5.9.3, named structural-esm-typed-async-pair-oracle.test.mjs inside experiment cwd via Node/Bun both2/2. Exact original three .mts/private YAML, strict explicit Promise<number> locals and scalar awaited caller joins. Actual native both success orders and each reject only after opposite success; no early rejected right promise before handler. Both provider holds open before delivery; midway one store updates5 while caller not published, success14/equal matching terminal or reject17 preserves one write/no publication. Independent private model distinguishes both provider owners and retained right result while caller waits left; trusted native probes observe phase/state, no exact host microtasks or authority. The real runner/Cap’n integration pending and untouched.

### Actual ordered typed async pair and common held phase
- RPC 0fe1ef23f1d444fe4f4a3321af1e9174cd44a34e / P ab6bf27a020b0f13790a056e09b3d6252f88c61b exact archive `~/esm-v5-recovered.xEu01C/typed-async-join-audit.yGoJpn` in archived experiment cwd. DO_NOT_TRACK=1, exact local YAML/HELD_TSC, archived ORDINARY_PROGRAM_CUT_ROOT; only named structural-esm-typed-async-join.test.mjs structural-esm-typed-async-pair-oracle.test.mjs via Node/Bun, both4/4. Actual closed typed join two nonescaping handles and correct private provider-local retention. Prepared broad footer pending; no score inferred.
- Independent common model b92119c904f0064d93f3a633f509ae8f3e3df174 at `~/esm-v5-recovered.xEu01C/typed-async-phase.JsxwqW/rpc` named structural-esm-typed-async-phase-oracle.test.mjs, only DO_NOT_TRACK=1 via Node/Bun in experiment cwd both2/2. 12 held scopes +6 tamper controls same owner-specific pending pulse, captured environment, cleanup-before-caller and left-before-right typed call. These are normalized observations, not raw receipt validation or formal full semantics.
- Next high-leverage proof: one independent abstract join calculus with two disjoint typed owned frames, separately ordered readiness of retained source handles, explicit available-receipt premise and selected pending cleanup completion. Exhaust all bounded schedules and prove no early publication, at-most-once publication, no laundering a receipt between provider/caller roles, sibling effects retained on rejection. Compare actual scoped typed artifacts and raw queue generation/role independently; uneven native right-reject host behavior remains a separate observation. After this proof, converge typed and untyped admission on common IR authority/binding validation rather than adding more promise-profile permutations. No host access or generic durable authority.

### Exact typed async evidence and independent finite join calculus
- RPC 5a3c37d0410e4ecbfc3cccaeda67e99abc69a39c / P ab6bf27a020b0f13790a056e09b3d6252f88c61b exact archive `~/esm-v5-recovered.xEu01C/typed-async-evidence-audit.UiBKBF`, archived experiment cwd; DO_NOT_TRACK=1 exact local YAML/TS and archived ORDINARY_PROGRAM_CUT_ROOT, only named structural-esm-typed-async-evidence.test.mjs structural-esm-typed-async-phase-oracle.test.mjs via Node/Bun both 4/4. Five canonical originals and 12 paired actual normalized episodes; wrong owner/same-output release refused. Prior ordered join scoped full 1003/1004 baseline authored provenance, evidence broader pending at audit.
- Independent finite typed join pin 66f32f5905d0b13a834b8052ec9175c58beddcb8 under `~/esm-v5-recovered.xEu01C/typed-join-finite.m0OiO4/rpc`, experiment cwd only DO_NOT_TRACK=1 named structural-esm-typed-join-finite-oracle.test.mjs via Node/Bun both2/2. Eight delivery permutations/masks, 24 frames and 44 explicit logical edges; exhaustive scheduling BFS37 unique states/60 allowed edges/4 terminal-drained classes, zero disagreement with independently expressed pure prefix relation. Distinguish ready receipt from provider completion and caller consumption; reject stale or wrong-role/site, preserve actual sibling write after left failure, no early/duplicate publication. Not actual FIFO or runtime/auth; safe native coverage is existing four controlled cases, specifically excludes premature right rejection without trusted containment. Actual bridge pending.

### Exact finite typed join and caught protected async hold
- RPC dcb94ea654927931546bb43c676cdfbccf128b13 / P ab6bf27a exact archive `~/esm-v5-recovered.xEu01C/typed-join-finite-audit.WL200t`, scoped experiment cwd. Only named structural-esm-typed-join-finite-evidence.test.mjs structural-esm-typed-join-finite-oracle.test.mjs via Node/Bun, DO_NOT_TRACK=1 pinned existing YAML/TS and archived ORDINARY_PROGRAM_CUT_ROOT; both 3/3. All 8 actual neutral schedules, four chosen socketless only, no additional native direct right-before-attached claim. Prepared finite broad footer still pending; prepared consolidated async evidence full 1007/1008 existing authored provenance.
- Independent async typed caught pulse hold e6b67b994467c7b7403d413c89d4b2d8946a9c84 at `~/esm-v5-recovered.xEu01C/typed-async-catch-held.eWMZYu/rpc`; named structural-esm-typed-async-catch-oracle.test.mjs via Node/Bun both2/2, scoped cwd, DO_NOT_TRACK=1 HELD_TSC exact local5.9.3. Six strict native dispositions per engine; original .mts + inert YAML, trusted pulse driver and immediate rejection handling. Fulfill bypasses catch and live remains4, reject binds scalar17, writes live17 and may rethrow or return; finally restored outer reason4 sets cleaned4. n0/n1 rejected both same public throw17 and same retained state but origin differs; n2 rejected catch return can publish17. Distinct caller after selection and no recatch, no exact native microtask inference, no runtime/tool authority.

### Exact protected typed async catch and read-only MDXLD intake feasibility
- P 8b13769bc62d55f761b1bda4e43efb56aeace62b / RPC dd445856dff8846ee572e0a76872d03f68121428 exact archive `~/esm-v5-recovered.xEu01C/typed-async-catch-audit.gIGu5f`, archived experiment cwd, DO_NOT_TRACK=1 exact local YAML/TS and archived ORDINARY_PROGRAM_CUT_ROOT; only structural-esm-typed-async-catch.test.mjs structural-esm-typed-async-catch-oracle.test.mjs via Node/Bun, both4/4. Exact native controls plus canonical actual socketless and verified typed shadow, scope restore and caller. Catch prepared broad footer pending at audit; prior finite typed join final prepared 1010/1011 historical authored provenance. No broad retry.
- MDXLD read-only audit: local mdx.org.ai HEAD 00514fe, source last change 7606bc8; current workspace mdxld1.9.1 core parse frontmatter and return content, no render/evaluate in inspected entry source; @mdxld/ast1.9.0 source has bounded-looking code splitting only, but simplistic fence parser accepts missing closing fence and combines language/meta token, no package dist or workspace dependencies installed at those checkouts. Installed mdxld1.0.1 exists in primitives.org.ai pnpm cache with its parser and virtual sibling dependencies. Dist core imports YAML only and no fence AST. Installed separate AST entrypoint source invokes fixed unified remark parse/frontmatter/MDX/GFM chain with .parse(), no evaluate/compile in that file, but plugin/transitive behavior was not executed or proven inert under allowed remit. No tests/dependencies executed or installed, no old external fixtures. Do not admit this path on inspection alone; recommended next shared portable validator evidence. Revisit when an explicit parser-only audited build and local inert fixture execution are authorized, requiring strict fence metadata, source offsets, duplicate IDs/unknown language rejection, no MDX expressions/imports/evaluation at ingest.
- Prepared scoped typed async catch finished 1014 pass / 1 fail (1015 across 343 files), read-only footer. Same independently reproduced historical authored provenance failure. MDXLD intake remains deferred; next work is common checked admission for exact existing typed/JS equivalent subsets.
- Independent shared admission model and authored compatible .mts/.mjs source pin 0e5c7134b6c7d2a00b9251399167d20d3ef51084 under `~/esm-v5-recovered.xEu01C/shared-admission-held.Vkf0oW/rpc`. Scoped named structural-esm-shared-admission-oracle.test.mjs structural-esm-shared-admission-native.test.mjs via Node/Bun with DO_NOT_TRACK=1 and exact local TS5.9.3, both3/3. Native controlled/direct originals [6]/6, two same-public defining routes, strict compile/erasure only for authored .mts. Pure rows validate defining module/slot/kind/mutability/arity and all branch regions including dormant wrong-role/arity, missing cleanup, escaped catch slot and foreign owner. Scope rows are independent held abstraction, not deployed canonical parser, actual loader admission or JS caught-region support. Byte equality belongs only to compatible actual same plan lane; TS runtime lowering or different artifact profiles are not presumed byte-identical. MDXLD outside. No runtime edits.

### Shared neutral validator audit and finite source pairing
- Exact P 25937623e9a5b3e597aaaf70807d4d66e18530b5 / RPC 5c770227b6043b9b78c1ebe61ee96d9ecb5368bd archive `~/esm-v5-recovered.xEu01C/shared-admission-audit.7eNw6w`. Archived experiment cwd, DO_NOT_TRACK=1 and known local TS/YAML/archived ORDINARY_PROGRAM_CUT_ROOT; only structural-esm-shared-admission.test.mjs structural-esm-shared-admission-oracle.test.mjs structural-esm-shared-admission-native.test.mjs via Node/Bun both5/5. Actual typed/JS one-hop shared exact prior bytes and same neutral/socketless, decoder role/kind/raw defining read separate from independent model. Both source/decoder fail closed for dormant wrong roles/owner/scope. Broader prepared footer not terminal when checked.
- Independent deterministic finite generator 13898c1ef65b26931c713c206749b68e82e0b95c under `~/esm-v5-recovered.xEu01C/shared-admission-finite.ZshKGY/rpc`; DO_NOT_TRACK=1, only named structural-esm-shared-admission-finite-oracle.test.mjs via Node/Bun both2/2. 12 closed graph domains × two original source maps exactly same after bounded annotations removed: direct vs named barrel, read/live vs readTwin/spare, initial pairs [4,4],[4,5],[5,4], owner writes each+2 and zero-arg call. Expected route, defining descriptor, same-public ownership and direct/barrel path falsifiers. Pure generator/formula, does not assert actual direct/typed format parity before admission check. Scope excludes callable-valued reassignments/typed-only protected regions/generic JS, no external corpus, no runtime edits. Existing actual verified one-hop lane distinct.
- Extra shared branch coordinates independent pure pin 274a3aba15a8938f9d1a3f8351b9f3b7f7a1bd2e in prior shared-admission-finite.ZshKGY isolated RPC clone, only named structural-esm-shared-branch-finite-oracle.test.mjs scopes Node/Bun2/2. Direct/barrel × selector0/1 × equal/unequal initialized provider cells = 8 original pairs; zero-arg read-only imports and module if-number write to own result, both declarations explicitly annotated in .mts and otherwise same .mjs. Exact branch/ordered writes/defining captured cell and public trace; equal6 result+all store writes does not identify selected alias. Pure held evidence only; actual 20-case bridge pending separate implementer.

### Shared source convergence decision (read-only design)
- Inspected RPC 5c770227 structural-parametric-esm-lowering.mjs around function declarations, typed callable/Promise binding admission, active catch narrowing, and P 25937623 parametric-esm-program.mjs decoder. Typed annotations currently select some profiles. Recommended next bounded inference only for zero-arg owned callable slots, derivable from actual resolved callable initializer, fixed compatible kind/arity of each owned assignment in all branches, explicit mutable defining owner and local const snapshot. Keep import alias non-owning; a TypeScript annotation or JSDoc is a crosscheck/contract at most, not write/call authority. Reuse current portable callable rows and validate actual erased JS and exact typed source with same compatible bytes; wrong-kind initializer/dormant write/arity, imported assignment, saved const write fail closed. Do not silently admit erased parameter/Promise/catch profiles. A caught numeric lane requires independently constrained rejection value provenance plus structural narrowing and restored lexical slot, not merely erased or original as-number text. No runtime changes or parser downloads.

### Exact compatible finite bridge and independent erased callable holds
- RPC adc08b33be56e52196c1f7b9044e2d9985fe2705 / P25937623 exact archive `~/esm-v5-recovered.xEu01C/shared-finite-audit.eW25mF`, archived experiment cwd; only structural-esm-shared-admission-finite.test.mjs structural-esm-shared-admission-finite-oracle.test.mjs structural-esm-shared-branch-finite-oracle.test.mjs via Node/Bun both7/7 with DO_NOT_TRACK=1 known local YAML/TS and archived ORDINARY_PROGRAM_CUT_ROOT. 20 shared compatible source pairs, 40 neutral, eight selected socketless, strict TS no emit, not broad corpus or 40 wire. Prepared scoped finite terminal 1026/1027 and prior shared validator1019/1020, same known historical authored provenance failures.
- Independent original JS erased live callable 0f1e0a34d71c4a0ce4bce4d662bfaed2580ebb8b at `~/esm-v5-recovered.xEu01C/live-call-erased-held.bsWIRH/rpc` DO_NOT_TRACK=1 only named structural-esm-erased-live-call-oracle.test.mjs via Node/Bun scoped2/2. Two exact approved erased original native positives correspond to .mts text without number/callable annotations, same public [6,6,6,6,12]/12 and distinct saved/fresh private phase. Four original negative graphs not natively executed: dormant post-return scalar/one-arg function assignments to selected, dormant imported alias/saved const writes. Distinct modeled obligations; actual wrong arity can fail source outside bounded JS signature, so do not infer a specific decoder type check from rejection alone. Same canonical bytes expected only if current actual structural derivation admits these exact compatible originals. No host or runtime edits.

### Exact erased callable and held structural kind validation
- RPC 0013c0bcae081613eab3f69cf7283eb300dbc845 / P25937623 archive `~/esm-v5-recovered.xEu01C/erased-live-audit.fsvVxH`, archived experiment cwd, DO_NOT_TRACK=1 local YAML and archived P ORDINARY_PROGRAM_CUT_ROOT, only named structural-esm-erased-live-call.test.mjs structural-esm-erased-live-call-oracle.test.mjs via Node/Bun both4/4. Original erased/strict-typed and private YAML same bytes on actual neutral/socketless, positive no effect from annotations; wrong annotation rejects, source/decoder call-role and writable owner checks tested independently. Dormant indexed source wrong-kind/wrong-arity may reject earlier at source function shape, extra isolated actual mutations test role agreement; no negative native execution. Prepared wider log nonterminal at audit.
- Independent erased role relation 3cb04be078099655bba2d5193061c33ad68562f5 under `~/esm-v5-recovered.xEu01C/erased-role-proof.llEWX6/rpc`; DO_NOT_TRACK=1 named structural-esm-erased-role-oracle.test.mjs via Node/Bun both2/2. Finite declaration descriptors distinguish constructor, zero-arg single-value return, zero-arg mutator, other arity, scalar, mutable owner, non-owning imported alias and immutable snapshot. Validates both abstract branches, annotation contradiction cannot confer role, wrong owner/callee/arity rejected. Independent model not actual AST, wire validation, or authorization.
- Next justified erased sync convergence: numeric owned single-parameter body with original certain arity from declaration and every actual closed call arg proven from bounded scalar expression, including dormant branch. Reuse current parameterized SSA-like lexical/body validator and decode path; erase number annotations only after proving original parameter/local scalar obligations structurally, retain strict TS static checks separately; choose earlier forward/chained owned scalar examples and both named/direct routes. Unconstrained calls, generic JS missing/excess args, exported host writes, async/Promise/catch, and arbitrary TypeScript syntax remain unsupported in this lane. Use actual same bytes only when role-checked original examples agree.

### Exact erased role evidence and independent erased unary held
- RPC f03d7c38383b1e0e6edc746e465e486df17274be / P 25937623 exact archive `~/esm-v5-recovered.xEu01C/erased-role-audit.OaGjsq`, archived experiment cwd, only named structural-esm-erased-role-evidence.test.mjs structural-esm-erased-role-oracle.test.mjs via Node/Bun with DO_NOT_TRACK=1 local YAML and archived P ORDINARY_PROGRAM_CUT_ROOT, both4/4. Exact original compatible erased/typed/YAML bytes and same neutral/socketless route; dormant source and portable role negatives. Prior erased scoped footer 1030/1031 known authored provenance; consolidation footer pending at time of audit.
- Independent erased unary exact pin e18071aa3c734e6833e87d54cc98bf34382157d8 under `~/esm-v5-recovered.xEu01C/erased-unary-held.e8Kawt/rpc`. Only named structural-esm-erased-unary-oracle.test.mjs in fixture cwd, DO_NOT_TRACK=1 both Node/Bun2/2. Five source maps exact annotation erasure of existing original unary positives; true numeric first/second throws retained and chained input actual; only these original positives natively executed. Separate dormant postthrow wrong string argument and dormant branch wrong string return require admission failure; never native executed. Remaining candidate byte parity conditional on exact structural role checks, not external/general JS kind proof. No runtime edits.

### Exact erased unary and independent erased binary original
- Exact RPC 1560651c8c2ff0d5905251b72294ff454522d39f / P25937623 archived `~/esm-v5-recovered.xEu01C/erased-unary-audit.JQTqil`; archived experiment cwd DO_NOT_TRACK=1, exact local YAML and archived ORDINARY_PROGRAM_CUT_ROOT, only named structural-esm-erased-unary.test.mjs structural-esm-erased-unary-oracle.test.mjs via Node/Bun both4/4. Actual same canonical bytes, numeric closed source/capture/owned effects and dormant rejects, no general erased TS semantics. Prepared unary broad pending; previous erased role evidence scoped final 1034/1035 historical authored provenance.
- Independent erased binary hold 5a948e41cd1b83eecd7b6e19ce1dfa421e1d1052 in `~/esm-v5-recovered.xEu01C/erased-binary-held.K8e3p8/rpc`; DO_NOT_TRACK=1 only named structural-esm-erased-binary-oracle.test.mjs in experiment cwd via Node/Bun both2/2. Four original positives exact source annotation erasure from previously strict typed originals, native engines execute only these controlled holds. Swapped operands same [10]/10, same final state, but distinct ordered capture/owned count writes; first vs second throw17 differ retained prefix and outer body not entered. Two not-executed dormant source negatives wrong second scalar argument or wrong return, independent static obligations. Candidate actual same bytes and portable validation need separate verification, no scope widening.

### Exact erased binary and common numeric observations
- RPC 04644f215384ee5f2e75e7c38fce76a07f1f3625 / P25937623 exact archive `~/esm-v5-recovered.xEu01C/erased-binary-audit.UUBhla`, only named structural-esm-erased-binary.test.mjs structural-esm-erased-binary-oracle.test.mjs via Node/Bun, DO_NOT_TRACK=1 local YAML and archived ORDINARY_PROGRAM_CUT_ROOT, scoped experiment cwd. Both 4/4. Original JS/TS/YAML same exact typed body artifact for four pairs, actual neutral/MessageChannel; dormant both argument positions inspected, no invalid execution. Prepared erased-unary footer 1038/1039 historical authored provenance; binary broader pending.
- Pure normalized erased/typed evidence c034ca308046d571796b579338b735f6e1d9efba at `~/esm-v5-recovered.xEu01C/erased-numeric-phase.tJKVEr/rpc`, DO_NOT_TRACK=1 named structural-esm-erased-numeric-phase-oracle.test.mjs Node/Bun each2/2. Nine positive normalized held pairs plus four expected dormant admission denials; wrong owner, reordered operands, early abrupt continuation refused. No proof of typed source correctness/byte equality from this phase model by itself.
- Next public-goal step (local prep, not publish): define one explicit closed Program contract and feature manifest from COVERAGE.md, then require a single admission gate to consume a never-before-authored composition through original typed YAML and compatible JS: named linked mutable store, bounded callable body, ordinary control and no unrestricted host authority. Pair a source-level rejection and canonical plan decoder rejection for dormant non-admitted action before any effect. Keep versioned bytes and source/dynamic roles separate, known legacy mock engine separate, no public endpoint until reviewed effect/binding authorization, production budget, docs promise, properly scoped conformance corpus and independent proof obligations exist. Prioritize this integrated acceptance artifact and explicit unsupported surface over more arities.
- Independent existing typed intersection hold 16755cd36e7d203a31d8c878f72fc01399c2e2b7 under `~/esm-v5-recovered.xEu01C/typed-mixed-branch-held.c9vpK2/rpc`: only DO_NOT_TRACK=1 local HELD_TSC5.9.3 named structural-esm-typed-mixed-branch-oracle.test.mjs via Node/Bun 2/2 in scoped cwd. Original .mts and inert YAML, provider chosen/twin scalar bodies through two named barrel aliases and numeric module branch writing own result. Strict authored native main/foil same [7]/7 but distinct provider owner and cell; abrupt first(0) no owned writes or observe, throw17. Nonselected wrong string arg TS2345 and imported alias assignment TS2632 are compile-only/no emit/native run. Candidate source/decoder/runtime remains separate; held phase not runtime or authority. No scope expansion.

### Erased numeric evidence, exact mixed typed bridge and held erased counterpart
- Same P25937623 with RPC84080490 and f18dc87e; isolated paired archival `~/esm-v5-recovered.xEu01C/erased-mixed-audit.9ioRaE`, experiment cwd of each archive, only DO_NOT_TRACK=1 exact local YAML/TS + archived ORDINARY_PROGRAM_CUT_ROOT; 84080490 named structural-esm-erased-numeric-evidence.test.mjs structural-esm-erased-numeric-phase-oracle.test.mjs via Node/Bun both5/5, prepared broader1047/1048 historical provenance. f18dc87e named structural-esm-typed-mixed-branch-evidence.test.mjs structural-esm-typed-mixed-branch-oracle.test.mjs via Node/Bun both4/4, scoped full pending at check. Actual original typed mixed linked mutable store/parameterized callable/top-level branch through same-byte direct+YAML neutral/socketless with separate source/decoder dormant guard. Prior erased binary actual scoped1042/1043 baseline.
- Independent exact erased mixed pin 0101b243cb4e2106943c85f933e65a805bcd96fb `~/esm-v5-recovered.xEu01C/erased-mixed-held.ORqoon/rpc`, DO_NOT_TRACK=1 only named structural-esm-erased-mixed-branch-oracle.test.mjs via Node/Bun each2/2. Original virtual .mjs files exactly typed .mts minus number annotations; only main/foil/controlled abrupt natively executed. Dormant nonnumeric second call and imported alias assignment untouched by native, separate expected static obligations. Both author engines agree public outcomes, independent defining route/guard/cell retained; candidate exact bytes/portable decoder separately checked later, no general erased JS or host approval.

### Exact erased mixed acceptance and independent erased finally original
- RPC e940abec9ada478ec28b41bc14e320a8c7d4edfd / P25937623 archive `~/esm-v5-recovered.xEu01C/erased-mixed-exact-audit.yq5zHL`. Scoped experiment cwd, only named structural-esm-erased-mixed-branch.test.mjs structural-esm-erased-mixed-branch-oracle.test.mjs via Node/Bun with DO_NOT_TRACK=1, local YAML and archived ORDINARY_PROGRAM_CUT_ROOT, both4/4. Three exact mixed JS/TS/YAML positive artifact pairs and neutral/Cap’n effects/provenance preserved. Dormant wrong-role/arg source and decoder rejected before execution. Prior typed mixed prepared1051/1052 known historical provenance; erased mixed broader pending at check.
- Independent erased sync finally hold 56e40f79c389c67ed8fd302be87a94f25ba6d125 at `~/esm-v5-recovered.xEu01C/erased-finally-held.2ZFrlf/rpc`; DO_NOT_TRACK=1 only named structural-esm-erased-finally-oracle.test.mjs in experiment cwd via Node/Bun each2/2. Four exact original typed text erasures n0/1/2/override-return natively controlled; identical numeric throw can be retained body or replacing cleanup, identical return17 can likewise differ origin; prior owned live5/cleaned1 preserved. Dormant unknown cleanup invocation and nonnumeric return never run, separate expected static obligations. No catch/async, actual canonical byte admission pending.

### Exact erased sync finally and catch inference constraint
- RPC f2c058bb09ce3d9fddd84137f940d23344da029a / P25937623 exact archive `~/esm-v5-recovered.xEu01C/erased-finally-audit.mqaaA6`, archived experiment cwd, DO_NOT_TRACK=1 local YAML and archived ORDINARY_PROGRAM_CUT_ROOT; only structural-esm-erased-finally.test.mjs structural-esm-erased-finally-oracle.test.mjs via Node/Bun both4/4. Exact held prior typed/erased protected region, actual neutral/Cap’n completion and retained stores; runtime normal-fallthrough additional, no extra native claim. Prepared current broader pending; prior erased mixed1055/1056 historical provenance.
- Read-only exact source audit: f2c058bb lowering explicitly denies erased catch; 25937623 decoder separately demands sync one-statement try numeric literal throw, then checks handler with the caught binding and finally with it absent. Sole safe inference proposal is from exact closed original singleton numeric authored throw and same checked decoded shape. No protected calls (including latent), awaits, property reads, implicit coercions/errors, arbitrary source cast or inferred rejection capability. Bare caught scalar only in active lexical catch; same-slot rethrow, no escaping into finally. Cast syntax can agree, never grant authority. Await approved implementer source case before creating any new fixtures. Existing typed catch and async rejection contract not assumed from erased JS.
- Prepared erased finally scoped footer now complete1059/1060 (365 files), only known historical authored provenance. Independent exact approved singleton numeric throw erased catch initial pin43258f3e6f23829dfef401fdea6fe0ac78c0cf6f under `~/esm-v5-recovered.xEu01C/erased-catch-held.MGF4a7/rpc`. DO_NOT_TRACK=1 only named structural-esm-erased-catch-oracle.test.mjs in fixture cwd Node/Bun2/2, three controlled original positives (including controlled numeric throws), exact :number and as number erasure from typed originals. Same public throw17 has distinct catch/cleanup origin and catch slot restored to outer before finally; no bad sources executed, candidate byte and decoder pending.
- Final exact bounded erased catch held pin b4e6814559c83c5539b6d07b32ae1b549b76d14f in same isolated clone supersedes initial pin; named Node/Bun3/3. Three approved source negatives added but not run: same nominal result via Number('17') is still a nonliteral call; missing.value can implicitly fail before a scalar throw; a protected conditional ahead of literal throw violates singleton structural premise even if not selected. Independent obligations only, candidate actual acceptance/rejection and bytes still pending.

### Exact erased singleton catch and shared erased region evidence hold
- RPC 6c8f0bf2a38c0584f8c44a7a19564282384551d9 / P25937623 exact `~/esm-v5-recovered.xEu01C/erased-catch-audit.kdVrJl`, archived experiment cwd with DO_NOT_TRACK=1 known local YAML and archived ORDINARY_PROGRAM_CUT_ROOT; only named structural-esm-erased-catch.test.mjs structural-esm-erased-catch-oracle.test.mjs via Node/Bun, both5/5. Exact predecessor typed/YAML bytes and singleton literal numeric proof for bare caught slot; source nonliteral/implicit and escaped scope are refused before effects, no negative native. Broader scoped terminal pending. Prior finally prepared1059/1060 known provenance.
- Pure common erased region pin19685de066c1d00e3b8d3a19cd291ba601dc4024 in `~/esm-v5-recovered.xEu01C/erased-region-held.yAqIVS/rpc`, DO_NOT_TRACK=1 only named structural-esm-erased-region-oracle.test.mjs via Node/Bun each2/2. Seventeen held positives/denials + six tamper controls, exact normalized original selection, completion owner and catch restoration; distinct admission/source AST/decoder proof remains external to this checker. Includes same outward value but different routed owner or cleanup completion.
- Highest leverage next: specify one versioned region/worktable validator with structural environment and activation keys, entry work token consumption and bounded path walk that validates dormant region branches. Prove abstract introduction/use/restore noninterference and exactly-selected Completion over supported region shapes using independent symbolic structural induction or bounded exhaustive model, then check real common typed/erased refinement projection for existing mixed/finally/catch controls. Scope singleton numeric catch and owned non-escaping sync locals initially, no eval, ambient coercions, async generic rejection or capability authority; keep real runtime fuel distinct. Only generalization claims explicitly proved, no parser-wide proof or kernel without actual approved toolchain. This would replace profile growth with reusable proof obligations.

### Held typed/erased nested synchronous Completion fold
- Prior erased catch prepared scoped 1064 pass / 1 fail (1065) only historical authored provenance failure, no broad rerun.
- Independent original + proof model 791880462a893ba21a0d5696a2efc4b5ea9d1cba at `~/esm-v5-recovered.xEu01C/nested-finally-hold.f4axD6/rpc`, scoped DO_NOT_TRACK=1 and local HELD_TSC5.9.3 only named structural-esm-nested-finally-oracle.test.mjs structural-esm-completion-fold-oracle.test.mjs via Node/Bun both4/4. Four exact strict typed/erased originals via ordinary named barrel and nested sync finally, eight controlled native paths per engine. Same owned writes live4→5; cleaned0→1→3 retained. Exact n0 body throw, n1 inner override, n2 outer override all same public throw17, n3 both normal cleanup preserve return17. Dormant unknown cleanup TS2304 / analogous erased expected static deny only, no native execution in either. Separate pure finite 216 body/inner/outer folded cases (27 completion kind triples × 8 payload assignments), 432 selection edges compared independent last-abrupt predicate and ordered concatenated effects; no counterexample, no kernel/general compiler proof. Actual candidate full provenance/byte and scheduler proof remain separate.

### Exact nested sync finally actual
- RPC 0cbd034c9de998442082da104060b4d94d2d0572 / P 18ab01360749c107e95c1b33a8f00703f3a95a9b exact archive `~/esm-v5-recovered.xEu01C/nested-finally-audit.yjE7uA`. Scoped DO_NOT_TRACK=1 local YAML/HELD_TSC and archived ORDINARY_PROGRAM_CUT_ROOT, only named structural-esm-nested-finally-evidence.test.mjs structural-esm-nested-finally-oracle.test.mjs structural-esm-completion-fold-oracle.test.mjs via Node/Bun both6/6. Actual typed/erased exact originals split region path and Completion owner, retained store and no silent unsupported admission. Prepared broader footer still pending audit; preceding region prepared1068/1069 baseline. Independent symbolic schema pending, no runtime edits.

### Nested finally footer and independent symbolic hold

The prepared, experiment-scoped nested finally `bun test` at primitive
`18ab01360749c107e95c1b33a8f00703f3a95a9b` / RPC
`0cbd034c9de998442082da104060b4d94d2d0572` ended **1074/1075**
(372 files). Its sole denial is the already observed authored-mock Test262
local Git provenance test; no corpus or external work was executed by this audit.

Independent symbolic candidate and 17 forged objects:
`f35ecf176c003cca29ec9c2aae8db48d371eb540`,
`structural-esm-completion-symbolic-held.mjs`. Scoped, offline Node and Bun
against an isolated copy of the prepared checker accepted the alternate
six-obligation, 24-rewrite derivation and rejected all 17 controls each.
The alternate proof rewrites the pending prefix *inside* select before its
normal arm is chosen; both nonempty trace derivations also use inverse
associativity. Rejections include misuse of the prefix IH at a successor or
on the cleanup, wrong abrupt selection and origin, dropped or reordered
effects, and a proof terminating one rewrite early. This is abstract finite
snoc induction conditional on the rules, not Lean/kernel or unrestricted
verified compiler/runtime. Actual nested runtime remains bounded to the
separate linked original fixtures.

### Exact symbolic Completion fold audit

RPC `0c9afdea497b48cdfa6f0f5aacd401113a793eb1` / unchanged primitive
`18ab01360749c107e95c1b33a8f00703f3a95a9b`, independent archived
`completion-symbolic-audit.d0HNNl`. In the archived RPC
`experiments/durable-follow-up` with local fixture paths and
`DO_NOT_TRACK=1`, only `node --test structural-esm-completion-fold-{proof,bridge,oracle}.test.mjs`
and `bun test structural-esm-completion-fold-{proof,bridge,oracle}.test.mjs`
ran; both **5/5**. Independent held objects were byte-identical to the
prior pin. Abstract results check six fixed obligations (canonical 20
rewrites, alternate 24, 17 denials); actual bridge separately covers 11
frozen paired cases / 15 model edges. No production proof or general
source/path preservation claim. Prepared broad scoped log still running
at this check; no second broad run.

### Completion proof footer; authored short-circuit entry guard

Prepared scoped symbolic run ended **1077/1078** across 374 experiment
files; only the historic authored-mock local Git provenance failure.
No repo-root rerun or corpus.

Independent exact original short-circuit guard pin
`7baa23bef25e2639ddf536e1d313c6e2a56f25c9`: strict TS5.9.3 NodeNext
and erased JS with a named barrel route `entry:gate → barrel:selected →
provider:gate`, plus typed GraphDL envelope. Lanes n0/n1 share [6]/6;
n0 skips RHS and retains live4, n1 reaches the named call and live5,
then writes local result6. n2 reaches the same owned write before throw17,
without branch or publication. Dormant nonnumeric RHS is TS2345 and
neither malformed original is natively executed. Only
`structural-esm-entry-logical-guard-oracle.test.mjs` ran under Node
and Bun, 2/2 each, with both engines executing each admitted authored
strict-emitted and erased original. These are source/held phase facts;
portable source/decoder and linked socketless behavior await integration.

### Exact linked entry guard audit

Primitive `c08c743359bdc0b1654007bbbaa9dac875712c81` / RPC
`b32a44da54d10bb309d4afc5c7fa4f3fc823e832`, isolated archive
`entry-logical-audit.QLhEBH`. Scoped experiment cwd, local fixture
dependencies, DO_NOT_TRACK=1: ran only
`node --test structural-esm-entry-logical-guard.test.mjs structural-esm-entry-logical-guard-oracle.test.mjs`
and matched `bun test`, both 4/4. Independent oracle byte-identical;
three held outcomes all actual, with JS/TS/GraphDL byte equality and
socketless evidence. Prepared broad nonterminal at audit; no duplicate
broad. Next independent provider-local helper originals await shape agreement.

### Shared predicate compatibility defect and repaired focused audit

The uncorrected lazy-entry broader footer is 1078/1082: three prior
logical-assignment cases regressed, plus the known provenance baseline.
Corrected P `98a64a802cbf940b832f2636bfec058d8559da52` / unchanged RPC
`b32a44da54d10bb309d4afc5c7fa4f3fc823e832`. Both standalone assignment
and module guard reach the same closed predicate; assignment preflight
now keeps the still-used decode/encode requirements without demanding the
removed adapter callback. No change to runtime operation order or
provenance. Isolated archive `logical-repair-audit.H1L8zN`, experiment
cwd and local fixture paths only: Node and Bun
`structural-logical-assignment.test.mjs structural-esm-entry-logical-guard.test.mjs`
each 6/6. Corrected scoped broader footer pending at audit; no second
broad run. Provider-local hold not started pending gate.

### Repaired scoped footer and independent provider-local lazy guard

Corrected entry scope `98a64a80/b32a44da` prepared full **1081/1082**,
all three prior logical-assignment regressions absent; one known authored
mock provenance failure. No attribution to new typed semantics.

Independent provider-local source and model
`96704a896c778039e2d27faa69e746adc01277d9`: strict TS5.9.3 NodeNext,
erased JS and typed GraphDL envelope; imported choose owns activation 1,
selects private unary gate in distinct activation 2 only for n1/n2.
n0/n1 both [6]/6 but only n1 changes live4→5 and writes its activation's
result slot. n2 retains provider live5 then unwinds gate and choose with
17 and no branch or publication. Dormant bad parameter and local scalar
shadow are TS2345/2349, compile only, not natively executed. Scoped
`structural-esm-provider-logical-guard-oracle.test.mjs` under Node/Bun
2/2 each. Independent expected phase does not imply portable admission,
runtime ownership or transport behavior before implementation audit.

### Exact provider guard archive and shared held relation

P `0ec379be5d54dda8db5b098006cfa54047c1d9df` / RPC
`180667e8eedda06e3965a830df837d650273c406`, isolated
`provider-guard-audit.sd5lML`: only Node/Bun
`structural-esm-provider-logical-guard.test.mjs structural-esm-provider-logical-guard-oracle.test.mjs`
under archived durable-follow-up, local dependencies and DO_NOT_TRACK,
both 4/4. Prior held oracle copied byte-for-byte. Prepared broader run
still nonterminal during audit, no duplicate broad.

Independent common phase relation `02142bc8939e83c5d0b7f821c9f36eea97ecc089`
accepts nine frozen entry/provider witnesses including modeled static
denials, rejects seven route/owner/lazy/activation/abrupt forgeries.
Its scoped standalone test passes 1/1 in Node and Bun; no compiler,
runtime, or peer-hold import in checker. Next meaningful integration
is guarded helper Completion through existing synchronous finally with
same outward 17 but distinct preserved or overriding origin, not more
helper arities; no admission or host change assumed.

Provider guard prepared scoped full `0ec379be/180667e8` ended
**1085/1086** across 378 files, sole established authored-mock
Test262 provenance baseline. No local root or broad rerun. Shared
evidence join implementation not yet pinned here. Next approved
guard+finally source is individually scoped and still awaiting exact
grammar alignment; no binding, permission, or runtime assumptions
are broadened by the audit.

Guard+finally matched original independent hold
`b0777f67ef70fcca8ae1b8f609a3f8fa02203eab`. Typed strict TS5.9.3,
erased JS, typed GraphDL envelopes; only known originals in scoped
Node and Bun `structural-esm-guard-finally-oracle.test.mjs`, 2/2 each.
Cold n0 and warm n1 return6 with different kept provider writes.
n2 gate raises 17, normal finally retains that helper completion;
n3 gate returns normally and cleanup overrides pending return with 17.
Both abrupt cases end live5/cleaned1 with no publish; separate model
requires private exact origin, held write, and no premature terminal.
Dormant nonnumeric helper call TS2345 is never executed. No general
region composition, portable admission or paired transport inferred here.

### Lazy guard exact evidence consolidation

RPC `4cd03a430e7603f85cc66c8b291cda991bce1f2e` / unchanged
`0ec379be5d54dda8db5b098006cfa54047c1d9df`, independently archived
`lazy-evidence-audit.O1Z2tA`. Common checker and companion test
byte-identical to `02142bc8939e83c5d0b7f821c9f36eea97ecc089`.
Node and Bun `structural-esm-lazy-guard-{common,evidence}.test.mjs`
from the isolated experiment cwd with local dependencies and
DO_NOT_TRACK, both 3/3. Six actual linked episodes, independent static
and decoder denials, separate nine normalized held positives.
Prepared official scoped footer **1088/1089** across 380 files, sole
historical authored-mock provenance; no corpus, repo-root run or rerun.

Recommended new lane: reuse a validated, activation-keyed counted
cursor transition in typed/erased linked sync callable worktables, not
additional helper variants. Existing lexical counted control is
restricted to lexical owner 0, and the scalar worktable lacks a loop.
First case one literal small bound, ordinary fallthrough/continue and
numeric abrupt preserving earlier writes. Equal public results must
not conflate cursor/target or region prefix. Factor the common
transition first if necessary; no general loop, cross-language parity
or machine-checked runtime proof claim.

### Exact protected guard audit

P `09fa3dc79150457cb62f94e7c25c522821242fe1` / RPC
`fc088fb9b404027e88432428b44e34bd694eeecb`, independent
`protected-guard-audit.Bapyyt`. Experiment cwd only, local environment
and DO_NOT_TRACK: Node/Bun `structural-esm-guard-finally.test.mjs
structural-esm-guard-finally-oracle.test.mjs` each 4/4; held model
byte-identical. Four exact original paired episodes preserve helper vs
finally Completion in the actual runtime. Prepared broad was not yet
terminal; loop source awaits shared-transition grammar confirmation.

Protected guard prepared scoped full **1092/1093** across 382 files,
sole historical authored-mock provenance baseline. No duplicate broad.

Independent initial linked counted-loop hold
`b287aa243efc8ec87a3e14498c11b51302cf9d26`: exact strict TS5.9.3 and
erased JS originals, typed GraphDL envelope, named barrel through
provider choose. Literal cursor indices 0..2, single continue or
same-value owned write at index1; separate literal guards
`if(i===2){if(n===2){throw 17;}}`. Success pair both [6]/6,
abrupt pair both throw17 with live6 and no publication or cursor
advance from2. Only independent scoped Node/Bun
`structural-esm-linked-counted-oracle.test.mjs`, 2/2 each, dormant
unknown call TS2304 never natively executed. Portable decoder,
scope, action/cursor, and paired execution remain to verify separately.

### Linked counted exact audit and independent loop-finally hold

Candidate P `3cfd9270f8fdc38ed0bc3232b5e6961149e0767d` / RPC
`9a55af33834ba32f3b896b9c87863e9079cc8638`, independent
`linked-counted-audit.zWtsMm`, hold byte-identical. Only
`structural-esm-linked-counted.test.mjs structural-esm-linked-counted-oracle.test.mjs`
under isolated experiment cwd with local strict TS/YAML/portable paths
and DO_NOT_TRACK, Node/Bun 5/5 each. Prepared scoped full **1097/1098**
across 384 files, sole known authored-mock provenance failure.

Independent loop-finally `8ada6f549f8a6424cdc4eb264dc19873a1eb7b09`
strict TS5.9.3, exact erasure and typed GraphDL originals, tested only
`structural-esm-loop-finally-oracle.test.mjs`, Node/Bun2/2 each.
n3 keeps the exact continue target through normal cleanup and advances
once; n2 replacement throw17 and n2 body-throw foil both retain exact
ordered writes, live5/cleaned2, same outward rejection, no cursor advance
from1 and no publication. Phase model requires pending/selected origin
and exact activation+cursor. Dormant invalid cleanup is TS2304, never
natively executed. No runtime region path, binding, or portable evidence
inferred until paired candidate verification.

### Exact protected linked loop and independent common relation

P `3d9c713c6bfa0113e1623ee6f35fce673872576e` / RPC
`cef274a89eddc023e088246011869aca3b32a2ef`, independent archived
`loop-finally-audit.RlYdNO`, local dependencies and DO_NOT_TRACK,
only durable-follow-up cwd. `structural-esm-loop-finally.test.mjs
structural-esm-loop-finally-oracle.test.mjs` Node/Bun 4/4 each, held
oracle byte-identical, matched source/paired protected target. Prepared
broader run nonterminal at check, no duplicate full run.

Common independent relation `ec623c9c4dee9b5a9526e636d436e0f6e4da8cb4`
derives cursor/open/advance/continue and owned write/region selection
for seven executions + two static obligations, rejects seven forged
projections, Node/Bun 1/1. Comparison row detail remains a separate
original-witness and source/byte obligation. Next structural step
proposed: one typed neutral Completion/worktable contract with explicit
owner and target indexing, used by both standalone and linked scalar
admission/dispatch, with exact v1 artifact adapters. Validate owner and
target before running any branch; share transition and publication
rules over existing loop/region/return examples rather than merely
admitting another syntax. Compatibility or profile migration is a
separate evidenced result, never assumed from a shared helper name.

### Linked loop consolidation audit

Protected linked-loop prepared scoped full **1101/1102** across 386
files, sole historical authored-mock provenance baseline. Exact joined
RPC `59b0ad3cdcb02a1f31609030b8fb21be47fd23af` / unchanged
`3d9c713c6bfa0113e1623ee6f35fce673872576e`; independent isolated
`loop-link-join-audit.91Mkic`, only
`structural-esm-linked-loop-{common,evidence}.test.mjs` Node/Bun
2/2 each. The peer checker/test byte-match ec623c9c. Scoped
prepared join full nonterminal at check; no duplicate broad. The
independent relation has 7 execution +2 static shapes and is separate
from the actual authored source/byte/phase integration and finite
transition model.

Next candidate common private control targets: stable declaration
roles use owner/body path, numeric legacy wire ID and kind. Exact
active stack/frame identity, not source spelling or equal-number
labels alone, authorizes jump creation and matching consumption;
cleanup that returns normally preserves the entire pending record.
No source/wire expansion, exact frozen predecessor bytes reserved.
Independent forged worktable corpus awaits exact checker schema.

### Custody hold and endpoint checkpoint

Joined loop prepared scoped full **1103/1104** (388 files), sole known
authored-mock provenance baseline. Peer structural control custody
`ebdf700dfd5d49ffe81ecab182160e2ce7cead3d`: three abstract positives
and 12 forged owner/active-frame/path/target/selection histories, test
1/1 Node and Bun in isolated experiment cwd. Role is owner + structural
site + kind + private numeric wire; no label spelling or scalar wire
format change. Projected probe must be linked back to actual exact
artifacts separately. This does not prove arbitrary nesting,
unrestricted completion or production authority.

Recommend a local run-once successor checkpoint manifest (no changes
to predecessor program artifacts): exact commits, scoped cwd and named
commands, authored-only source provenance, source-vs-artifact digests,
assumption/authority boundaries, Node/Bun verdict and baseline failure,
explicit next parent criterion and stopping condition. On resume run
manifest verification once, not an automatic broad rerun; recompute
only missing scoped evidence. Highest-value next comparison: lexical
labeled continue across try/finally vs linked scalar's current
unlabeled continue using the same internal owner/target reducer.
Require existing exact bytes, active frame/path on both sides,
same outward wrong-target negative, unchanged dormant unknown/illegal
targets and no new admitted labeled syntax until compatibility is
separately shown.

### Worktable corrective audit and label originals

Initial migration P `80d84616` / RPC `6299be78`, isolated
`worktable-audit.jdE1hQ` Node/Bun2/2 focused, but prepared full
**1103/1105** across 389 files: legacy escaped let/var iteration
closure regression plus historical provenance. Correction P
`72e9219f4c5bbb741a30904a7f693deaf7050eb2` / RPC
`cfc56f6d12522ff4d28431f2a6d34761a91f1394` restores private structural
paths in the existing iterationClosures feature path. Archive
`worktable-corrected-audit.sgtgGB` used only Node/Bun
`structural-iteration-closure.test.mjs structural-esm-control-worktable.test.mjs
structural-control-custody-held.test.mjs` inside durable-follow-up,
offline local env and DO_NOT_TRACK: both 5/5 including exact paired
let/var and direct private custody bridge. No new wire probe; broad
not yet terminal during audit.

Independent original local label alpha hold
`783b360abd27653f4dac3c8d237e0b3e3703b84e` (strict TS5.9.3,
erased JS, typed YAML). Six controls: outer / renamed / unlabeled
× normal cleanup / cleanup override, compare exact same target
role oracle and native values/store. Dormant invalid target has
TypeScript label diagnostic before emit and neither language is
executed there. Scoped Node/Bun 2/2 each. Exact artifact equality
is an explicit candidate obligation, not proven merely by native output.

Corrected worktable prepared scoped full `72e9219f/cfc56f6d`
**1106/1107** across 390 files, escaped let/var regression absent,
sole unchanged authored-mock provenance baseline.

Exact label candidate RPC `81ceae2c6cc9372dbbbc75c9458df3eec60c1606` /
unchanged P `72e9219f4c5bbb741a30904a7f693deaf7050eb2`, isolated
`linked-label-audit.5wpj5j`, Node/Bun
`structural-esm-linked-loop-label.test.mjs structural-esm-linked-loop-label-oracle.test.mjs`
4/4 each under durable-follow-up cwd with named local fixture paths
and DO_NOT_TRACK. Independent model byte-identical. One local label
and its alpha variant produce exact frozen unlabeled bytes and role
through normal/override; dormant unresolved or nonloop/cleanup
target fails prior to execution. Candidate scoped broad still pending
at audit. Next abstract proof bounded to two nested targets, one
protected region, and a second instance of a role; no generic
runtime guarantees, wire change or new compiler grammar.

Label prepared scoped full `72e9219f/81ceae2c` **1110/1111**
across 392 files; sole unchanged authored-mock provenance failure.

Independent bounded closed-control prefix proof object
`651453137568e5b815c144f0dcc54927605a67e5`, file
`structural-control-prefix-held.mjs`. A separately authored product
enumerator varies inner role loop/switch, break/continue, receipt
target outer/inner, and cleanup disposition normal/return/throw:
24 cases, 21 legal +3 role refusals, 250 prefix steps. Isolated
Node/Bun each accepted the valid product in the proposed checker and
rejected all 17 malformed objects, covering foreign owner/frame/wire,
invalid role, substitution after cleanup, repeat consumption, same
role fresh epoch, and consume before correct close. No host,
runtime/compiler, generic proof, or theorem kernel assertion; this is
a bounded abstract proof checker on explicit case histories.

### Abstract control-prefix exact audit

RPC `46b29c4f8fb87d78269bdd116fab628fb7e99620`, unchanged P
`72e9219f4c5bbb741a30904a7f693deaf7050eb2`. In independent archived
`control-prefix-audit.uq1nmw` experiment cwd, DO_NOT_TRACK and local
portable root, only `structural-control-prefix-proof.test.mjs
structural-esm-control-worktable.test.mjs` under Node/Bun, 4/4 each.
Held proof objects byte-identical to `65145313`; allowed/refused
trace coverage 21/3, 250 rows, 17 forged proofs denied. The direct
runtime worktable checks are a separate scope from the bounded
abstract case checker. Prepared broad still nonterminal at audit.
Next nested-loop original awaits exact shared control syntax; candidate
focus is distinguishing an outer-labeled pending continue through
an inner cleanup from a same-public local-continue foil.

Abstract prefix proof prepared scoped full **1112/1113** across 393
files, sole unchanged historical provenance failure.

Independent nested-target source/phase hold
`edfe4da056a52a176615fcb299f7ec7efce9bd32` strict TS5.9.3,
exact erased JavaScript, typed GraphDL envelope, named choose.
Two bounded real cursors (i bound2, j bound1), inner cleanup sees
coordinates. Successful outward [6]/6 and abrupt throw17 pairs
retain identical live6/cleaned2 and ordered writes yet distinguish
pending outer jump propagated through inner exit vs local jump
consumed with inner increment/exhaust, and unchanged exact target
until the final cleanup throw overrides. No advance or publication
after override. Only scoped `structural-esm-nested-target-oracle.test.mjs`
Node/Bun 2/2, dormant missing target is a TS diagnostic, never executed.
Original and held phase evidence only; portable artifact and raw path
proof remain separate.

### Exact nest and common target custody

P `2f05ad81823568caa5a8e7ab3e9a7091ea1124d0` / RPC
`77a757c726959a112eed7b52699af2fcca04c5ea`, archived
`nested-target-audit.JnJJH5`. Scoped Node and Bun
`structural-esm-linked-nested-counted.test.mjs structural-esm-nested-target-oracle.test.mjs`
4/4 each, original held oracle byte-identical. Prepared broad in
progress at audit. Candidate tests include exact paired target
selection and independent preflight denials of depth, bound and
target. No wire feature or host authority inferred.

Independent join held `01861456670554d423a9fa3e65c2fe08f438cf36`:
14 prior/nested normalized cases including static denials, 8 forged
nested paths, Node/Bun1/1. New relation consumes exact ordered
control, target activation and cleanup coordinates plus owner write
prefix, reuses prior independent validation for counted/finally.
No source spelling is a target proof.

Recommended next substantial parity intersection: linked callable
scalar locals with one closed ordinary data-record receiver, one
constant own-key read/assignment using existing shared lexical
Reference/descriptor primitives. Record stays internal; only scalar
leaves, no prototypes/proxies/getters/callbacks or host. Acceptance:
two equal records and swapped receivers are same-public but distinct
own identity/descriptor write, retain receiver and pre-write operand
effects, and dormant wrong owned binding rejected at both lowering
and decoder. First factor law-preserving storage/Reference dispatch
from standalone into linked activation via exact precedent adapters;
a new shape-specific evaluator would not meet shared-evaluator goal.

Nested counted prepared scoped full **1116/1117** across 395 files,
sole established authored-mock provenance baseline.

Independent linked owned-record original `96778b24cfa77f68edfd210b7bc0259e77dee296`
uses two equal own-data shapes, confined readonly alias and own
constant-key Get/Put, final direct receiver read, same public [6]/6
for selected left vs right. Strict TS5.9.3 NodeNext, erased JS,
typed GraphDL envelope; Node/Bun scoped independent oracle 2/2.
The native entry sees only scalar; private alias/Receiver/Reference
and alternate store are held phase requirements, not claimed as
direct native instrumentation. Dormant unknown own field TS2339
is compile-only and never executed. Runtime sources untouched.

### Exact linked record audit

P `5ef34cc33d8666a48e6ef456b7da893b56b2bad5` / RPC
`dc4af7c8f55ab840ed8a552a8b3740eafc3fe314`, isolated archive
`owned-record-audit.F990LZ`, only
`structural-esm-linked-owned-record.test.mjs structural-esm-linked-owned-record-oracle.test.mjs`
Node/Bun (local fixture env, scoped durable-follow-up cwd), 5/5
each. Held byte-identical. Common private own-Reference reducer is
imported and used in both existing lexical own-data and linked scalar
rather than deduced from outputs; direct descriptor-current/writable
test independent from paired source/runtime fixture. No new object
wire value or parameters. Prepared wider footer pending at check.
Next proposed real compound own Reference separates key/Receiver
capture and Get from an actual owned RHS call and allows Put only
upon normal RHS; exact grammar awaiting implementation alignment.

Owned-record prepared scoped full **1122/1123** across 398 files,
only unchanged authored-mock provenance baseline.

Independent linked own computed compound hold
`523b861b48e1cbffce01927ff138ffb85038b81f`. Exact strict TS5.9.3,
erased JS, typed GraphDL originals; two equal owned shapes, retained
literal key v and readonly alias, distinct private RHS activation
after Get. RHS owner calls0→1 remains on both paths; throw17
skips Put/profile publication and both records remain4; success
writes selected actual receiver to6 and final direct read returns6.
Native scalar/calls observations and private held Reference phases
are separate. Scoped Node/Bun `structural-esm-linked-owned-compound-oracle.test.mjs`
2/2 each; dormant unknown computed key TS7053 never native.
No host, object inputs, escape, or wire change.

### Exact linked own compound audit

P `f5262afc4826aeeb977d132c70029e100eb29e02` / RPC
`5294460cd59f875829ae643a75241fef260af93a`, independent frozen
archive `owned-compound-audit.9IHecA`, scoped Node/Bun
`structural-esm-linked-owned-compound.test.mjs
structural-esm-linked-owned-compound-oracle.test.mjs` each 4/4,
held byte-identical. Independent authored native expectation,
actual compiled/neutral/socketless pair and malformed checks.
Prepared broader run nonterminal; no duplicate broad.

Next meaningful composition after common evidence: lift retained own
Reference across already owned async RHS/pulse using the current
resumable body mechanism, no hook, new object input, or authority.
Explicit held pre-release Get/stable receiver and occurrence; exact
resumption then Put after RHS success, or retain prior RHS write and
no Put/publication on reject. If portable implementation cannot reuse
both existing declared mechanisms, do not substitute another isolated
fixture runner.

Linked own compound prepared scoped full **1126/1127** across 400
files, sole historical authored-mock provenance baseline.

Independent common own Reference phase `5047e602c37df981672a5f87810c156143aef253`
holds 12 standalone lexical/current descriptor plus linked direct/
compound normalized cases, with five forged Receiver/Get/RHS/Put
tests. Exact positive held source and artifact remain independent
obligations per profile. Node/Bun scoped 1/1 each.

Independent retained async own Reference held
`e0efdb8e5f5186d966b93d1f52dfa20e4bbd94c5`, strict TS5.9.3
typed originals only plus local emitted native ES modules. Declared
named async choose(3) owns same-shape left/right and readonly alias;
one synthetic scalar pulse fulfils0 or rejects17. Native held
prior to observable terminal, exactly one open; normal scalar
[4]/4 same both owners despite real Put4→4 in held private model;
reject17 no Put or publication, different provider/caller resume.
Node/Bun scoped 2/2 each. No native microtask identity assumption
or user authority, no external fixture/host.

### Exact linked retained async Reference audit

P `23df3efb120249808b557734ed2bd408773a7f6b` / RPC
`297ca60e1ec58a2e6b3601b16f645bbfe943a4ee`, archived independently
as `async-own-ref-audit.9YeKW1`. Only exact pair/oracle tests
`structural-esm-linked-async-reference.test.mjs structural-esm-linked-async-reference-oracle.test.mjs`
under durable-follow-up Node/Bun with local TS/YAML/primitive paths
and DO_NOT_TRACK: 4/4 each, original held model byte-identical.
Four paired owner/disposition cases; exact child body-pulse-4 and
caller body-caller-1 separate; stale and cross-owned receipts denied
by scoped test. Prepared broader nonterminal, no duplicate broad.

Next substantial confined object seam: use existing standalone owned
Array index/length read/write inside linked scalar activation:
short literal, fixed own numeric index, readonly alias, distinct
same-shaped arrays, scalar-only observation and no escape.
Initial bounded case excludes resize, holes/delete, iterators, and
object args. Prefer shared indexed property adapter/validation,
not a new special runner. Await exact existing capability scope.

Prepared scoped owned-Reference consolidation full **1127/1128**
across 401 files; retained async Reference full **1131/1132** across
403 files. Sole unchanged authored-mock provenance baseline in each.
The frozen trial's local driver refuses caller ticket, foreign same-
artifact run ticket, mismatched site, and repeated old receipt. The
first three attempts separately compare the unchanged held snapshot;
duplicate after settlement is refused, with physical state stability
not measured by that existing driver. New independent phase can add
that explicit terminal-frame comparison. No network endpoint.

Independent abstract Reference/resume hold
`cbe695deb041a2baf143b520658f9628005b1153`, 8 Cartesian rows of
Receiver × current writable × fulfill/reject, 64 step rows and 18
forged proof candidates; initially only shape-checked, candidate
checker/verdict separate. Symbolic nonwritable lane cannot imply
mutable descriptors in held linked original. Caller/family mismatch,
foreign Receiver, activation/occurrence/site, wrong key, mutation of
current value on failure, duplicate, and stale pre-suspend read
substitutions are explicit denials.

Independent owned indexed Array original
`e716e0f91ac46b0c818d66dd01c4bc9d9e453e30`: exact strict TS5.9.3,
erased JS, typed GraphDL, fixed short [4,5], readonly internal alias
and bounded index0 read/write, selected direct index0 scalar result.
Aliased twins return same [6]/6 but different allocation/Receiver.
No length use/write, index growth, holes, resize, delete, iteration,
or object inputs/escape. Dormant TS7015 bad nonnumeric index is
compile-only; scoped Node/Bun 2/2 each, no runtime change.

### Exact retained Reference resume proof audit

RPC `03687683a92185daf44b3a25f8741b32d55aad53`, unchanged
P `23df3efb120249808b557734ed2bd408773a7f6b`, isolated
`ref-resume-proof-audit.KMNR6m`. Only
`structural-reference-resume-proof.test.mjs` scoped Node/Bun,
2/2 each; independent held proof file exactly equals cbe695de.
All eight cases/64 rows accepted (including case reordering), all 18
forgeries separately denied. Prepared full **1134/1135** across 404
files, sole known authored-mock provenance.

Scope: fixed one-provider/site/occurrence with fresh registration;
symbolic old/current/RHS names and receiver retention, not general
FIFO/fairness, host authority, source refinement or heap theory.
Current nonwritable cases model abstract Put refusal, not mutation of
the actual private linked descriptor during suspension. Candidate
Array pin not yet received. Recommended next proof after its
verification: one bounded Reference-and-scalar projection relation
across Record.v and Array[0] fixture adapters with exact source/byte
compatibility for erased synchronous counterparts, plus typed-only
held suspension as a separate case. Demonstrate owner-correspondence,
current-state Put and rejection under same scalar outputs; do not
claim typed/erased async parity or general heap equivalence.

### Exact confined indexed Array audit; cross-profile projection

P `76cb319454d60783d2217d985606a3282fa86d1b` / RPC
`7ea235a08a48216be0ccb3f90f041bfc5c5d94a2`, isolated archive
`linked-array-audit.9P4L7J`, scoped Node/Bun exact
`structural-esm-linked-owned-array.test.mjs structural-esm-linked-owned-array-oracle.test.mjs`
5/5 each; exact held file byte-identical. Existing lexical and
linked paths use same indexed data helper, linked existing-only,
no length, new indices, holes, delete or escape. Prepared full
nonterminal during audit.

Independent cross-profile held `a72e963bc872925c29316ad54d8de043995d973a`,
10 frozen positive/static cases, 6 forgeries, scoped Node/Bun1/1.
Record string key v and Array numeric index0 unifiable only by
explicit model projection; exact observed key type is retained.
Typed-only suspension a separate case with one accepted provider
resume before caller and actual same-value Put4→4; rejected resume
has no Put. Existing exact profile checks remain conjuncts.

Next actual mixed-activation candidate without source widening:
one ordinary Record and one dense Array declared in the *same*
linked function, use existing own-field and indexed exact writes
and final scalar sum, no compatibility type of object crossing.
An exact source should evaluate their writes in authored order,
then read scalar values from both. A same-output foil swaps two
equal initialization/write routes, requiring kind-indexed receiver
evidence and no unification of index0 with string v. Check each
existing execution artifact unchanged alongside one novel admitted
composition; if actual parser rejects composition, identify the
single closed admission gap, do not claim supported from separate tests.

### Array wide-run uncertainty and mixed source hold

Exact Array prepared broad footer: **1127 pass, 13 fail, 1 error**
across 1140 tests/406 files (335s). Every listed failure reports Bun's
5s timeout; the error includes a scoped native child SIGTERM, and
the existing authored-mock Git subprocesses hit SIGTERM in the same
run. This is not a baseline-only pass, nor does the log establish
a semantic mismatch or prove an environmental root cause. Independent
exact Array 5/5 scoped Node/Bun stands, as does the narrow audit.
No second broad run from this audit.

Exact mixed Record/Array independent `f472e17c5b04bfd72c74df27695f9dc77d4eea72`:
one named choose activation, Record.v and dense Array[0], direct
writes only, sum [12]/12. Foil swaps just ordered writes, final
heap projection identical; dormant array['v'] TS7015 unexecuted.
Strict TS5.9.3, exact erased JS and typed GraphDL wrapper authored,
2/2 each scoped Node/Bun. No new operation, transport value, or
runtime files in this peer pin. Actual shared admission composition
and exact paired execution remain separate.

### Confined Array retry and exact cross-profile evidence

Prepared Array rerun with Bun test timeout **20s**, same isolated
experiment scope and unchanged pins, **1139/1140** across 406 files.
Only historical authored-mock provenance remains; first 5s run remains
inconclusive with its exact timeout/SIGTERM record. This audit did not
rerun either broad suite or assume the cause of initial timing.

RPC `321b9e7eba5670ae9cdeccc182ed6f8d8cd806e8` / P
`76cb319454d60783d2217d985606a3282fa86d1b`; independent archive
`reference-cross-audit.rLlCe3`. Scoped Node/Bun four named
`structural-esm-indexed-reference-projection.test.mjs`,
`structural-esm-linked-async-reference.test.mjs`,
`structural-esm-linked-owned-array.test.mjs` and
`structural-esm-linked-owned-record.test.mjs` both 10/10 with
local fixture dependencies and DO_NOT_TRACK=1. Peer checker+test
byte-identical to a72e963b. Actual stale/foreign attempts explicitly
compare retained result snapshots, typed-only suspended semantics
remain separate from record/array shape projection. No runtime
or host authority change. Await exact mixed pin.

### Exact mixed existing-operation activation audit

P `d4413f6c8e6c1d8bec418def216d99e6ad40b532` / RPC
`ba94d7cae5116e09d6e8a84c8b2561116639e5a1`, isolated archive
`mixed-owned-audit.L8xsjK`, Node/Bun
`structural-esm-linked-mixed-owned.test.mjs structural-esm-linked-mixed-owned-oracle.test.mjs`
4/4 each, local experiment dependencies only. Held exact byte match.
Primitive diff only aggregate-kind admission and shared scalar
slot access, not execution of new opcodes. Selected ordered
Record.v and existing Array[0] writes commute publicly but exact
roles/order held independently; dormant cross-kind denied. Prepared
mixed 20s scoped full nonterminal at audit.
Next mixed scalar branch fixture proposal awaits confirmed actual
gate (branches over individually validated existing operations;
wrong key in unchosen arm remains statically denied).

Mixed aggregate prepared scoped 20s full **1144/1145** across
409 files, sole historical authored-mock provenance. No audit
duplicate broad.

Independent mixed aggregate branch originals
`094fe413b36d9ee892c230973e13f973d068c689`, strict TS5.9.3 exact
erased JS and typed GraphDL, named barrel choose(2/3). Both return
[10]/10 from the sum. n2 puts only Record.v, n3 puts only Array[0],
alternate final own stores and exact guard selection. Dormant else
uses invalid array string key, TS7015 never native. Scoped
`structural-esm-linked-mixed-branch-reference-oracle.test.mjs`
Node/Bun2/2 each. No primitive/source compiler change made by audit;
existing grammar reuse is reported by implementer, pending exact
paired pin and independent archive verification.

### Exact mixed branch evidence audit

RPC `15e225857437002e649ddf92af019d24b6d9a8b9` with unchanged primitive
`d4413f6c8e6c1d8bec418def216d99e6ad40b532`, independently archived
`mixed-branch-audit.9Y3Fh8`. Local experiment cwd, DO_NOT_TRACK,
pinned fixtures only. Node/Bun
`structural-esm-linked-mixed-branch-reference.test.mjs
structural-esm-linked-mixed-branch-reference-oracle.test.mjs` both 4/4,
held oracle exactly byte identical. Existing artifact operations, exact
branch ordinal, only matching owned Receiver written; inactive foreign
key rejected before effects. Prepared 20s full pending as audited.

Next internal Record helper is an admission/lifetime question, not
already tested. Require exactly own shape v:number at private,
synchronous helper and owned physical Record identity borrowed from
active caller, no alias escape/object return/module binding or wire.
Typed annotation is not authority; pure erased JS must use a proved
restricted callsite role or be declared unsupported. No authoring
until implementation confirms real activation and shared store.

Mixed scalar branch prepared scoped 20s full **1148/1149** across
411 files; sole unchanged authored-mock provenance baseline.

Exact independent typed-only private Record borrow originals
`e620769838fb8ed880f2e8c1b12fd2f78216b41f`: strict TS5.9.3
and typed GraphDL authored maps; exported choose has two own records
and only passes one by readonly parameter binding to private
synchronous adjust. Callee retains caller allocation identity,
updates actual own v via confined Reference, returns scalar6.
Foil equal [6]/6 with other actual owned allocation. Held model
distinguishes helper-owned activation ordinal vs caller-minted
physical Record and denies copied receiver/object return. Dormant
wrong shape TS2353 compile only, no malformed native execution.
Scoped Node/Bun2/2 on pinned authored TS/native emitted files.
No claim for erased JS source admission, module/transport object
args, async escape or general borrowing.

### Exact private Record borrow audit and erased gate

P `5ce05ee4b3d2247e6b07281e4d16f5f553771c97` / RPC
`0b6ee71bc89fe04e55f96315fb6fd81faeec3765`, isolated
`borrow-record-audit.LpOMxm`. Scoped Node/Bun
`structural-esm-linked-record-borrow.test.mjs
structural-esm-linked-record-borrow-oracle.test.mjs` 4/4 each;
local pinned dependencies and DO_NOT_TRACK, peer oracle exact match.
Actual same-owner activation checks consumed private offer before
binding and retained exact original caller Record; no object wire
type. Prepared 20s full pending at check.

Erased inference is deliberate future narrow gate, not current
support (original emitter explicitly excludes erased at head, call
and pair closure). Require one uniquely resolved private synchronous
same-module leaf, one terminal call from one owning public caller,
definitely initialized confined one-field numeric record at first
arg and owned scalar formal at second. Independently check *all*
helper uses/all possible including dormant callsites before lowering:
known own field read/write and scalar return only, no rebinding,
storage, capture, suspension, reentry or escape. If admitted,
require exact planned marker + decode/runtime owner checks unchanged;
erasure or annotation alone cannot authorize borrowed identity.

Independent finite private Record borrow proof hold
`1135ed4002d0a70efed2d6e6ba6df15153676e60`, precisely two caller
selection cases and 30 rows, 20 malformed controls. Node shape check
only at initial pin; actual proposed checker still pending. Includes
copied/unissued or wrong-owner offer, same-shape rival allocation,
wrong destination frame, pre-take bind, readonly formal rebinding,
foreign key, duplicate consumption, scalar vs escaping result.
Symbolic atoms are abstract names, not runtime token/auth claims.
Abstract proof separate from typed runtime borrow and prospective
structural erased inference.

Typed borrow prepared scoped 20s terminal **1152/1153**, 413
files, sole known provenance failure. Exact proof RPC
`b97dbf5400a152ccd1430a71e0cb7d12b4c0f7d8` / P
`5ce05ee4b3d2247e6b07281e4d16f5f553771c97`, independent archive
`record-borrow-proof-audit.FG4mPO`: local experiment-only
`structural-record-borrow-proof.test.mjs structural-esm-linked-record-borrow.test.mjs`
under Node/Bun 4/4 each, held objects byte-identical. 2/30 bounded
symbolic proof, 20 refusals; actual paired typed fixture checked
separately. Prepared proof broader pending at check.

Erased independent gate hold `954c7f6802903a6978f3b677106c35d47d199679`:
the only two native runs are exact annotation erasures of previous
typed fixtures; same role/result and prior causal peer expectation,
Node/Bun 2/2 scoped. Five compile-only original controls: dormant
wrong shape, selected known wrong own field, rebound, record escape,
other callsite. These malformed JS sources never execute. Erased
admission not yet independently observed; exact candidate must
derive formal role from the owning prefix+resolved sole call, not
annotation or method-name/same-output guess.

### Exact erased private borrow gate

Proof prepared scoped 20s full **1154/1155** across 414 files, sole
historical authored-mock provenance. Exact erased RPC
`af66d13fbbd9294298d235ba2e2b6bdc02efe1ac`, P unchanged
`5ce05ee4b3d2247e6b07281e4d16f5f553771c97`, independent archive
`erased-borrow-audit.kHzvKx`. Only
`structural-esm-linked-erased-record-borrow.test.mjs
structural-esm-linked-erased-record-borrow-oracle.test.mjs`
Node/Bun 4/4 each under scoped experiment cwd/local dependencies.
Held artifact peer file byte-identical. Exact typed/erased/YAML canonical
bytes reuse existing artifact and decoder/runtime; sole prefix role
inference gates actual private borrow with dormant structural negatives.
Prepared erased broad nonterminal at audit. Next finite independently
authored generator waits fixed exact numerical domain (not grammar
widening or arbitrary generated source).

Erased Record borrow prepared scoped 20s terminal **1158/1159**
across 416 files, sole unchanged authored-mock provenance.

Independent finite authored private borrow hold
`0614932589f05e395ca5ff1a864a45ccd91c4178`. Fixed 48 cases:
v/w × definite initializer pairs [4,4], [4,5], [5,4] × left/right
× numeric args 0/1/2/6. Generates exact closed typed source, erased
equivalent, typed GraphDL YAML and prior reference/activation witness
with original caller allocation and updated selected value. 48
distinct typed source-map shapes, scoped Node/Bun pure holds 1/1;
no native, parser/compiler, decoder or transport invoked by generator
test. Five explicit static-only counterexamples: extra prefix alias,
protected helper, Array mismatch, return escape, additional call.
Unsupported arbitrary source, lifetime escape, async, wire objects.
Actual same-byte compiler/neutral/socketless sampling remains
separate, not extrapolated from the independent enumeration.

### Exact finite borrow audit

RPC `adf2aba97f035d7054beaf06b4fcd63d71eb313a` / unchanged primitive
`5ce05ee4b3d2247e6b07281e4d16f5f553771c97`, archived independently
`finite-borrow-audit.FZN7Vr`. Only
`structural-esm-linked-finite-record-borrow.test.mjs
structural-esm-record-borrow-finite-held.test.mjs` Node/Bun 3/3
each in durable-follow-up with local held paths, DO_NOT_TRACK.
Independent hold and self-test byte identical. Actual 48 neutral/8
socketless, 112 equal-output wrong-owner pairs; 5 authored static
controls for both input languages, no malformed source execution.
Prepared 20s broader still pending at audit. Proposed next
non-authorizing versioned static ownership/effect evidence must
distinguish may/would operations and branch reach from actual effects,
maintain exact owner/structural locator, and not widen source runtime
or convey permissions. Exact witness schema pending.

Finite borrow prepared scoped 20s terminal **1161/1162**, 418 files,
sole historical authored-mock provenance baseline.

Independent versioned static owned effect summaries
`ceea837578e9915f4baab5a589dec3d120bd7977`: five exact preexisting
profiles (Record, Array, mixed branch, typed-only suspended,
private borrow). Structural function/path and semantic local origin
role, exact key type, no dynamic claims. Both branch arms listed
as may, same static summary regardless of chosen guard input;
borrowed formal remains a role, not minted authority. Explicit
`mode:may`, `authorizes:false`. Twelve forged examples include
wrong key/owner/effect path, omitted dormant branch, non-matching
helper and pulse site, false observed mode or authority. Pure
Node/Bun1/1 shape tests; checker/actual source lineage pending.
No runtime change, source widening, permissions, grants, remote
wire contract, or proof that described effects actually happened.

### Exact owned may-effect summary audit

RPC `4b3507c5aea77107135a102f200a049a3c26bd30` / unchanged P
`5ce05ee4b3d2247e6b07281e4d16f5f553771c97`, independent archive
`owned-effects-audit.dgfngZ`. Only scoped
`structural-esm-owned-effect-summary.test.mjs
structural-owned-effect-summary-held.test.mjs` Node/Bun 3/3
each, local paths and DO_NOT_TRACK. Individual hold and shape test
byte-match ceea8375. Exact 10 source/IR lanes with bounds,
12 malformed summaries, non-authorizing may semantics, actual reject
or unselected branch may omit described operation without discrepancy.
Prepared 20s broad nonterminal at audit. No source/runtime changes.

Next one readonly alias prefix before sole terminal borrow still
awaits full/shape confirmation; no authoring before gate.

Static owned may-effect summary prepared 20s scoped terminal
**1164/1165** across 420 files, sole unchanged historical authored
mock provenance. Report non-authorizing; no runtime semantics change.

Independent readonly-alias-before-private-borrow exact held
`e517b4790bb6a68adb66e01b48951119ed43832c`: strict TS5.9.3, true
erasure, typed GraphDL envelope and two exact originals same scalar
[6]/6, opposite one of two definite allocations through a single
const alias. Original allocation [caller frame,allocation role]
retained through prepare / readonly callee bind / own Get+Put and
scalar terminal. Four malformed sources unexecuted (let/rebind,
second alias, wrong shape, unused alias/direct borrow). Scoped
Node/Bun 2/2 each. No asserted source admission/authority until
paired actual candidate, and no runtime semantics edits by auditor.

### Exact readonly alias borrow audit

P `6c6577511ccf167b37101bb3151eba51ad08eaa5` / RPC
`fbaa3d70788adeb94fc9b629beed06029a2162bd` independently archived
`alias-borrow-audit.n4xRzD`. Experiment-only Node/Bun
`structural-esm-linked-alias-record-borrow.test.mjs
structural-esm-linked-alias-record-borrow-oracle.test.mjs` 4/4
each, local dependent files, DO_NOT_TRACK. Independent oracle
byte-identical. Primitive diff validation-only, exact one readonly
alias ownership/source checked; no new execution operation, borrow
permission or mutation authority added by static summary. Prepared
20s broad still nonterminal at audit.

Prospective one synchronous protected region close: ideally sole
borrow remains terminal in caller's try, cleanup receives only
scalar Completion after helper returns, owned Record borrow must
already cease, unrelated scalar cleanup may preserve/override.
If protected region inside callee instead, validate exact scoped
leaf no lifetime widening and no alias/reference escape. Current
contract rejects such shapes; no native authoring until shared
reducer and exact grammar confirmed.

Alias borrow prepared scoped 20s terminal **1168/1169** across
422 files, historical provenance only.

Protected caller borrow exact held `ffc02139e380ca605f9c0efaf36128917c748646`,
original source commit `fab565d77da9cf6ded6404db858cda2f13dd943f`
unchanged thereafter. Strict TS5.9.3/erased/YAML, two definite
Record allocations, one terminal private borrow in caller's
protected body and no alias. Scope helper returns scalar and
closes before caller cleanup on right.v, even if same physical
right selected. n2 both [6]/6 (right final 5 or 7); n3 both
throw17 (right final 5 or 8), retained earlier writes and no
publication. Extra direct borrow in cleanup is admission-only
negative (not a TypeScript type error claim); never natively run.
Original scoped native/control Node/Bun2/2 each, updated pure
phase test1/1. Candidate exact planner/decoder/paired run not
verified at peer hold. No host or runtime semantics authority.

### Exact protected private caller borrow and common custody

P `dad4fedce7c8bbbe654697a4b23b559be639a0c2` / RPC
`81c20c455bd48a96c97ff19a734db6583d311c6e`, independent
`protected-borrow-audit.IG8sUk`: scoped Node/Bun
`structural-esm-linked-protected-record-borrow.test.mjs
structural-esm-linked-protected-record-borrow-oracle.test.mjs`
4/4 each, local experiment paths, hold byte exact. Primitive diff
retains existing execution path and adds decoder/slot admissibility
for one terminal protected call. Helper ends before caller cleanup;
private Record does not become a module/export/transport value.
Prepared 20s broad still pending at audit.

Independent common custody `5784368d8ce7e3db7a1570ef77c891c5c7c0aa95`,
14 old normalized witnesses incl static profiles, 7 forged owner/
lifetime/cleanup controls; Node/Bun1/1. Common phase constrains
one physical-caller allocation consumption, readonly borrowed binding,
scalar Completion across helper/caller, actual helper end before
caller protected cleanup and selection. Conjunctively preserves
exact separate peer profile validators; no authorization claim.

Suggested next structural milestone rather than more borrow variants:
one versioned, non-authorizing closed Program route/admission
projection covering existing module edges (named re-export, star
ambiguity, static/dynamic namespace cache) and closed construct,
call, borrow, async scalar role usage before any execution. Verify
independent original graph/AST vs exact artifact decoder admission
and exact route to defining slot/role, plus local parsed-source route
ownership without claiming all grammar or granting authority. Finite
matrix of valid profiles plus dormant wrong-kind, same output wrong
import owner, path/namespace incidence tampering. No runtime AST
changes; add integrated design only where checks independently
re-derive actual evidence, not a generic index of passing tests.

Protected caller borrow prepared scoped 20s terminal **1172/1173**
across 424 files; sole unchanged historical authored-mock provenance
baseline. No duplicate audit full run. Next approved read-only
Program admission/route projection limited to selected existing
named/reexport/star/namespace and call/construct/borrow/async roles.
Membership/use are descriptive static facts, not authority; exact
original AST vs artifact must be checked independently.
Independent held corpus awaits implementation schema; no source or
runtime widening and no duplicate extractor.

Independent static Program route hold
`a62761baaa9c329f0332db9aa1883e94b64d36b5`: 7 exact projected
scenarios across protected private borrow, typed async, typed mixed
barrel construct/live-call, shared vs explicit-override star, and
shared vs explicit-override namespace. Named immediate and defining
module/index role, namespace's own derived membership per alias,
static mode and authority false, UTF-16 canonical row order.
Ambiguous named binding cannot create an admitted summary; ambiguous
namespace name omitted (explicit override realized).
14 malformed owner/edge/role/arity/namespace/canonical/authority
controls. Pure scoped Node/Bun1/1, actual derived bridge still
separate. Does not attest full ResolveExport walk, actual invocation,
runtime admission/authority, or arbitrary Programs. No source/runtime
changes or compiler implementation in peer.

Read-only confined Array.prototype.map assessment (no authored
fixture): scalar-map-cut.mjs handles keyed JS Map and its
iterator, not Array mapping; Cap’n result mapping is unrelated.
Shared closed-indexed-data-reference.mjs supplies physical
read/write/key custody and existingOnly; current scalar worktable
supplies checked private synchronous activation and scalar
Completion, but no existing dense traversal plus fresh result
Array kernel. Next substantive cut only if one reusable reducer
captures initial length, visits known existing numeric indices in
order, calls the actual private owned callback, places exactly
one result per visit, cleanly abandons partial private array on
abrupt while preserving observed effects. Small authored [4,5]
vs [5,4] same geometry/output sum but distinctive callback order,
throw first suppresses next visit/publication. No host .map,
species/custom prototype, sparse elements, thisArg, array inputs/
escape or runtime/transport changes until aligned.

### Exact static route audit and held dense Array.map

RPC `75f5b08e3a6c405eb018c3e82621770844b2c60b` / unchanged
P `dad4fedce7c8bbbe654697a4b23b559be639a0c2`, isolate
`route-summary-audit.Y5UMua`, scoped local Node/Bun
`structural-program-route-held.test.mjs structural-program-route-projection.test.mjs`
3/3 each. Independent hold and test byte-identical. Seven actual
static original/decoded role cases, 14 forged projections and two
separate ambiguous/dormant admission denials. Not a full path,
execution, permission, or runtime semantics claim. Broader pending.

Independent dense Array map originals
`a3a6dc5154ea1950301878992eab84113fabdd46`, strict typed5.9.3,
true erasure and typed GraphDL; fresh confined result array and
actual private callback concept (candidate verification separate).
Exact order [4,5] vs [5,4] has same public [11], same accumulated
seen9; abrupt second vs first both throw17 but seen9 vs5.
Private model retains fresh allocation before callbacks, Put per
normal callback, no onward visit/put/publication on abrupt, no
observable partial result. Negative thisArg admission-only, never
native. Scoped Node/Bun `structural-esm-linked-array-map-oracle.test.mjs`
2/2 each. No species, hole, prototype, host, external, array inputs/
escape or permission.

### Exact dense mapper audit

P `f899455a0c52ee8a441e56b8d672a275f0218442` / RPC
`e3670f27f3061bde25215afba6e7ea4b6d0bbcda`, isolated
`dense-map-audit.lRG2Q6`, scoped Node/Bun
`structural-esm-linked-array-map.test.mjs structural-esm-linked-array-map-oracle.test.mjs`
4/4 each with local fixture dependencies and DO_NOT_TRACK.
Independent model byte-identical, actual private scalar lift frames,
shared indexed path, fresh dense destination with ordered writes,
callback abrupt publishes no array/output, unsupported thisArg,
sparse source/roles rejected. Candidate broad pending at audit.
Prior static route prepared 20s full **1176/1177** across 427
files, sole known historical authored-mock provenance baseline.

Read-only sparse successor assessment: use literal [4,,5] vs
[4,5,,] (length3, hole indices1/2) with present-only output reads,
same [11] and seen9 but exact skip/ownership and result hole
differ. Must share own indexed presence and original length,
explicitly distinguish trailing comma from actual hole token;
no host/prototype/species or explicit undefined. Strict TS
hole inference may include undefined, so exact native/accepted
typing must be proven separately or erased-only stipulated.
No authored successor before exact grammar/type alignment.

Dense Array mapper prepared scoped 20s terminal **1180/1181** across
429 files, sole unchanged historical authored-mock provenance.

Separate sparse evidence only: independent finite proof hold
`74598166ed778551e7767a2acc498a772b6ce378`, 44 scenarios across
length2/3, every own presence mask, fail none or any candidate
index. Sixteen abrupt discards, 28 finishes, 17 malformed owners/
index/key/prefix/termination controls; Node/Bun pure 1/1. Exact
checker audit pending. Native-only separate control
`395996c37a9b3e5d407fb61dc88da173290f1d7a` Node/Bun1/1:
literal [4,,5] vs [4,undefined,5] same length3/sum11; absent
index1 never calls, remains absent in output; explicit own
undefined calls callback and creates own result index. No native
control was admitted to runtime/parser or used as authority.

Next useful source design (not implementation): explicitly bounded
structural number|undefined first formal and exact type refinement
from `if(v===undefined){return 0;}`, then scalar-owned numeric
use only in remaining branch. Pair a real hole (no entry) vs own
undefined (enters narrowed branch), same final numeric sum and
distinct presence/effect; one scalar undefined tag at existing
private callback boundary, no casts, arbitrary unions or wire
widening. If the existing typed AST and runtime cannot yet enforce
branch-local narrowing, preserve this as measured blocker; an
erased-only sparse cut is possible but does not advance typed
convergence and must be labeled separately.

### Exact sparse prefix evidence and strict sparse original hold

RPC `66da52715a1b18fa4f3484b47ef98bffea0a807d` / unchanged P
`f899455a0c52ee8a441e56b8d672a275f0218442`, isolated
`map-prefix-audit.KJ49b7`: only `structural-array-map-prefix-held.test.mjs`,
`structural-array-map-prefix-proof.test.mjs` and
`structural-array-map-presence-native.test.mjs` in durable-follow-up,
DO_NOT_TRACK and local authored fixtures. Node/Bun4/4 each;
held proof and own test byte-identical. Prepared broad **1184/1185**
sole historical authored-mock provenance. This exact cut is evidence
only; no sparse portable source/runtime admission.

Successor independent sparse typed/erased/YAML originals
`97c91f9fa6c235eb50435938fca118ed62a7362f`: length3 source has
either absent or own undefined at index1, exact mandatory optional-
number `if(v===undefined){return 0;}` before numeric callback use.
Same scalar [11]/seen9; one absent input position skips and leaves
result absent, own undefined opens private callback and writes0.
Strict TS5.9.3 and erased originals scoped Node/Bun2/2, malformed
un-narrowed helper TS18048 never executed. Separate expected phase
model tags source and destination own presence, no prototype/species,
host or boundary/payload changes; exact candidate verification later.

### Exact sparse mapping and common phase hold

P `9b37922390b110698756690334a0ff52e9442614` / RPC
`84cc9cff64aad9add7ee7a5738083ff4412af904`, archive
`sparse-map-audit.GLFybh`: exact
`structural-esm-linked-sparse-array-map.test.mjs structural-esm-linked-sparse-array-map-oracle.test.mjs`
Node/Bun4/4 each, isolated durable-follow-up/local fixtures, peer
byte-identical. Exact decoder rejects wrong optional shape, missing
first guard, other uses and more than one bounded exception. Same
scalar/seen but actual hole skip versus guarded undefined callback.
Prepared 20s broad nonterminal at audit, no duplicate full.

Common independent dense/sparse phase `519cd000fd756fb8c3d679a46f39cd82353b4896`,
Node/Bun1/1, eight previous execution/static shapes and six forgeries.
Exact role of fresh result/captured length, monotonic callback frames,
presence/guard and indexed put, no continuation or publication after
abrupt. Check conjunction includes original peer oracle. Not a
runtime proof or new admission.

Read-only bounded Filter assessment: mapClosedIndexed currently
allocates destination at captured input length and writes the same
index unconditionally for each present visit. Existing source cursor,
own indexed storage, scalar invocation and abrupt prefix are shareable;
Filter needs one intentional output strategy (fresh length0,
append unchanged original value at independent destination index
only on true) and explicit private boolean return (or sound
boolean-only exact AST role), neither demonstrated today. Reuse
a single cursor/callback transition, not host Array.filter or
duplicate runner. A useful same-sum fixture accepts two equal values
by predicate provenance or uses equal final sums with different
accepted source indices; test a false in the middle, exact compact
placement and prior/abrupt stop. No sparse/species/Boolean wire
expansion or authored successor until scope confirmation.

### Sparse diagnostic restoration and dense Filter hold

Initial sparse 20s scoped **1187/1189** (434 files): one prior own
Array negative still rejected but exact diagnostic changed, plus
historical authored-mock provenance. Corrected join RPC
`84423b01697a6a9fd8026253d8b61f690aff1f11` / unchanged P
`9b37922390b110698756690334a0ff52e9442614`, isolated
`sparse-join-repair-audit.Im29wu`. Four scoped tests files:
linked-owned-array, linked-array-map, linked-sparse-array-map,
array-map-common, prefixed structural-esm and .test.mjs.
Node/Bun8/8; prior diagnostic source and independent AST conditions
unchanged, old known phrase restored while retaining sparse name,
negative test not edited. Shared peer join byte-identical.
Corrected join prepared broad pending at this audit.

Independent dense Filter source and phase
`d07bfe1eea5c62fdb537e140ecdecc614c37c77b`: strict TS5.9.3
and erased originals/native, typed GraphDL. [4,6,5] and [5,6,4]
produce equal [9]/9, seen15, compact result source orders [4,5]
and [5,4]. Actual predicate v<6 must be Boolean, middle false
writes no slot; caller result starts private length0. Middle throw17
retains seen10/11, no further visit or public result. Static-only
thisArg is unsupported, never executed. Scoped Node/Bun2/2 each
on independent tests, no runtime change/no admission verification.

Corrected sparse join 20s scoped prepared **1189/1190** (435
files), old diagnostic incompatibility absent, sole historical
authored-mock provenance. No duplicate wide audit.

Extended independent Filter hold `7da23acf966795519ad8a313eb928862b9d06a4c`
includes exact early-stop [6,4,5] (seen6, zero successful compact
writes), late-stop [4,5,6] (seen15, two compact prefix writes).
Both emit same error17 with no result publication; separate private
trace asserts no further callback/mutation. Prior four originals
unchanged; new strict TS5.9.3/true erased native and typed GraphDL
fixtures, Node/Bun scoped2/2 each. Static-only thisArg still never
executed. No runtime grammar/semantics change by auditor; exact
candidate pair audit pending.

### Exact dense Filter audit and common traversal phase

P `4dc815f5e6bccadc756dc9648c908fa1c4e35330` / RPC
`195543db5e92e2cfc2d39b89ab18eec1e0330c76`, independent
`array-filter-audit.Fi1WPt`. Only scoped Node/Bun
`structural-esm-linked-array-filter.test.mjs structural-esm-linked-array-filter-oracle.test.mjs`
with local dependencies and DO_NOT_TRACK, 4/4 each, peer oracle
byte-identical. Actual shared indexed traversal and private Boolean
leaf, compact destination and early/mid/late cutoff. Prepared
20s broad still active at check, no rerun.

Independent common traversal hold `a8eedc8c68dd685b1f5a49a640892ae7d3edc8c2`
combines dense/sparse map, dense Filter over prior exact witness
schemas. Fifteen held incl static outcomes and seven forgeries;
Node/Bun1/1. Exact compact rank separated from traversed source
rank, actual original value appended for true, no write on false,
no continuation/publication after abrupt. No runtime or authority.

Next bounded explicit-initial Reduce assessment: traverseClosedIndexed
currently mandates allocation of an output Array and Put policy, so
factor a shared owned cursor/invoke kernel with a third no-destination
strategy, not a duplicate loop or dummy Array with fake events.
Strategy prep owns one scalar initial accumulator2, invokes existing
closed private two-scalar leaf with exact prior accumulator/value,
selects scalar returned as next; abrupt leaves prior store and latest
accepted accumulator but never invokes subsequent site or publishes.
Use six exact proven dense itineraries and private callback profile
rather than new effect/array authority. No seedless, sparse, host,
species, array args or wire expansion, no authored successor yet.

### Exact traversal join and first explicit-seed Reduce hold

Dense Filter scoped 20s full **1193/1194** across 437 files,
historical authored-mock provenance sole. Joined RPC
`061d6bf02d69cb1fdcabf90ca37cdad266f1535c` / P
`4dc815f5e6bccadc756dc9648c908fa1c4e35330` independently archived
`traversal-audit.cFI2Zd`. Scoped Node/Bun four named files
`structural-esm-owned-array-traversal.test.mjs`,
`structural-esm-linked-array-filter.test.mjs`,
`structural-esm-linked-array-map.test.mjs`,
`structural-esm-linked-sparse-array-map.test.mjs`; 7/7 each, local
paths and DO_NOT_TRACK; independent combined hold+test byte exact.
Prepared traversal broader pending at audit.

Independent explicit-seed Reduce hold
`df6ed6864fac22e88dd18693145edf3663e91c03`: six exact typed/erased
native dense itineraries, typed GraphDL, initial scalar2 and private
binary callback, prior accumulator and owned write order, same
[17]/17 successes yet different accepted accumulator chain. Early
throw17 retains only seed2; late throw17 retains 11, no further
callback or publication; no output array. Unseeded source is
compile-only and not executed. Scoped peer Node/Bun2/2 each.
No implementation or broader run by auditor.

### Exact Reduce audit and common no-destination traversal

P `2b11382afbde35967eada1bdd0110ea95d7ae248` / RPC
`4ca0cf1827935a6ac84a9f1301743c00bcd15a01`, independent isolate
`array-reduce-audit.60cuzb`. Scope durable-follow-up with local
fixture paths and DO_NOT_TRACK: Node/Bun
`structural-esm-linked-array-reduce.test.mjs structural-esm-linked-array-reduce-oracle.test.mjs`
4/4 each, independent hold byte-identical. Actual shared cursor,
binary callback with carried input/result, no destination Array and
stage cutoff. Reduce prepared20s broad pending at audit; prior
traversal join **1194/1195** across 438 files, sole historical provenance.

Combined four-profile independent phase
`47591d7fdd931e08c50bcd8e0f57bf765a51f07c`, Node/Bun1/1,
22 execution/static old shapes, eight forged roles/key/accumulator/
extra-destination/publication controls. Conjunct with old checks,
no decoder/runtime/authority.

Read-only Map→Reduce: current decoder pins Map to own literal
len2 and immediate scalar read sum in a three-statement body;
Reduce pins literal len3, exactly one owned Array plus an exact
private leaf, same three-statement shape, while cursor enforces
that length. Do not claim current composability. Smallest honest
new cut: retain prior dense Map len2 and allow only one exact
immediately following Reduce on that validated two-element *result*
slot (no other input or alias), one known unary/different binary
leaf plus owner function, initial2; prove actual allocated result
identity and two accepted accumulator updates, no secondary
destination, Map abrupt suppresses any Reduce activation.
Bound leaf values preserve exact scalar policy; no general length/
branch/sparse/wire new authority. Exact foil compare preexisting
same-mapped-value separate owner substitution or same total with
reversed source order. No source candidate authored yet.

Independent confined Map→Reduce pipeline hold
`3822a1d01e5be95cff2bceb36633c628ff5fcc67`, exact strict TS5.9.3,
true erasure and typed YAML. Two dense source elements; private lift
opens fresh mapped owner2, same mapped identity becomes the sole
Reduce receiver immediately after completion with explicit scalar
seed2. Global callback frames 2–3 and 4–5. Normal reversed sources
both [13]/seen20, distinct mapped order/accumulator. Map early/late
throw17 suppress all Reduce; Reduce early/late throw17 retain mapped
effects and prior accepted scalar, no publication. Static source
substitution TS-valid but out-of-profile and never native. Scoped
Node/Bun oracle2/2; no runtime or role changes by auditor. Exact
Reduce broader not terminal as last checked, no duplicate wide run.

### Exact four-strategy traversal evidence and next structural route proof

RPC `b7b2fca41581d09cd686e5bb1bef72d40fc819d4`, unchanged P
`2b11382afbde35967eada1bdd0110ea95d7ae248`, independent isolate
`traversal-stage-audit.joVtUK`, only
`structural-esm-owned-array-traversal-stage.test.mjs` and four
`structural-esm-linked-{array-reduce,array-filter,array-map,sparse-array-map}.test.mjs`
under experiment cwd with local fixture env and DO_NOT_TRACK.
Node/Bun 9/9 each; peer checker/test byte-identical. Actual
frozen pairs remain distinct from held 22 cases/eight forgeries.
Prepared scoped 20s **1199/1200** across 441 files (sole baseline),
predecessor Reduce prepared **1198/1199** across 440 (same baseline).
No duplicate broad.

Next after pipeline: bounded Program route *derivation* evidence,
not another collection method. Extend versioned non-authorizing
summary (which only records requested/defining endpoints) with
independently checked finite ResolveExport derivation for existing
cyclic star, same-binding diamond collapse, distinct ambiguity,
and explicit-override short-circuit. Exact query module/name and
visited-cycle guard, ordered child results/role and final defining
slot, no scalar equality as binding identity. Ambiguous named
imports have denial evidence but no admitted summary, whereas
namespace filters omit the ambiguous name. Reuse already frozen
original/decoder graphs; optionally join one existing held readiness
scope only as a distinct proof of no effects before successful link.
Avoid claim about general export resolution, scheduler or permission.

### Exact confined Map → Reduce audit

P `c2a78667eb19de202843c46e3beb72d134383489` / RPC
`22c82f8a7d222577db87f32befd0a6e9d85fe146`, independently
archived `map-reduce-audit.ZyAPX8`, scoped only
`structural-esm-linked-array-map-reduce.test.mjs
structural-esm-linked-array-map-reduce-oracle.test.mjs` Node/Bun
4/4 each with DO_NOT_TRACK and pinned local paths. Peer exact
byte match. Actual admission binds second consumer to physical
fresh Map destination and rejects earlier equal-shape source or
third declaration before effects; actual neutral/local socketless
callbacks preserve exact stage/rank and no later stages after
failure. Prepared broader running. No native negative execution,
host, deployment, general source parity or authority assertion.

Next independent cyclic route proof corpus awaiting exact schema:
frozen supported graph and query results including missing and
ambiguity refusal vs namespace omission. No source/runtime changes
or extractor duplication.

Map→Reduce scoped 20s prepared **1203/1204** across 443 files,
historical authored-mock provenance sole. No duplicate broad.

Independent cyclic Program route derivation hold
`8c41d2f0cfadbc1353ec4358aa9ba13635e88b42`: ten exact fixed
preexisting graph/query cases (/4 3, /5 5, namespace 2) and 14
forgeries, pure Node/Bun1/1. Exact ordered visit/star/indirect/
cycle-cut/defining/ambiguity events, requested module+name and
defining slot. Shared repeat query guard isn't confused with a
second distinct cell; explicit override bypasses star traces;
missing/ambiguous named denied vs realized/omitted namespace
member. Report non-authorizing and pre-execution, no full
arbitrary resolver or authority. Implementation full pending.

Optional independent pipeline phase hold
`96128ebe697916c095a57f59061944bf7b330316`, seven old shapes
including static, four malformed/cutoff controls, Node/Bun1/1.
Map completion and exact fresh allocation consumed by Reduce,
same slots/visited values and distinct callback frames, no extra
result allocation or terminal publication on abrupt. Implementer
has separate exact raw connector already; no need duplicate
production/evidence code. Neither hold changed source/runtime.

### Exact route derivation and pipeline evidence audit

RPC `f753a24bdc16d6db7540877361e82936b16b5fcb` / unchanged P
`c2a78667eb19de202843c46e3beb72d134383489`, isolated
`cyclic-route-audit.ZCIFgi`, only scoped Node/Bun
`structural-program-route-derivation.test.mjs`,
`structural-program-route-derivation-held.test.mjs`,
`structural-esm-array-pipeline-custody.test.mjs`,
`structural-esm-linked-array-map-reduce.test.mjs`, 5/5 each
with local fixture paths and DO_NOT_TRACK. Route hold and self-test
byte-identical. Ten exact authored/pinned routes plus 14 forged
projections; denied named original/artifact do not evaluate, checked
inert resolver probe separately. Actual pipeline combines exact
canonical/neutral/socketless and independent previous peer witness;
integrated connector separate from optional auditor connector.
Prepared broad pending. No runtime/wire changes or authority.

Next ordinary parameter-default read-only assessment: legacy RPC
bounded-recursion already calls the lazy withUndefinedBindingDefault
helper, with native/pair tests distinguishing omitted versus explicit
undefined (raw argument count untouched), supplied zero, and prior
formal/TDZ in bounded separate profiles. Linked ordinary scalar
prepareScalarCall has exact arity and no initializer phase; no
admission implied. Worth reusing the same tiny undefined selection
in neutral ownership, preserving exact old artifact bytes and effect
order; one scalar named parameter, same-owner known initializer
leaf with held side effect and optional numeric throw before body,
no destructuring/rest/arbitrary calls, general undefined transport
or owner authority. No new authored fixtures until exact alignment.

Cyclic route/pipeline evidence prepared scoped 20s terminal
**1206/1207** across 446 files, sole historical authored-mock
provenance. No duplicate broad.

Independent exact linked parameter-default originals
`1819f0604c9a44db594afc8b017b049f0fb7e5d8`, strict TS5.9.3,
true erased JS and typed GraphDL. Same [0]/0 omitted, explicit
undefined, supplied0; omitted argc0 vs explicit argc1 but both
lazy same-owner private unary seed runs once and retains seen1,
supplied actual skips seed and retains seen0. Omitted abrupt keeps
initializer effect then throw17 before local bind/body/publication.
Excess actuals TS2554 before emit and never native. Scoped
Node/Bun `structural-esm-linked-parameter-default-oracle.test.mjs` 2/2
each. Native sees scalar/seen only; exact argc/formal phase is
independent held model, no transport or authority claim.

### Exact named default binding audit

P `8db55969c237b6b7f999ba54ae3c121ba2505bbb` / RPC
`af9d19f0f91f8e5b1801ac55592a64f17d66b5ba`, isolate
`default-audit.p6uPzQ`. Only scoped Node/Bun
`structural-esm-linked-parameter-default.test.mjs structural-esm-linked-parameter-default-oracle.test.mjs`
4/4 each with DO_NOT_TRACK and pinned local dependencies, peer
hold byte-identical. Actual small closed-binding-default selector
shared with lexical path, single new linked private scalar activation
includes argument presence tag and initializes prior to body.
No unrestricted explicit undefined, transport or authority change.
Prepared broad nonterminal at audit. Bun existing legacy extensionless
TS resolution remains separate from scoped Node verification.

Read-only second-formal scope: current default decoder/activation
supports one formal, entirely initializes it before any body, so no
ordered sibling binding in this exact pin. Smallest honest successor
requires first numeric formal, then trailing b default reads that
already initialized same activation slot (e.g. a+1), keeping raw
argc and exactly lazy undefined-only selector. Compare op(4),
op(4,undefined), op(4,5) equal effects/public scalar5; prior slot
and fallback read ownership evidence matter. Later formal/self-read
must stay static denied (strict TS ordinarily rejects), unless a
separate exact shared role can represent its uninitialized frame cell
and model native erased runtime behavior; do not infer from earlier
legacy TDZ or execute malformed fixtures. No successor authored yet.

Single-formal default prepared scoped20s terminal **1210/1211**
across 448 files; sole unchanged authored-mock provenance.

Independent ordered default `a38c009106808b5bff9f1cb97e94bd8ba9d29423`,
exact original source commit `388c4c6b7ecc1456e7853905a91f532e121f0ee1`.
Strict TS5.9.3/erased/YAML, first a initialized by lazy private
seed(0) or actual before second b may read same-frame a then
bind a+1. argc0/1/2 and explicit undefined distinct, same scalar
1 and 5 foils. Seed abrupt retains write and prevents opening b,
choose body or publication. Later/self reference TS2372/TS2373
static only, never native; no linked TDZ execution claim.
Node/Bun2/2 scoped authored exact, normalized prior-read row
repin same sources and model-focused1/1 each. No runtime edits.

### Ordered two-formal defaults: independent scoped audit
- Exact P `d3e655c20854bf84d841f59b64446a2d375abb93` / RPC `9a36d7923e76ad3131576fa48e663c365c4ccb10`, archived under `ordered-default-audit.HTLKZD`. Exact fixture directory and both oracle files match held `a38c009106808b5bff9f1cb97e94bd8ba9d29423`.
- Cwd was the archive's `rpc/experiments/durable-follow-up`; `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML and TS5.9.3 via `INLINE_PROGRAM_YAML` and `HELD_TSC`. Ran `node --test structural-esm-linked-ordered-default.test.mjs structural-esm-linked-ordered-default-oracle.test.mjs` and corresponding `bun test`: 4/4 each. Only authored originals, neutral and socketless local MessageChannel; static wrong later/self reads never run. No repository-root or broad rerun; prepared broad still streaming at audit.
- Common phase-only hold `376887b8c55ce001b5422710c94493b343f08c44`: `checkParameterDefaultEpisode` across 13 frozen profiles/lanes (3 static denials) and 8 malformed witnesses, Node/Bun 2/2 each on `structural-esm-linked-default-common-oracle.test.mjs`; validates argc/presence, left-to-right binding, actual earlier same-frame read, scalar owner write, abrupt cutoff. No general TDZ, wire undefined, or authority claim.
- Read-only next seam: original imported scalar CALL is capped at two actuals. Prefer one rest-only formal with two literal scalar actuals and confined fresh dense array reads at indices 0/1; do not assume prefix+2 or arbitrary spread/escape admitted.

### Joined default evidence and rest peer
- Prepared ordered-only scoped footer: **1214/1215** across 450 files, sole historical authored-mock Test262 provenance failure (no corpus execution). Exact common evidence RPC `bbd3299866dd64e0b77f02659395c806db68eb53` / unchanged P `d3e655c20854bf84d841f59b64446a2d375abb93` checked independently from `default-common-audit.lR7mXI/rpc/experiments/durable-follow-up`, with archive-local `ORDINARY_PROGRAM_CUT_ROOT`, `DO_NOT_TRACK=1`, local pinned YAML and `HELD_TSC`. `node --test structural-esm-linked-default-common-oracle.test.mjs structural-esm-linked-ordered-default.test.mjs structural-esm-linked-parameter-default.test.mjs` and corresponding `bun test`: **6/6 each**. Both independent common files byte-match `376887b8`. Only authored fixtures and neutral/socketless paths. Joined broad still streaming; no second run.
- Rest-only held `2b213ed0a98b08f9f5b4626621c919e0655722d8`: exact strict-TS .mts, erased .mjs and typed YAML, fresh modeled receiver and ordered scalar inputs/reads, two equal-result authored original lanes; static spread and wrong arity TS-valid, nonnumeric TS2345; none of four controls interpreted natively. Scoped `structural-esm-linked-rest-oracle.test.mjs` Node/Bun each **2/2** with pinned `HELD_TSC`. This is independent held evidence, not a candidate runtime claim.
- Next read-only: existing borrow consumes opaque one-use offer and requires exactly one physical owned field, with no portable object. Existing undefined selector is reusable; useful destructured default requires one precisely annotated/inferred optional numeric own field or a separate occupancy extension; absent key is not already covered by this borrow. For minimal first cut require explicit own undefined versus supplied numeric and a single synchronous private formal; get once on the consumed physical receiver, take only undefined, enter body after new scalar binding, no target reuse/escape. Need distinct private admission route and exact phase evidence, not a syntax erasure claim. No fixture or candidate edit.

### Exact linked numeric rest audit
- Common defaults prepared scoped 20s footer **1216/1217** across 451 files; sole historical authored-mock provenance failure.
- Exact rest P `305e6230e912090988352b08ecc8efa1c4028804` / RPC `a68ff572e1e4786f89e4f04e985889ecc412dfe5`. Independent archive `rest-audit.wvDq1n`; fixtures and both oracle files byte-match held `2b213ed0a98b08f9f5b4626621c919e0655722d8`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML and `HELD_TSC`. `node --test structural-esm-linked-rest.test.mjs structural-esm-linked-rest-oracle.test.mjs` and corresponding `bun test`: **4/4 each**. Rest full still streaming, no duplicate. Only trusted authored native originals, neutral and socketless MessageChannel; invalid source/IR never executed natively. Exact two scalars in order, one callee-owned fresh dense rest receiver, existing indexed Gets; no spread, arbitrary rest arity, array crossing or extra authority.
- Read-only numeric destructure: favor one private `pick({v}:{v:number},n:number):number` across existing single one-use Record borrow. Consume offer, Get exact checked own field once from caller allocation, bind immutable scalar snapshot; no borrowed object in helper locals, generic patterns, defaults, optional fields, or escapes. Exact pattern admission/runtime role is needed (current borrow binds an object identifier), not blind lowering. No authored fixture in this assessment.

### Rest terminal and one-field destructuring peer
- Exact rest prepared scoped 20s footer **1220/1221**, 453 files, sole unchanged authored-mock provenance failure.
- Independent exact typed-only one-field borrowed destructure held `5409aa4ba858303ef0ee0db0218b74677fe548a1`. Original strict TS5.9.3 and YAML, named barrel, two equal-owned-record selected variants [6]/6 in native Node/Bun, both scoped oracle harnesses **2/2**. Renamed binding and binding element default TS-valid admission controls, wrong field TS2339; none run natively. One Get from exact physical caller receiver, fresh scalar v binding, local copy4→6, caller states left4/right4 and no Put in independent held phase (not inferred from native public scalar). No erased path, defaults, optional, patterns beyond the one exact key, external effect or source/runtime edits in hold.

### Exact typed destructured borrowed snapshot audit
- Exact P `aa317d9d232131a7412d3f578ce16d3d023a2cc1` / RPC `bee23a09c070d801fb06db8333b9188811ca4320`, independent archive `destructured-borrow-audit.HT5keW`. Fixture directory and both oracle files byte-match `5409aa4ba858303ef0ee0db0218b74677fe548a1`. Cwd `rpc/experiments/durable-follow-up`; `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML and `HELD_TSC`. `node --test structural-esm-linked-destructured-borrow.test.mjs structural-esm-linked-destructured-borrow-oracle.test.mjs` and corresponding `bun test`: **5/5 each**; parent’s scoped full still streaming, not duplicated. Exact typed role, scalar bind/read, no callee object binding/Put, previous direct/alias/protected borrow canonical bytes unchanged. Native negatives never execute; no erased support at this pin.
- Read-only erased proposal: current detector derives helper field from two definite const single-field numeric Records and the actual terminal call, not helper behavior or annotations; reuse only after exact direct three-statement caller pattern verified, preserving the original same decoder role, tight readonly scalar body shape, absence of annotations/casts, and no alias/protected/escape. Do not infer from helper spelling or emitted TS. No fixture until approved.
- Common formal phase plan: discriminated defaulted-scalar, rest-dense, and private borrowed-snapshot witnesses. Common pre-body binding schedule where observable and block publication after initializer abrupt; profile obligations remain distinct: original argc/presence + earlier bound scalar; new callee rest allocation and ordered numeric suffix; consumed caller borrow and exactly one physical own Get into scalar, never caller mutation or fresh rest allocation. Keep existing exact phase/source/byte tests and no authorizing inference.

### Erased destructured borrow peer and distinct common formal witness
- Prepared exact typed destructured borrow scoped full **1225/1226**, sole unchanged historical authored-mock provenance failure, no duplicate or Test262 corpus.
- Erased authored peer `58cd261b368e83e3a2edf6e45adf6d8e1f0939a5`: exact annotations stripped from own numeric direct selected main/foil, plus untouched projected scalar phase. Native only main/foil via Node/Bun, both focused 2/2 (cwd `erased-destructured-borrow-held.O9Tg5M/rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1 node --test structural-esm-linked-erased-destructured-borrow-oracle.test.mjs` and corresponding Bun). Static-only renamed/default/wrong-key and separate wrong-shape/alias/protected independent originals; no native execution of controls. Native public scalar alone does not attest owner.
- Common pure phase peer `3f9a1478d70b014508cebf0350b66b5234316e6a`, same tree, `structural-esm-linked-formal-common-oracle.test.mjs` Node/Bun 2/2 each. `checkClosedFormalEpisode` preserves frozen exact schemas and checks 24 cases including 10 static denials and nine forgeries. Distinguishes default argc/presence/earlier formal/cutoff, rest’s fresh callee array and ordered suffix, private Record snapshot’s existing physical caller allocation and one scalar bind without Put. No runtime/authority claim.

### Erased borrowed snapshot and common formal exact audit
- Exact RPC `e0beb3108bd9c73bed5fe268832343ec4b1fee61` / unchanged P `aa317d9d232131a7412d3f578ce16d3d023a2cc1`, archived independently under `erased-formal-audit.OPbknv`. Cwd `rpc/experiments/durable-follow-up`; `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML and `HELD_TSC`. `node --test structural-esm-linked-destructured-borrow.test.mjs structural-esm-linked-erased-destructured-borrow-oracle.test.mjs structural-esm-linked-formal-common-oracle.test.mjs` and corresponding Bun **7/7 each**. Erased fixtures and erased/common independent oracle files byte-match `58cd261b`/`3f9a1478`; exact stage distinction and no invalid authored native. Scoped full prepared log still in progress; do not duplicate.
- Read-only next proposed typed-only optional-value own field (still required key): exact `{v=0}:{v:number|undefined}`, two controlled own literals `{v:undefined}` versus `{v:0}`. Keep private one-use physical own Record capability, one checked Get, existing undefined-only lazy selection, bind numeric result only. Own descriptor presence must differ from numeric/undefined value; no absent/inherited field, generic undefined, cast, wire, mutation, or authority. Today exact numeric borrow guard rejects undefined; confined source/decoder role/shape needed first. Literal zero initializer keeps the two-function provider and avoids authorizing an extra helper call. No native fixture pending exact agreement.

### Four-form bridge terminal and required own-field default authoring
- Prepared exact common formal scope 20s full **1229/1230**, sole unchanged authored-mock provenance failure. No duplicate broad, no corpus.
- Exact independent required-key optional-value destructure default `8a24699c07ccbbebae092874660633638eae62fa` in `optional-own-default-held.8uNWMF`. Strict TS5.9.3, exact erased originals and typed inert YAML. Both authored native lanes [2]/2 but held private physical left own undefined takes zero default vs right own numeric zero skips; exactly one own Get, scalar binding and local copy0→2, unchanged owned states; no Put. Node/Bun each 2/2 on scoped `structural-esm-linked-destructured-default-oracle.test.mjs` with pinned `HELD_TSC`. Absent TS2345; inherited, assertion and nonliteral initializer TS-valid, all compile-only; no malformed native. Assertion has only typed sources. Static source/decoder candidate evidence not yet audited. No arbitrary undefined wire or runtime candidate edits.

### Exact optional own-value default and formal extension audit
- Exact P `e2f03d6be067287da4334227643d2d5204e48fc2` / RPC `c55b8690d16bf7241ab3cba8401ce241dab3af7e`, independent archive `optional-own-default-audit.95Bnae`. Fixture directory and paired oracle files match `8a24699c` byte-for-byte. Scoped cwd `rpc/experiments/durable-follow-up`; `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML and `HELD_TSC`; `node --test structural-esm-linked-destructured-default.test.mjs structural-esm-linked-destructured-default-oracle.test.mjs` and corresponding Bun **4/4 each**. Broad prepared run in progress; no duplicate. Actual exact typed/erased/YAML admission, portable paired evidence and unchanged caller own state; malformed originals never native.
- Independent common extension `c196a1ad3a30e451aa035ff97fb56665fcead227`, `optional-formal-held.Zf1N9w`, existing formal checker API plus `destructured-default`. Same exact public result, but physical owned allocation presence, tagged undefined, selector and captured scalar continuation distinct; no new portable effect. Scoped pure `structural-esm-linked-formal-common-oracle.test.mjs` Node/Bun 3/3 each; 30 witnesses (14 static) and 15 forgeries. Existing private role distinctions retained and no authorizing inference.
- Recommended next larger step: freeze one cross-layer source/artifact/trace corpus contract across existing true named/namespace ownership, confined Map→Reduce (including early abrupt) and borrowed own-default (equal public selector foil), with explicitly separate original native, GraphDL/typed/erased source, exact bytes, neutral and independent socketless executions. One shared receipt ties source/bytes/route/effect/terminal, centrally verified before claims; rejected source never executed. Current borrow/aggregate worktable caps prohibit combining all features in one admitted source, so avoid a guessed composition or fixture/profile count.

### Optional own default terminal; initial cross-layer corpus peer
- Prepared exact optional own-default scoped 20s full **1233/1234** across 459 files; sole unchanged authored-mock provenance failure, no corpus or duplicate broad.
- Independent cross-layer initial manifest/projections and original-content digest pins `d873a76a526ef1bf6d2214fba3a7363e8ddca668` in `program-corpus-held.fJuf5W`. Ten frozen original typed/erased/YAML triplets: named guard main/foil/dormant-arg; Map→Reduce main/foil/map-early/foreign-source; own-default defaulted/supplied/absent. Seven admitted expected witness profiles (one abrupt) and three static denials, not interchangeably terminal results. Derived from independent held specs only, with 11 route/phase/terminal/denial forgeries. Node/Bun **3/3** scoped on `structural-program-corpus-projection-held.test.mjs`; no execution of original sources or authority in this pure test. SHA-256 original map digests bind ordered exact module names/text and raw YAML bytes; no production compiler/runtime dependencies here. Actual candidate receipt/artifact checks pending coordinated schema.

### Linked formal worktable audit and outer corpus envelope hold
- Exact P `76c954397404484ed2997bb549befab3ef71b0d1` / RPC `e758fd0413feb848d0d326c8ca843940c1123648`, independent archive `formal-worktable-audit.Z5azDE`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML and `HELD_TSC`. Ran `node --test structural-esm-linked-formal-worktable.test.mjs structural-esm-linked-formal-common-oracle.test.mjs structural-esm-linked-destructured-default.test.mjs` and corresponding Bun: **7/7 each**. Source/decoder role agreement, nonauthorizing role shape and argc restrictions, actual optional snapshot predecessor; prepared scoped worktable broad still streaming, no duplicate. No network.
- Independent outer corpus hold `9124d92dffc440a291e2bb83fa446f865c3596b5` in `program-corpus-held.fJuf5W` adds `structural-program-corpus-receipt-held{,.test}.mjs` atop manifest/source digests/normalized projections. Pure Node/Bun 2/2 each: ten exact envelopes, 20 corruptions crossing same-result route/phase/source/artifact, forged version/authority/native/denial, all rejected. Artifact identity provided out-of-band; pure harness uses synthetic digests, never claims actual source admission, byte correspondence, native runtime or transport. Candidate paired runner separately owns actual verification; independent forgers accept actual arrays too.

### Stable formal worktable terminal and read-only nullish decision assessment
- Exact formal worktable scoped 20s footer **1236/1237** across 460 files, sole unchanged authored-mock provenance failure. Independent focused previously 7/7 per host. No corpus, no new broad.
- Corpus bridge commit pending from implementer. Read-only proposed next actual optional member and nullish fallback: one exact terminal expression `(n===0?null:record)?.v??0` over an owned numeric one-field `record={v:0}`. Equal scalar0; one branch genuinely skips the own Get and chooses fallback, the other reads actual owned zero and skips. Current linked AST explicitly rejects optional property and has no nullish scalar operand; would need confined explicit syntax and decoder rather than general union/ternary. Existing shared own Reference/primitive nullish predicate fit; validate nullable owned receiver stage separately (primitive predicate cannot consume an object), run predicate only on scalar or private undefined. Smaller own-value `record.v??0` lane would not establish optional receiver skip and own undefined currently restricted to exact default borrow. No fixtures or candidate edits.

### Exact cross-layer Program corpus audit
- Exact RPC `cfda00ad9eed466f23dbf714609e2b07f4ea176a` / unchanged P `76c954397404484ed2997bb549befab3ef71b0d1), archive `program-corpus-audit.iMDPmA`; five held source/projection/receipt files byte-match `9124d92dffc440a291e2bb83fa446f865c3596b5`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML and `HELD_TSC`. `node --test structural-program-corpus-contract.test.mjs structural-program-corpus-projection-held.test.mjs structural-program-corpus-receipt-held.test.mjs` and corresponding Bun **6/6 each**. Prepared broad still streaming; not duplicated.
- Each real contract invocation: all 10 exact source triplets pinned; 7 admitted each compare typed source byte-for-byte to parsed GraphDL + erased JS, separately derive and compare original AST plans and portable decode, then run once neutral and once actual socketless MessageChannel (7 pairs, not 21 transport runs). Normalized full raw snapshots and independently held route/phase/first terminals match. Exact fixture-only runner verifies filename/bytes and strict TS5.9.3, then 2 native languages ×2 engines ×7 admitted =28 native executions per contract invocation (public terminal/observable provider cells, not private phase); one valid controlled abrupt. Three denials independently fail each of 3 source intakes (9 entry-point checks), no artifact, native or portable execution; no decoder-denial or production claim for these three. Twenty actual-envelope corruptions plus 11 pure projection forgeries. All local evidence and non-authorizing. No runtime change.

### Program corpus terminal; optional-property exact held originals
- Program corpus prepared scoped 20s full **1242/1243** across 463 files, sole known mock provenance failure. No Test262 corpus, broad rerun or external endpoint.
- Exact independent optional-property/nullish hold `0f73f21c562829096141e45dbf0ba8a47362112e` in `optional-property-held.eDdpY6`. Named barrel with true strict TS5.9.3, erased JS and YAML; two lawful originals `(n===0?null:record)?.v??0` for null-base (known n0) and actual own numeric0 (n1). Both return/observe0; held causal distinction validates null produces private undefined without Get and takes fallback, actual own ordinal1 Get produces numeric zero and skips fallback; no Record escape or writes. `structural-esm-linked-optional-property-oracle.test.mjs` Node and Bun **2/2** each with pinned `HELD_TSC`, native only original lawful cohorts; wrong dormant key TS2339, no native execution. Three phase tamper controls and equal-output whole-lane swap. Actual source/decoder/runtime not yet pinned. No runtime or authority change in hold.

### Linked optional property exact audit and next confined optional-call assessment
- Exact P `f7e03f681c6ef910f0961fde4f4c1f963c83e2e8` / RPC `60945042daac8e5ffb99bb7f33b1ddc50289008c`, independent archive `optional-property-audit.O3S63r`; fixtures and both oracle files exact vs `0f73f21c`. Archive cwd `rpc/experiments/durable-follow-up`; `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML and `HELD_TSC`. Node and Bun **10/10 each** scoped exact four files: `structural-esm-linked-optional-property.test.mjs structural-esm-linked-optional-property-oracle.test.mjs structural-optional-call.test.mjs structural-esm-linked-owned-record.test.mjs`. Prepared full streaming, no duplicate. Common `skipsClosedOptionalBase` used in lexical and linked; linked calls existing own Reference/Get only when live, primitive nullish test after the chain. No new receiver/object wire.
- Read-only next possible exact within existing provider cap: `target(v){seen=seen+1;return v;}`, choose terminal `(n===0?null:target)?.(target(0))??0`. One private unary target, inner effectful evaluation before outer invocation (no recursion; both closures resolved from one module), zero numeric same both, skipped base performs no operand/call/write; live seen2. Prepare/retain closed outer callable before operand while only consuming after inner actual. Reuse optional-base and existing scalar activation; current linked lowering excludes optional call so narrow explicit source/decoder role required, no generalized function union, optional method receiver, host, or arbitrary call. Sent v6; no fixture before exact agreement.

### Exact private optional scalar call held originals
- Independent hold `2ee74cffe4ec32e9a9d20ca779b72902c3f233ae` in `optional-scalar-call-held.XdWYdR`; exact strict TS5.9.3, erased JS and inert YAML for one bounded private unary `(n===0?null:target)?.(target(0))??0` subject. Node/Bun **2/2** each scoped `structural-esm-linked-optional-scalar-call-oracle.test.mjs` (local pinned `HELD_TSC`). Original native public scalar/trace0 both; observable named seen0 vs2 confirms skip versus inner/outer effects, private activation/outer retained target custody only independent phase until actual pin. Wrong dormant inner argument TS2345, no native execution. Equal-output swap plus four phase forgeries, no host/method/union/runtime edits.
- Prior optional-property prepared full log still streaming at hold; no duplicate broader run.

### Exact linked optional scalar call and independent shared optional boundary
- Prepared linked optional-property full **1247/1248** across 465 files, sole unchanged mocked provenance failure.
- P `5063f4b45886b4c6e0a435137fbcfb03ec079b80` / RPC `50c19faf8cf0fdc796f08789da2e8aed72864c30`, independent archive `optional-scalar-call-audit.icIaTg`. All held originals and both oracle files byte-match `2ee74cff`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned YAML and `HELD_TSC`. Node and Bun **10/10 each** on `structural-esm-linked-optional-scalar-call.test.mjs structural-esm-linked-optional-scalar-call-oracle.test.mjs structural-optional-call.test.mjs structural-esm-linked-optional-property.test.mjs`. Prepared actual broad still streaming, not duplicated. Actual null-base skip vs live captured target before argument and two ordered fresh private activations, no native wrong source.
- Independent common optional phase `d1923c195d6fd7d03aaa6b325ab92ea7c93227b0` in `optional-common-held.RHPRfn`, `checkOptionalEpisode` and `optionalBoundaryProjection`, 14 exact held lanes (2 static) plus 10 forgers, pure Node/Bun 2/2 each. Retains legacy optional-base vs optional-callee vs grouped suffix, abrupt key before Reference, acquired physical Receiver, linked scalar/property separation and primitive fallback after branch. No claim that same terminal attests same phase, and no runtime authority.
- Recommended later bounded cross-family composition: carry retained optional scalar target and one effectful argument through existing typed/erased try/finally Completion. Null skip still runs cleanup, early argument throw prevents outer call, cleanup may override with same payload but different origin. Current linked optional terminal is top-level only; inspect exact source/decoder worktables and don't widen arbitrary call/union or assume composition. No fixture/runtime edits in independent audit.

### Optional scalar call terminal and preliminary expression worktable hold
- Exact optional scalar call prepared scoped full **1252/1253** across 467 files; sole unchanged authored-mock provenance failure (no real corpus). No duplicate broad.
- Pure independent preliminary scalar ordinal/path model `0ff6bdc5cf44889738b8d157ac35309f507fe845` in `expression-worktable-held.71ravc`, `structural-scalar-worktable-held.test.mjs` Node/Bun 2/2. Eight fixed inputs across numbers, reads, nested ordered adds, own Get, equal-valued wrong physical origin/alias, and abrupt left cutoff; seven tamper witnesses. Read-only exact analysis: legacy addition rejects unsafe integer with its own error, linked also returns RangeError above 9999. Preserve each adapter’s validation and Completion (and existing read/TDZ/own Get role evidence) while sharing ordered evaluation spine only. Pure model introduces no public trace, actual admission or runtime claim, no new optional/finally fixture.

### Optional bridge terminal; authored scalar premises and next composition
- Optional common exact RPC `214b789c` / unchanged P `5063f4b4`, prepared scope footer **1254/1255** across 468 files, sole unchanged authored-mock provenance failure. No new broad/corpus.
- Independent scalar held input API exact `358712396267051da4da7cfc630d1beae2ce96b6` in `expression-worktable-held.71ravc`, pure 3/3 Node/Bun; exports fresh `heldScalarWorktableInput(id)` and ids without expected output/trace, enabling direct adapter comparison separate from exact actual predecessor runs. Original order/owner/budget/TDZ expectations unchanged.
- Read-only actual AST: closed optional property and scalar call currently normalized only at terminal return, not nested operand. Proposed next bounded expression `((n===0?null:record)?.v??0)+rival.v` across two confined records, record v0 and rival v4. Nullish suppression applies only to first operand’s Reference; existing additive spine always reads rival, same scalar4 with exact differing phase. This is nesting two existing semantic roles, not a new arithmetic operator; feasible source/decoder guard and actual worktable role still must be agreed. No fixtures/runtime edits, no implied generalized optional chain/coercion.

### Actual bounded scalar worktable migration audit
- Exact P `b4319ffdcc7971f486a27e6011124727e430b2cb` / RPC `9c013aa1d528ff9597eb1764a838ea4b2a9a22c9`, exact archives `scalar-worktable-audit.vthDye`. Both independent premises/checker files match `358712396267051da4da7cfc630d1beae2ce96b6`. Cwd `rpc/experiments/durable-follow-up`; `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned YAML and `HELD_TSC`. Node/Bun **25/25 each** on `structural-scalar-expression-worktable.test.mjs structural-scalar-worktable-held.test.mjs structural-property-reference.test.mjs structural-reference-descriptor.test.mjs structural-esm-linked-mixed-owned.test.mjs structural-esm-linked-owned-compound.test.mjs structural-esm-linked-optional-property.test.mjs structural-esm-linked-optional-scalar-call.test.mjs structural-optional-call.test.mjs`. Prepared scoped full pending, no duplicate.
- Actual private shared worktable against eight held premises through test adapters (not a new wire trace), separate unchanged actual lexical/linked descriptor, owner and optional artifact/neutral/socketless tests. Shape validation visits both add children; actual left abrupt must not evaluate right. Existing lexical scoped read/capture/TDZ and safe integer policy remain adapter-specific; linked >9999 numeric result portal remains distinct. No promised grammar/serialization expansion.

### Optional-owned read composed as left operand: independent original hold
- Exact peer `18e8ab51bb0bdfb728738dfb56a27edf6385dbd5` in `optional-property-add-held.lQ7oV2`. Strict TS5.9.3, erased JS and inert YAML; named-link original with existing own Records v0 and v4. For n0/n1 both native result4/observe4. Independent held phase expects optional-left absent Get only at null, actual Get on live zero, and exact right-owned rival ordinal2 Get afterward in both, never conflating the right operand with skipped left chain. Does not invent an add event. Wrong dormant field TS2339 never native. Scoped `structural-esm-linked-optional-property-add-oracle.test.mjs` with pinned `HELD_TSC`: Node/Bun **2/2 each**; four phase forgeries and same-output whole-lane swap. Native scalar only, actual byte transport/runtime evidence still pending.
- Actual scalar expression worktable prepared scoped broad still streaming at hold; no duplicate or repo-root execution.

### Optional-own additive child exact audit; read-only scalar local assessment
- Actual scalar expression worktable prepared full **1260/1261** across 470 files, sole historical authored-mock provenance failure. No corpus.
- P `703aa50f81cdf7bb9771a01cc85b617e00fbfebf` / RPC `042cf8999cde0e40b432ad15f2f0fd837997212e`, archive `optional-property-add-audit.BlWP7Q`, source fixture dir and both oracle files byte-match `18e8ab51`. Scoped cwd `rpc/experiments/durable-follow-up`; `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML and `HELD_TSC`. Node/Bun **16/16 each** on `structural-esm-linked-optional-property-add.test.mjs structural-esm-linked-optional-property-add-oracle.test.mjs structural-esm-linked-optional-property.test.mjs structural-esm-linked-optional-scalar-call.test.mjs structural-optional-call.test.mjs structural-scalar-expression-worktable.test.mjs`. Exact typed/erased/GraphDL, right always gets own rival after left optional decision, source/decoder dormant wrong field no native. Prepared broad pending, not duplicated.
- Read-only next private local proposal (sent implementer): exact third readonly `const left:number=(n===0?null:record)?.v??0;` and return `left+rival.v`. Current source cap parameter+two records+local fits four. Existing actual local runtime uses `directValue`, writes slot once only on returned value, emits `body-local`, shared ordered add reads actual slot via `body-local-read` before owned right. Source/decoder must tightly admit this one third-row shape and immediate return use, currently only optional's exact terminal placement; deny mutable declaration, self/later/unused read, no generic optional placement or new runtime scope. No authored successor pending approval.

### Optional-left terminal and exact readonly initializer hold
- Exact optional-left additive child prepared scoped full **1265/1266** across 472, sole unchanged authored-mock provenance baseline; no corpus or duplicate full.
- Independent hold `3589e508fc1f19a27c3ea1e724aa57c6e414ffbc` in `optional-property-local-held.56ZXFo`. Exact strict TS5.9.3, erased JS, inert YAML named barrel. `const left:number=(n===0?null:record)?.v??0;return left+rival.v;` after exact two owned records, no mutation. Both n0/n1 native result/trace4; private held witnesses require actual scalar bind and read once, then exact rival ordinal2 Get, irrespective of optional left branch, no fake add event. Five tamper cases and equal-output lane substitution. Wrong dormant key TS2339 and self-read TS2448/2454 (n1 so default would be skipped), static-only, never native. Scoped `structural-esm-linked-optional-property-local-oracle.test.mjs` Node/Bun **2/2** each with pinned local TS. Actual source/decoder/runtime pin pending, no runtime change in peer.

### Actual readonly optional initializer audit and exact common additive phase
- P `588dcde34029da0604756c590aad6b1387712cae` / RPC `0b9f36190873b92ea855f5ffba745c57b08f07b5`, archive `optional-property-local-audit.jPiZtA` with original source dir and both oracle files matching `3589e508`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned YAML and `HELD_TSC`. Node and Bun **21/21 each** on exact eight tests `structural-esm-linked-optional-property-local.test.mjs structural-esm-linked-optional-property-local-oracle.test.mjs structural-esm-linked-optional-property-add.test.mjs structural-esm-linked-optional-property-add-oracle.test.mjs structural-esm-linked-optional-property.test.mjs structural-esm-linked-optional-scalar-call.test.mjs structural-optional-call.test.mjs structural-scalar-expression-worktable.test.mjs`. Prepared readonly broad pending, no duplicate. Actual same-artifact typed/erased/YAML through neutral and socketless guarded adapter, one readonly initialization and actual same-frame read, original right owned rival retained. Malformed source earlier-read/dormant key never native.
- Pure independent exact common `3c80ab51dfb6abac64ae907c11481bef95820c70`, `optional-additive-common-held.k4ugrn`, `checkOptionalAdditiveEpisode({kind,lane},witness)` over unchanged additive/readonly schemas: 7 witnesses (3 static), 8 forgeries, Node/Bun 2/2 each. Requires no local rows for direct additive, exact one actual bound/read scalar slot for readonly, and the exact unskipped right operand and terminal in both; no fabricated add trace or authority.
- Next migration recommendation without new permits: one finite, versionless private placement descriptor for existing optional-own direct return, ordered add-left and readonly initializer roles, enabling exact same decoded expression/slot requirements after independent AST derivation. Preserve original source-only syntactic negatives and existing error expectations; include role crossing/nested marker/same-name different slot/cap controls, do not widen arbitrary operands or change canonical bytes.

### Readonly optional initializer terminal; next expression-use migration preconditions
- Exact readonly optional initializer scoped prepared full **1270/1271** across 474 files, sole unchanged authored-mock provenance failure. No real Test262 corpus, no duplicate full.
- Read-only predecessor inspection confirms lexical ordinary declaration evaluates expression before `env.set`, then adapter-specific JSON/scope events; lexical return packages its existing `{value}`. Linked local similarly runs `directValue` before `slots.set` and private emission; linked return packages `{kind:'return',value}`. Common expression-use sequencing should defer install/return finish until successful evaluation, keep at-most-once and preserve true thrown completion identity and actual readonly slot/owner. Do not impose a new numeric guard on legacy declarations handling JSON or lexical Optional paths, widen any source permit, or publish authority. Awaiting implementer exact test adapter schema.

### Actual common expression-use migration audit and independent finite premises
- Optional additive common prior full prepared **1272/1273** across 475; sole unchanged authored-mock provenance. No duplicate broad/corpus.
- Exact expression-use P `9ba5c8ee496c39b1c4cd7a16612eba63aeb05f2b` / RPC `a0083c464fc6b104d9564cbcf5f759e5fb93be12`, independent archive `expression-use-audit.1imvF6`; scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, local pinned YAML/TS. Node/Bun **14/14** each on `structural-expression-use-worktable.test.mjs structural-esm-linked-optional-property-local.test.mjs structural-esm-linked-optional-property-add.test.mjs structural-reference-descriptor.test.mjs structural-scalar-expression-worktable.test.mjs`. Actual local/return migration over existing role shapes and portable overflow; prepared broad streaming, not duplicated.
- Independent finite peer `a328b82bdd42790c5a6a9574cc1a027f77c84804` at `expression-use-held.YcTEaP`, scoped `structural-expression-use-held.test.mjs` Node/Bun **2/2**. Sixteen authored test-adapter premises with separate fresh input and expected events/results, eight forgeries. Initializer vs return, dialect shape, mutable/readonly, validation order/preflight/classify/accept failure, lexical nonnumeric role, and runtime exact adapter Completion/hard error identity with no suffix install. Controlled test adapter only, not production source eligibility or traces. Further existing source region held pending exact grammar; no runtime edits.

### Expression-use migration terminal and exact saved-vs-current region hold
- Exact expression-use prepared scoped full **1273/1274** across 476 files, sole historical authored-mock provenance failure. No corpus or duplicate broad.
- Independent actual-already-admitted-source peer `5d1d4de944fa71a5b70db70556ebe00a1db814f5` in `protected-expression-held.T0d1X8`. Named linked strict TS5.9.3, plain erased JS and typed YAML; main cleanup guard n===0 versus foil n===2, both op(2). Prior captures live4 before body write live5; body reads actual prior4/n2 and creates return6, cleanup writes cleaned0→1; main preserves saved body return, foil actually re-reads defining live5 and selects cleanup return6. Same native scalar/trace6 and live5/cleaned1, distinct physical owner reads/Completion route in independent witness. Scoped `structural-esm-protected-expression-use-oracle.test.mjs` with pinned local TS, Node and Bun **2/2** each; five tamper mutations and same-output/same-state boundary swap. Native only two exact authored originals, no runtime edits or new permit.

### Actual saved/current expression-use audit and finite sequence peer
- Exact P `9ba5c8ee496c39b1c4cd7a16612eba63aeb05f2b` / RPC `cd72de1547287fba01678f4a0cef6bea408cf6a0`, independent archive `protected-expression-audit.4g1pea`. Exact held source dir + two oracle files agree with `5d1d4de9`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned YAML/TS. Node/Bun **6/6** each on `structural-esm-protected-expression-use.test.mjs structural-esm-protected-expression-use-oracle.test.mjs structural-expression-use-worktable.test.mjs`. Actual named GraphDL/typed/erased exact plan, saved/live provenance neutral/socketless. Prepared broad pending, no duplicate.
- Independent fixed finite peer `cd8d67faf4b750f2c0d62fc185812e1567383edd` in `expression-sequence-held.6pDKsL`, `heldExpressionSequenceIds/Input/heldExpressionSequence/checkHeldExpressionSequence`. 40 exact stage coordinates: 8 normal, 16 controlled abrupt cutoff, 16 static denials, seven forgers. Both dialect use tuples, earlier bound slot or distinct invalid same/higher/duplicate/unknown slot, validate full admitted sequence despite later controlled runtime abrupt, actual install stage after eval, preserve first value on second abrupt, no completion publication after error. Node/Bun **2/2** on `structural-expression-use-sequence-held.test.mjs`. Pure held model only; no arbitrary source/native, no new admission.
- Read-only next scope requirement: linked source currently insists declarations occur at depth0 and try runtime/cleanup share activation slots. One immediate readonly try-local needs explicit block-local validation and actual end-before-cleanup disposal, not relaxing depth alone. Move prior capture into first try statement under otherwise exact prior/live source; keep same value/store but ensure cleanup reads only module current cell. Guarded one-local overlay/pop on all completion edges, exact cleanup read-to-disposed name statically denied, no nested declarations/general shadowing. No fixture before exact approval.

### Exact authored try-body readonly local and scope exit hold
- Independent peer `4a9b3b9e554e960f9ff4e03bdb4d8269a9f01c20` in `protected-region-local-held.Y6i5ac`. Named strict TS5.9.3, exact erased JS and inert YAML; moves the one fresh const into first try-body row, no shadow/catch/async/aggregate. Main and foil both result/trace6 and live5/cleaned1 natively. Exact held local initialized only under protected body, read local prior4 before release, exact slot removed before pending/cleanup; lexical scope deletion cannot revert defining module writes, and numeric Completion survives. Cleanup reads current live only in foil. Cleanup reading disposed local TS2304, never executed natively. Six phase forgeries and whole-lane same-output substitution. Scoped `structural-esm-protected-region-local-oracle.test.mjs` Node/Bun **2/2** each. Actual portable/runtime phase pending.
- Prior protected saved/current prepared broad still streaming at authoring, no duplicate full.

### Finite expression-use migration audit and exact next lexical shadow assessment
- Prior actual saved/current fixture scoped prepared full **1280/1281** across 479. Exact finite sequence RPC `294a4a149b867ee531594375d183fb3c8b7d4c8b` / unchanged P `9ba5c8ee496c39b1c4cd7a16612eba63aeb05f2b` prepared full **1283/1284** across 481. Both sole unchanged mock provenance; no duplicate or corpus.
- Independent archive `expression-sequence-audit.wCXzKF`, both finite held files cmp `cd8d67fa`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned YAML and TS. Node/Bun **7/7 each** on `structural-expression-use-sequence.test.mjs structural-expression-use-sequence-held.test.mjs structural-expression-use-worktable.test.mjs structural-esm-protected-expression-use.test.mjs`. Actual private shared use-table controlled adapter 40-case bridge, not a guest grammar/compliance claim; preserve old actual protected execution separate.
- Read-only next genuine integration after pending region lease: shallow lexical shadow only, with one outer readonly and one immediate try same source spelling but distinct canonical binding IDs. Use existing fresh lease for inner physical slot, never overwrite outer by source name; body reads inner, cleanup reads restored same-name outer. Inner self read in initializer must be statically denied, cannot fall through to outer. Example outer prior=live(4), inner prior=live+1(5), write live5; both body prior5+n2 and conditional cleanup outer prior4+3 yield7, store remains live5/cleaned1. Current lease forbids reused Map slot, so requires scoped source/decoder name resolution and distinct identities; no generic capture, escapes, async, catch or shared slot overwrite. No fixture before confirmed.

### Exact same-name protected shadow peer and region-local full
- Prior protected region-local exact P `2dd49e41` / RPC `00042859` prepared scoped full **1290/1291** across 483 files, sole unchanged authored-mock provenance failure; no duplicate or corpus.
- Exact independent same-name shadow peer `8d24a5caf65c4a0df85ffe622cc02d4fef0fe0c5` in `protected-region-shadow-held.qbNwBA`. Named strict TS5.9.3, exact erased JS and typed YAML, outer prior4 and unique scoped inner prior5; body reads inner+n2 and releases exact inner before cleanup; cleanup foil reads restored distinct outer prior4+3. Both native7/live5/cleaned1, selected completion differs. Independent held labels `prior:outer`/`prior:inner` identify physical roles without dictating raw reserved slot spelling. Static initializer same-name TDZ control TS2448/2454 never executed. Scoped `structural-esm-protected-region-shadow-oracle.test.mjs` Node/Bun **2/2** each; six phase forgeries and whole-lane equal terminal/store swap. Actual compiler/decoder/runtime pin pending. No shadow/closure/host generality or runtime edits in hold.

### Exact single scoped shadow audit and common before/after lease evidence
- P `b2f4a621dfd41f5e6365b4d84d960fc12b15c47e` / RPC `dbb3d0310e1e1c8b34e6aea447b3f25d1b4be709`; archive `protected-region-shadow-audit.2UTGd3`, exact fixture/oracles match `8d24a5ca`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML/TS. Node/Bun **20/20 each** on `structural-esm-protected-region-shadow.test.mjs structural-esm-protected-region-shadow-oracle.test.mjs structural-esm-protected-region-local.test.mjs structural-esm-protected-region-local-oracle.test.mjs structural-esm-protected-expression-use.test.mjs structural-esm-protected-expression-use-oracle.test.mjs structural-expression-use-sequence.test.mjs structural-esm-typed-finally.test.mjs`. Actual $regionPrior lease distinct from prior, no source self-read execution, exact inherited bytes unchanged. Portable-only failed inner initializer releases absent inner before cleanup, keeps outer4 and allows cleanup Return7 overriding pending RangeError; did not compare as JS numeric behavior. Prepared broad pending no duplicate.
- Independent exact common hold `1d74b28f0bead612f641a9481bcb0deca28c76f5` in `protected-lease-common-held.vaSsH9`, `heldProtectedLeaseEpisode/checkProtectedLeaseEpisode` across 8 (2 static, 2 portable-only abrupt) and 10 forgeries on Node/Bun **2/2** each. Unchanged native held shapes; portable fresh overflow retains pending RangeError and no publication while cleanup persists; shadow overflow cleanup may recover via true outer slot without installing inner. One exact release, owned caller-state persistence and static name-mask/visibility separate from runtime. No new permits.

### Read-only nonescaping linked closure feasibility
- Existing standalone lexical closure reader validates owner and arity, and execution snapshots the mapping to existing lexical binding cells via `new Map(c.env)` (not copied scalar values); the general local-function lane is exact closed declarations, while arrow capture is presently scoped to counted iteration. Existing linked scalar `prepareScalarCall` resolves graph/module callable roles, not activation-local closure; linked AST has no general nested function/arrow admission. Do not use the module registry as closure owner or embed/re-run an entire lexical program.
- Narrow actual next possibility: `choose(n){const prior=n;const rival=n;const read=(delta)=>prior+delta;return read(2);}` with true typed/erased/YAML, foil captures rival; op4 yields6 either way. The four physical lexical slots fit the existing source bound; arrow avoids statement-hoisting authority. Factor a shared typed/private capture descriptor and actual already-initialized readonly cell reference (same enclosing activation), one owned synchronous unary activation, existing numeric expression worktable. No whole linked environment capture/copied value masquerading as capture; no later/self/uninitialized, escape, mutation, recursion, async, arbitrary callable wire or host. Need actual source/decoder private local callable/capture shape, while retaining exact old adapter behavior and artifact. No new fixture or runtime edits pending agreement.
- Exact shadow prepared scoped broad still streaming at assessment; no duplicate or caller-root suite.

### Shadow terminal and exact bounded lease proof input corpus
- Exact single protected shadow scoped prepared full **1296/1297** across 485 files, sole unchanged authored-mock provenance; no true corpus or duplicate full.
- Exact independent symbolic lease proof peer `773b43e3bbf2f9ff6e606c0af85e36cbb251231a` in `fresh-lease-proof-held.LmI2fw` (`structural-fresh-lease-proof-held{,.test}.mjs`). Version `private-fresh-lease-proof/1`; two static name-visibility histories (8 rows) separate from six physical runtime histories (32 rows), with normal/initializer-abrupt/body-abrupt across fresh and shadow. Open absent, at most one install, release actual inner only, preserve outer write through cleanup even on body abrupt, explicitly retain abrupt/normal terminal. 21 distinct forged mask/identity/ownership/step/state/authority objects. Scoped pure Node and Bun **2/2** on held data shape, not an actual checker run, artifact, execution or authorization. Actual checker and consolidated concrete source/transport evidence handled separately. Linked closure remains read-only.

### Narrow linked nonescaping readonly closure: independent exact authored peer
- Exact hold `0b609521e1347a6cbba55a010481653d5da6a566` in `linked-readonly-closure-held.xVY1YU`. Named linked original strict TS5.9.3, truly erased JS and typed inert YAML. Two already initialized readonly cells prior and rival equal4; exact private arrow takes one numeric delta from fresh invocation frame, higher role is selected enclosing activation/cell, no escape, returning scalar6 for either capture lane. Exact phase models defining frame1, closure ordinal1, call frame2 independently, install before capture, no whole environment or transmitted function. Native scalar-only agreement Node/Bun **2/2** scoped `structural-esm-linked-readonly-closure-oracle.test.mjs` with pinned `HELD_TSC`; five tamper witnesses plus same-public whole-lane swap.
- Early and self capture/call controls are strict TS-valid but unadmitted, never native; escaping callable TS2322, static only. Candidate actual legacy helper migration can proceed independently; this peer makes no portable/runtime verification or authorization claim. No candidate edits.

### Exact pure lease checker and concrete common audit
- Prior actual common prepared scoped full **1298/1299** across 486 files, sole unchanged authored-mock provenance failure. No corpus, no duplicate.
- Exact RPC `7ceb48cda6c2eb41de2f80d10d682bf621bddbbd` / unchanged P `b2f4a621dfd41f5e6365b4d84d960fc12b15c47e`, archive `fresh-lease-proof-audit.zqcH8A`. Both symbolic and both common concrete independent oracle files byte-match `773b43e3` and `1d74b28f`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned YAML/TS. Node/Bun **15/15 each** on `structural-fresh-lease-proof.test.mjs structural-fresh-lease-proof-held.test.mjs structural-esm-protected-lease-common-oracle.test.mjs structural-esm-protected-region-local.test.mjs structural-esm-protected-region-shadow.test.mjs`. The actual finite checker accepts 2 static cases / 8 rows and 6 physical histories / 32 rows, any ordering, and rejects all 21 malformed objects without mutation. Separately actual protected fresh/shadow portable and held native comparisons give concrete phase evidence; they are not derived from symbolic checker correctness and the proof is not a general kernel result, authority or runtime enablement.
- Prepared proof full still streaming at exact archive check. Legacy capture helper not pinned at this audit; no runtime or successor source work.

### Exact legacy branded lexical cell migration audit
- Lease-proof prepared scoped full **1302/1303** across 488 files, sole unchanged authored-mock provenance failure; no true corpus or duplicate.
- Exact P `80c7b4c415f25220a0ee589b0b43b1f43b9a139a` / RPC `1ec9750ecbbc23cd4b391693625cb5d73d4a88c4`, archive `lexical-binding-cell-audit.Qj8Ffu`. Scoped cwd `rpc/experiments/durable-follow-up`; `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned YAML and TS. Node/Bun **20/20 each** on `structural-lexical-binding-cell.test.mjs structural-local-closure.test.mjs structural-iteration-closure.test.mjs structural-activation.test.mjs structural-optional-call.test.mjs structural-reference-descriptor.test.mjs structural-lexical-json-parse.test.mjs`. Existing exact 9 old lexical canonical artifact checks (local/shared/distinct/renamed, loop let/var/equal, factory fresh/renamed/swapped). Legacy runtime refactor only; prepared broad still streaming, no duplicate. Linked source untouched.
- Actual helper copies environment mapping, not physical cells or scalar values: full and projected captured left strictly same minted object; equal rival distinct. Rebinding original environment name to a new equal cell does not redirect prior capture; writing old captured cell changes both captures (6) but not rival/current original binding (4). Malformed/plain lookalike not branded, missing/duplicate capture rejected. Var loop still uses actual shared cell and let fresh per iteration; JSON/method/optional and descriptor predecessor tests remain distinct. Brand is identity, not permission/lifetime/host/callable wire. No candidate edits.

### Actual readonly linked capture and read-only mutable owner-write seam
- Legacy branded cell prepared scoped full **1304/1305** across 489 files, sole historical authored-mock provenance failure, no real corpus or duplicate broad.
- Exact P `6f041ee6d5c90425784918638f39dfb2c685be40` / RPC `b4b904409378a79ce633b75cb78a3bc53515859e`, archive `linked-readonly-closure-audit.k5PG8Y`; all fixtures and two oracle files same bytes as `0b609521`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML/TS. Node/Bun **11/11 each** on `structural-esm-linked-readonly-closure.test.mjs structural-esm-linked-readonly-closure-oracle.test.mjs structural-lexical-binding-cell.test.mjs structural-local-closure.test.mjs structural-iteration-closure.test.mjs`. Prepared broader suite in flight. Actual original TS/erased/YAML bytes per lane, neutral/socketless capture still-owned branded exact cell, fresh call frame, no registry/host/wire handle; no unsupported originals run natively.
- Read-only next proposal sent: statically exact one mutable selected local + one readonly rival, same owned arrow, then one owner-local +1 write after capture and before terminal invocation. Main writes/captures prior; foil swaps let/const and writes/captures rival, op4 returns7 in both, a value snapshot wrongly gives6. Current linked captured cells held in readonlyCells and ordinary mutable write uses slots; simply lifting the readonly flag would fork physical identity. One owner-checked update of captured branded cell's value, no remint or stale ordinary-slot copy; enforce exact mutable/capture/write target and unchanged old bytes, deny readonly/uncaptured/foreign/closure writes and escaping/callable wire/region/async. No fixture before exact approval.

### Readonly closure terminal and exact mutable capture peer
- Prior readonly linked closure prepared scoped full **1308/1309** across 491 files, sole unchanged authored-mock provenance. No duplicate broad or actual corpus.
- Exact independent mutable capture hold `bdbe6baae1f194bc229e905b043f91af907764ae` in `linked-mutable-closure-held.IIOe3b`. Strict TS5.9.3, truly erased JS and inert YAML. Prior mutable4 and rival readonly4 both initialized; arrow created before exactly one same-owner write prior4→5; main capture prior reads5 afterward and uses delta2, foil capture rival stays4 and uses delta3. Native originals both result/trace7; held only tracks private state prior5/rival4, physical capture/current read and owner identity (not inferable from native). Scoped `structural-esm-linked-mutable-closure-oracle.test.mjs` Node/Bun **2/2** each; six phase forgeries and same-result/state whole-lane swap. Static readonly write TS2588, escaped callable TS2322 and cross-cell RHS strict-TS-valid but unadmitted, none native. Actual source/runtime pin pending; historical readonly source untouched and no runtime edits in peer.

### Actual mutable capture audit and common legacy/linked custody
- Exact P `b290d49b1fa4e2e4c329f75ed19932e2355cd123` / RPC `65252ce1f9541c98a9e995f2639b4581c98d2639`, archive `linked-mutable-closure-audit.kYnnAB`, exact fixture directory and both peer files cmp `bdbe6baa`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive `ORDINARY_PROGRAM_CUT_ROOT`, local pinned YAML/TS. Exact targeted command requested `structural-esm-linked-mutable-closure.test.mjs structural-esm-linked-mutable-closure-oracle.test.mjs structural-esm-linked-readonly-closure.test.mjs structural-esm-linked-readonly-closure-oracle.test.mjs structural-lexical-binding-cell.test.mjs structural-local-closure.test.mjs structural-iteration-closure.test.mjs structural-esm-live-call.test.mjs` in Node/Bun: **16/16 each**, tool footer reports seven test-bearing files despite eight names specified. Prepared broad streaming, no duplicate. Actual current branded cell update in place after private arrow capture, then actual child capture reads mutated 5 vs foil untouched rival4/delta3; both7 with same final cells. Historical readonly bytes exact, no arbitrary callee/host/escape.
- Independent common peer `3f53792b17df588ac710bf8d6e7a7bb9697e06dc` in `capture-common-held.d0ZOMa`, `checkCaptureEpisode` across legacy local shared/distinct/renamed × normal/abrupt and frozen linked readonly/mutable (16 cases, 6 static). Pure Node/Bun **2/2** each; 8 forged copied/stale capture, wrong owner, closure/frame, and equal-public lane swaps. Legacy replay maps writes to exact cell identity and linked keeps child/defining frame separate; implementation joins unchanged exact raw adapters later, not a fabricated raw trace or authority.
- Read-only next child-scoped write: current owner-local gate only updates when parent arrow not invoked; a child has a capture map and cannot reuse that logic as generic local mutation. Exact one captured mutable same slot, synchronous arrow body `{prior=prior+delta;return prior;}` and outer immediate terminal local invocation, no parent write in this variant. Must check actual current branded cell equality with defining owner, closure/callee frame, exact selected writable capture and one-write lease, preserve owner state without remint, allow no closure escaped or arbitrary side effect. If additional parent public read desired that is separate composition; no new fixture on this assessment.

### Exact independent scoped child write from private linked closure
- Peer `87d7d5f9b92148f3a21e3158b42247a8b3cc2d51`, `linked-child-write-closure-held.XT33i4`. Named linked strict TS5.9.3 originals, exact erased JS and typed YAML. One mutable owner-local selected cell, one readonly neighbor; foil switches selected declaration/capture/write role from prior to rival. Arrow contains only selected=selected+delta and return selected, one terminal call(2) in choose(4). Both native6 with distinctly modeled changed cell; private proof phase separately requires actual child frame2, defining owner1, closure instance1 and one physical capture write4→6, re-read6, then scalar return. No wire callable, generic mutation or escape.
- Scoped `structural-esm-linked-child-write-closure-oracle.test.mjs` Node/Bun **2/2** each with pinned TS. Wrong target TS2588; cross-cell source strict TS-valid but unsupported; callable escape TS2322. None of the malformed/unadmitted native inputs executed. Six individual phase forgers plus whole-lane same-result swap. Existing mutable capture prepared broad still streaming as of authoring, no duplicate. Actual portable result not claimed before pin, no runtime edits.

### Actual capture common evidence audit
- Prior mutable linked capture prepared scoped full **1313/1314** across 493 files, sole unchanged authored-mock provenance failure; no duplicate or real corpus.
- Exact RPC `39369db1f43d04294f201f009bad2b6d32e25204` / unchanged P `b290d49b1fa4e2e4c329f75ed19932e2355cd123`, archive `common-capture-audit.8p4sMM`. Independent two oracle files byte-exact `3f53792b`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML/TS. Node/Bun **10/10 each** on `structural-esm-capture-common-oracle.test.mjs structural-esm-linked-mutable-closure.test.mjs structural-esm-linked-readonly-closure.test.mjs structural-local-closure.test.mjs`. Prepared common full in progress, no duplicate.
- Test-only join now returns **full raw** from actual socketless legacy run (not old projected public result), compares complete raw wire vs neutral first, then independently maps both actual raws to exact legacy capture/owner/shared-cell model over six lanes. Linked readonly/mutable preserve their own raw->held witness representation with brand/current cell/activation evidence, without assuming legacy event names or conflating public terminal. Separate static inputs not run natively; stale/copied physical cell rejects. No runtime or authority changes. Next child write awaits common footer.

### Exact child capture write audit
- Prior common legacy/linked captures prepared scoped full **1315/1316** across 494 files, sole unchanged authored-mock provenance failure. No duplicate broad or actual Test262 corpus.
- Exact P `7ad75c5bbfb2d0ad70b55e739bbae4c8cfd0ff1a` / RPC `87a6616a54a8b95facef747d84f350cb2db5548a`, archive `linked-child-write-audit.sGVbAK`; fixture tree and both oracle files byte-match peer `87d7d5f9b92148f3a21e3158b42247a8b3cc2d51`. Scoped cwd `rpc/experiments/durable-follow-up`; `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, local pinned YAML/TS. Node/Bun **21/21 each** on `structural-esm-linked-child-write-closure.test.mjs structural-esm-linked-child-write-closure-oracle.test.mjs structural-esm-linked-readonly-closure.test.mjs structural-esm-linked-mutable-closure.test.mjs structural-esm-capture-common-oracle.test.mjs structural-local-closure.test.mjs structural-iteration-closure.test.mjs structural-lexical-binding-cell.test.mjs`.
- Actual child-write record opens only for exact validated linked arrow, next child frame + owner + closure ordinal + same selected branded cell in capture and physical owner maps. Rechecks both maps, coordinates and open state before evaluating RHS and again at commit; one in-place commit, close in finally, duplicate/expired/misbound rejected. Actual lawful run closes true; portable-only 9999+2 overflow closes false, no write, return or entry publish, rejects RangeError (not claimed native JS behavior). Exact source maps, original AST lineage, neutral and actual socketless normalized full raw comparison and separate held phase projection verified. Raw write/close events checked before semantic summary, native invalid controls never run. No new external permission, Sibling's prepared broad session35137 log still streaming; no duplicate.

### Child-write prepared terminal and independent ordered sibling peer
- Actual child write P `7ad75c5b` / RPC `87a6616a` prepared scoped full **1322/1323** across 496 files, sole unchanged authored-mock provenance failure. No duplicate or real Test262 corpus.
- Exact independent sibling closure peer `70c60ab2d759a5fb262de08729fb1cc175182937` in `linked-sibling-closure-held.c09Wzz`. Named strict TS5.9.3 original, exact erased JS and typed inert YAML. Both closures capture already-initialized outer cells; writer first child2/closure1 updates prior4→6 once, releases before reader child3/closure2. Main reader captures same physical prior now6 plus0; foil reader captures untouched rival4 plus2. Both exact original native result/trace12 (private state prior6/rival4 is held, not native observation). Quasi-equivalent unsupported reader-mutates foil is strict TS-valid but static-only, no native. Portable-only modeled op9999 first child fails RangeError and closes false without any write, reader preparation or published result; no native equivalence claim or unsafe-input actual run. 8 tamper cases and equal-state/public whole-lane swap. Pure/native peer scoped `structural-esm-linked-sibling-closure-oracle.test.mjs` Node/Bun **2/2** with pinned TS. No runtime edits; exact bridge pending.

### Exact sibling writer/reader closure audit and next retained lexical lifetime
- Exact P `1527c4977d36ab7a1311357d93001edd993662dd` / RPC `2b575423c44f3b3a3e624be24d1bacda23218094`, independent archive `linked-sibling-closure-audit.hrTcN9`, fixture tree and both oracle files match peer `70c60ab2d759a5fb262de08729fb1cc175182937` byte-for-byte. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned local YAML/TS. Node/Bun **22/22 each** exact `structural-esm-linked-sibling-closure.test.mjs structural-esm-linked-sibling-closure-oracle.test.mjs structural-esm-linked-child-write-closure.test.mjs structural-esm-linked-readonly-closure.test.mjs structural-esm-linked-mutable-closure.test.mjs structural-scalar-expression-worktable.test.mjs structural-local-closure.test.mjs`.
- Actual two native original source cohorts and exact TS/erased/GraphDL paths; canonical source/artifact lineage and evaluation both compared. Normalized full neutral vs actual socketless raw, then semantic held on each separately. First writer is child2/ordinal1, lease closes true before reader child3/ordinal2; same-parent physical selected current 6 vs untouched rival4 plus delta2, equal result12 and held store. Portable-only first overflow actual closes false before any sibling prepare/publication; raw event provenance independently checked, no native numeric equivalence. Invalid source/decoder shapes never native. Prepared broad session36359 still streaming; no duplicate/root, no runtime edits.
- Read-only proposed next materially different lifetime: one private same-module factory returning a readonly closure to its designated caller activation, terminal scalar call only. Legacy factories cover retained owned method environments; linked sibling currently invokes from defining current active owner, so new exact private (non-wire/non-exportable) lifetime handoff and owner check needed. Two factory activations with equal cells and chosen first/second handle as same-output foil if feasible; no general callable escape, async or mutable closure initially. No successor fixture pending approved scope.

### Sibling full and independent active-owner capture role identity peer
- Exact sibling prepared scoped **1328/1329** across 498 files; sole unchanged authored-mock provenance failure. Exact audited source bytes and raw/terminal contract remain unchanged. No duplicate broad or real Test262 corpus.
- Independent role/source/artifact pin peer `9d4ac886dede6a2acad61143444ff89a8de064a6` in `capture-lifetime-held.PwPIaX`; three `structural-esm-capture-lifetime` held files including its test, pure scoped Node/Bun **2/2** each. Eight frozen read/mutable/child/sibling originals, ten categorical active-owner unary once roles, with exact originating capture and independently separate selected mutation write slot; sibling reader can share selected cell with writer but has no write lease. Fixed original typed/erased ordered module hashes, raw YAML, canonical artifact hash from audited predecessor (not independently emitted by held pure test). Eleven malformed static roles plus three substitute/equivalent-lane artifact/role checks. Candidate actual static role extraction and byte-emission replay not claimed before pin. Not a lifetime proof for returned handles, factory or authority. No runtime/new source edits.

### Exact active-capture lifetime extraction audit
- P `b545cff43a811c98775967864e4d91cb1fd7efd2` / RPC `24fc0258fec27dc2f37dbe582d99552c68e14504`, isolated archive `active-capture-lifetime-audit.Id1mGL`, all three frozen paired role/source-pin files byte-match `9d4ac886dede6a2acad61143444ff89a8de064a6`. Cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, local pinned YAML/TS. Node/Bun **26/26 each** on `structural-esm-active-capture-lifetime.test.mjs structural-esm-capture-lifetime-held.test.mjs structural-esm-linked-sibling-closure.test.mjs structural-esm-linked-child-write-closure.test.mjs structural-esm-linked-mutable-closure.test.mjs structural-esm-linked-readonly-closure.test.mjs structural-esm-capture-common-oracle.test.mjs structural-lexical-binding-cell.test.mjs structural-local-closure.test.mjs`. Prepared broad92072 still streaming, no duplicate.
- Independent original TS and erased AST derivation, exact YAML normalized source, all eight old artifact digests unchanged, ten exact private decoder-derived role rows. Static roles distinguish selected capture from parent-only/from-child mutation and immutable sibling with same selected pointer. Direct runtime records separately validate branded descriptor and exact active owner/child/arity, duplicate or expired call, replaced equal cell, actual pre-call write present/throw-no-commit, one child lease close, no sibling grant. Actual socketless vs neutral full normalized raws in unchanged prior suites and held phase mapping remain separate from static report; no new source admission, authority, format or factory.
- Suggested retained factory evidence separately: frozen active role checks do not relax; new narrowly scoped private result/offer addressed to one active caller. Two completed defining activations return equal scalar-capturing offers; evidence observes creation, factory return, caller adoption, one selected invocation with exact retained binding from finished owner, unused release at caller exit and wrong/duplicate/no-owner denials. No generic callable transmission/export, mutation, Async/host or cohort execution until approved and real source/decoder path pinned.

### Independent retained readonly factory originals and two completed defining owners
- Exact approved hold `018c6fefb4d34f201ee0a27a1d135361cffac2f8` in `linked-retained-factory-held.jPwK56`; strict TS5.9.3 typed originals, exact independently erased JS and inert YAML. Private factory returns one readonly scalar-capturing arrow to its own active caller; two factory activations completed before caller selects first or second. Both original native result/trace6. Held private lifecycle keeps physical defining frame2 vs3, offer ordinals1/2 addressed caller1, exact adoption after factory exit, selected child4 read from retained original binding, one-use close and untouched expiration before public scalar publication. No callable, offer, or authority represented on the wire; private rows are expected semantic evidence only, not current raw runtime proof.
- Scoped `structural-esm-linked-retained-factory-oracle.test.mjs` Node/Bun **2/2** each with pinned local TS. Escape TS2322, callable alias/repeat strict TS-valid but outside intended closed shape; compile-only, never native. Eight individual altered offer address/slot/frame/exit/expiry/reuse/publication forgeries and whole-lane same-result swap; no candidate code or unsupported native execution. Active-owner extraction prepared scoped broad still streaming, no duplicate.

### Active capture terminal and proposed coarser portable obligation pilot
- Exact active capture extraction P `b545cff43a811c98775967864e4d91cb1fd7efd2` / RPC `24fc0258fec27dc2f37dbe582d99552c68e14504` prepared scoped full **1333/1334** across 500 files, sole unchanged authored-mock provenance failure. No corpus or duplicate.
- Read-only next highest-leverage milestone proposed: one non-authorizing *binding and completion obligation graph* for the existing bounded compiler/decoder core, rather than another expression/closure permit. Current AST lowering and portable decoding separately grow positional function signatures for lexical placement, finally context, counted control and local/optional placement; exact active capture worktable proves one smaller extraction, not whole-body equivalence. Select existing original specimens covering (1) fresh initializer/return and abrupt install cutoff, (2) same-name protected shadow with teardown before finally and equal scalar different completion origin, (3) existing sibling capture/write release and rejected right operand after left abrupt. Independently derive normalized obligations from original AST and from exact decoded bytes: stable statement/expression paths, resolved defining slot+scope, init/read/write use role, gives-before-use and release condition, pending/selected return/throw and no-publication-on-abrupt, no unknown/source/host guarantees. Preserve original source and canonical byte pins for pinned strict TS5.9.3, erased JS and typed GraphDL where admitted, separate normalized paired raw/native evidence. Report explicit not-covered scopes, no runtime permission from the graph. Reject same-outcome valid other-origin certificate, earlier read, moved completion/lease, missing dormant obligation, source/byte digest substitution. If parity is proven across this finite cohort, shrink duplicate positional checks behind one private typed descriptor/worktable as a separate byte-stable refactor; do not share recognizer initially in a way that makes independent correspondence self-referential. No new fixture, test execution or production edits in the proposal.

### Independent source/decoded lexical binding and Completion obligation pilot
- Exact test-only peer `d91108e2bdce97bcfad942718e21799209052a93` in `portable-obligation-held.oRHKKR`; four files: `structural-portable-obligation-from-source.mjs`, `structural-portable-obligation-from-decoded.mjs`, `structural-portable-binding-completion-obligation.test.mjs` and companion Markdown. Baseline unchanged P `b545cff43a811c98775967864e4d91cb1fd7efd2` / RPC `24fc0258fec27dc2f37dbe582d99552c68e14504` previously exact archives. No production branch/role changes.
- Four approved originals from two families: same-spelling protected readonly shadow main/foil, and ordered private sibling closure writer/reader main/foil. Independently parse each exact strict typed spelling and erased JS AST; separately derive obligations from actually decoded checked bytes. Source extractor imports TypeScript and strict assert only, independently resolves masked lexical scopes and derives arrow capture from uses; decoded extractor imports assert only, no AST/lowerer, follows checked canonical scopes and portable tuples with different logic. Agreement over stable path rows: normalized defining slot, fresh initializer, read/write role, capture/call, ordered add dependency, region release before pending Cleanup, conditional return and replacement rule. Artifact SHA-256 pins stable, exact GraphDL normalization/bytes and direct erased bytes checked independently of static projection. Physical frame times, heap, effects and runtime Completion are not simulated by either extractor.
- Pure offline exact one test file `structural-portable-binding-completion-obligation.test.mjs` Node/Bun **2/2 each**, using archive-local `ORDINARY_PROGRAM_CUT_ROOT`, pinned YAML, `DO_NOT_TRACK=1`, experiment cwd. Reject two genuine same-public lane swaps, wrong dormant cleanup inner-slot IR, static same-name self init, unadmitted mutating sibling reader, missing release / wrong selection law / wrong cleanup slot witnesses. No native code execution, portable runtime, broad, network, proof kernel, new source permit or runtime authorization. Earlier paired/native outcomes remain separately pinned references. Scope explicitly two families only, no general TS/ESM/refinement or factory evidence.

### Exact privately retained readonly factory audit and grouped-worktable handoff
- Exact P `dea1e30b67a0d21b6e92162caab6a2dcaf49e3ab` / RPC `2eebdd296507c3244e3c1a648210e41760ba1157`, independent archive `linked-retained-factory-audit.CZyUFk`, complete fixture directory and both held oracle files byte-match `018c6fefb4d34f201ee0a27a1d135361cffac2f8`. Scoped cwd `rpc/experiments/durable-follow-up`, `DO_NOT_TRACK=1`, archive-local `ORDINARY_PROGRAM_CUT_ROOT`, local pinned YAML and TS. Node/Bun **39/39 each**, exact 15 scopes from implementer prepared focus: `structural-esm-linked-retained-factory{,-oracle}.test.mjs structural-esm-linked-child-write-closure{,-oracle}.test.mjs structural-esm-capture-lifetime-held.test.mjs structural-local-closure.test.mjs structural-lexical-binding-cell.test.mjs structural-esm-capture-common-oracle.test.mjs structural-esm-linked-mutable-closure{,-oracle}.test.mjs structural-esm-linked-sibling-closure{,-oracle}.test.mjs structural-esm-linked-readonly-closure{,-oracle}.test.mjs structural-esm-active-capture-lifetime.test.mjs`. Prepared retained scoped broad still streaming, no duplicate.
- Actual immutable branded cells are installed in each fresh private factory activation, supplied unchanged to escrow at its checked origin, and read as the very retained readonly cell, not caller local/default value. Separate checks enforce defining terminal before settlement and adoption, addressed caller and alias, one selected new child after both adopted distinct physical origins, child-only read/close, caller cannot expire while child open, spent/duplicate and untouched expiry. No credential or public wire callable; only scalar6 leaves choose. Exact canonical typed/erased and inert GraphDL comparisons, full normalized actual neutral/socketless raw equality and held independent phase per run, no native execution of controls. Three source denials on each original intake, eight malformed decoded plans plus start denial before execution. Old eight active-owner artifact pins and role records tested unchanged. Scope includes branded and exact connected role checks, not claim that a brand itself is authority.
- Obligation pilot integration outline: typed/erased AST and checked IR maintain independent read/role mappers and test-only correspondence, then shared internal binding worktable can centralize existing grouped roles (local initialized/released, active owner capture, retained addressed readonly) behind explicit placement/owner/mutation permissions without modifying their grammar or canonical bytes. Pass typed AST normalized use steps + actual independently decoded fields rather than trust certificate as executable. Normalize only static lexical origin slot/path, declaring phase, use role and cleanup/lease obligation; actual runtime frame/cell pointer and settled-before-adopt remain independently observed events, no public projections substituted. Start on prior exact shadow/sibling pair, only later include separate approved retained factory shape with offer lifecycle; test identical outcomes under wrong authorization/source bytes, dormant swapped role, read-before-init, relocated scope exit/handoff, or body-vs-cleanup replacements. Separate migration commit and no new permits. No runtime edits here.

### Frozen grouping matrix before production placement refactor

- Independent peer `de4383df34574da1e04b32a81a5564f8fbd28707`: isolated prior retained RPC `2eebdd296507c3244e3c1a648210e41760ba1157`, P `dea1e30b67a0d21b6e92162caab6a2dcaf49e3ab`. In only `experiments/durable-follow-up`, `node --test structural-esm-binding-placement-matrix-held.test.mjs` and `bun test structural-esm-binding-placement-matrix-held.test.mjs`: 2/2 each; no production imports, runner, network, or new broad run.
- Frozen pre-refactor expectations: eight active originals and old artifact identities with ten static role rows; two retained addressed/departed-origin custody episodes; eleven staged exclusions (source, checked-plan, custody, separately portable cutoff), twenty forged receipts. Separate boxed authorities do not follow from equal scalar, identical displayed slot, or matching role labels. This pure held matrix is not actual candidate admission verification. Existing exact source/decoded proof-obligation pilot `d91108e2bdce97bcfad942718e21799209052a93` remains independently derived; actual neutral/socketless predecessor suites must remain separate. No production changes, new admission, or authorization.
- Prepared retained scoped broad terminal: 1338/1339 across 502 files, 260.68s, only unchanged authored-mock `test262-provenance.test.mjs` failure. No additional broad run or real Test262 execution.

### Grouped private role worktable independent narrow audit

- Exact P `bfcc358b86212828a25a76106d3275d003b1a8cc` / RPC `617599110857ec339c334d030876bdb25bba4d4c`, isolated archive `private-role-audit.peBXhw`. The four files from independent source/decoded `d91108e2` and two from independent matrix `de4383df` compare byte-for-byte. From `experiments/durable-follow-up`, `node --test` / `bun test` against the exact same 20 named test files in `private-role-bun.log`: 51/51 each, no skips. No root or duplicate broad run.
- P diff touches only exact active and retained shape helpers plus shared static worktable. Existing guards imply new checks; old active 8 GraphDL/TS/erased artifact pins and retained 2 canonical plans remain exact. Distinct child formals and distinct retired origins may share spelling without merging owner slots; the synthetic helper-only case is not a new admitted source shape. Production is not given additional wire/runtime authority by its static projection. The actual old lane suites separately compare full raw neutral/socketless snapshots modulo the existing normalization and project into independent custody holds. Negative evidence remains stage-specific: source/checked-plan and synthetic escrow denials are not native runs; portable left abrupt is not a native-equivalence claim. Matrix test directly measures active decoded roles and retained addresses; predecessor tests cover the dynamic/canonical-byte gates, not an assertion that every held row was independently rederived by the matrix join.
- Next recommended milestone: one independently checked source→decoded→observed trace correspondence with ordered site obligations across existing sibling, retained, and shadow. Require per-site consume/skip/abrupt reasons, different static origin vs runtime frame identities, zero publication after first abrupt, and proof that equal-value lane swaps cannot pass. Reuse frozen bytes and existing raw paired fixtures; scope only admitted and nonexecuted denied cases. No production permit, external corpus, or semantic expansion; only after this join consider a separate coarser binder refactor or new composed profile.
- Grouped worktable prepared broad terminal confirms **1344/1345**, 505 files, 268.94s, exact old authored-mock provenance failure only (not actual Test262); no extra broad or single-file retry.

### Measured source / checked bytes / observed binding-site correspondence

- Independent peer `1d091c63e86adf8b76d14d234bd5a246aeb4e860` based on exact grouped RPC/P above, no candidate edits. Isolated `observed-obligation.IPAq8V`, cwd `experiments/durable-follow-up`; `node --test` and `bun test` on `structural-observed-obligation-join.test.mjs`, `structural-portable-binding-completion-obligation.test.mjs`, `structural-esm-protected-region-shadow.test.mjs`, `structural-esm-linked-sibling-closure.test.mjs`, `structural-esm-linked-retained-factory.test.mjs`: **14/14 each**, no skips.
- Six exact admitted original/erased/GraphDL lanes plus separately labeled existing portable first-child arithmetic overflow run both neutral and socketless; full checked snapshot equality under predecessor normalizer. New join connects static original and separate checked-byte paths to selected observed site obligations: release-before-cleanup restored shadow, left write lease closes before right reader or left abrupt skips right/publication, settled/addressed retained offer uses distinct departed origin and unused retires. Static path IDs are separate from measured frame/offer IDs, and actual physical identity remains separately tested by predecessor custody tests. Three same-public observed substitutions and three missing mandatory phases denied. Prior dormant source/checked-plan negatives unchanged and static-only; no real corpus, kernel, broad rerun, new admission, or evidence authority.

### Retained mutable captured cell: independent held inputs

- Held peer `f24bd1bbb8446b7693d0b22b0fd7baa1f1325868`, scratch `retained-write-held.veZdOr`, base grouped RPC `61759911`. Only the exact `experiments/durable-follow-up/structural-esm-linked-retained-write-oracle.test.mjs` under Node/Bun, pinned local TS 5.9.3: 2/2 each. Native executes only identical authored admitted-domain public controls: TS emitted and exact erasure, both chosen addresses return/observe6. YAML originals retained; no claim candidate supports these until separately integrated.
- Each distinct completed factory invocation owns a mutable `prior` initialized4. Selected physical origin alone writes4→6, then reads6, closes true once and caller expires the untouched offer still at4. Both model-only 9999 overflow lanes retain both pre-values, close false, expire other, reject without publication; not a native-equivalence claim. Escape TS2322, alias/repeat TS-valid outside exact profile, all static only; equal-public whole-lane substitution and ten local wrong-origin/use/phase/stale postread/escape forms denied by independent checker. No production code, network or broad run.

### Retained mutable private origin: exact candidate audit

- P `588c2838f9c3c91d1b0d796aac90b07f653743ac` / RPC `ad9c1c8e62772c055f20058dcffb7ce315ab1858`: isolated `retained-write-audit.XXW8Fv`, exact 22 named test files listed in `retained-write-bun.log` run via `node --test` and `bun test` from `experiments/durable-follow-up`. **57/57 each**, no skips. Diff of all authored fixture paths and cmp of both oracles match held `f24bd1bbb8446b7693d0b22b0fd7baa1f1325868` exactly.
- Actual TS/erased/YAML artifacts pair raw neutral/socketless frames under established normalization, separately checked against independent held state/custody. Only selected departed branded cell writes 4→6 and is subsequently read; other origin expires with its retained initial 4. Equal public values do not identify the chosen origin. Static wrong shape/exposure/repetition/alias and checked-plan mutations denied before effects; direct owned branded-cell test checks caller/frame/slot and one-use commit/close. Overflow executes only via exact decoded role passed to internal scalar machine at 9999: no Put, close false, untouched other expiry, reject/no publish; altered artifact carrying 9999 separately denied by decoder, never native or socketless overflow evidence. Runtime authority not inferred from evidence; no additional broad.
- Retained write scoped prepared broad terminal **1350/1351** across 507 files, 260.54s, only unchanged `test262-provenance.test.mjs` authored mock failure. No real Test262 execution or duplicate broad.

### Frozen three-party SCC call/TDZ attribution

- Peer `0b76b90941297c94b2891b05a6c93c6d6c397822`, base RPC `ad9c1c8e`, scratch `scc-hoisted-held.27iXxV`. Node/Bun each 2/2 on only `structural-esm-scc-hoisted-binding-oracle.test.mjs` from `experiments/durable-follow-up`. Actual original native only, not module-private frame evidence: deferred trace [1,1,4] latest4; early trace [1] ReferenceError; explicit trace [1] throw17.
- Independent held requires tail as call actor, peer as actual TDZ import consumer, entry as defining uninitialized binding, and tail as originating rejection. Tail mark1 persists. Deferred calls from entry after its live4, peer reads actual cell; explicit has neither call nor TDZ. Eleven changed identity/order or dormant/action controls rejected by pure hold; actual raw propagation, evaluation counts, job/initializer cutoffs belong in candidate bridge. No candidate runtime change or admission expansion.

- SCC attribution actual evidence RPC `a1e2ae75dca925af12de52c7241aee352b3623c0` / unchanged P `588c2838f9c3c91d1b0d796aac90b07f653743ac`: isolated `scc-attribution-audit.8F64rD`, cwd `experiments/durable-follow-up`, Node/Bun **13/13** each, no skips, exact named `structural-esm-scc-attribution.test.mjs structural-esm-scc-hoisted-binding-oracle.test.mjs structural-parametric-esm-scc.test.mjs structural-esm-scc-oracle.test.mjs reference-scc.test.mjs`. Fixture tree and both held oracle files identical to independent `0b76b909`; this independently scoped selection includes the four-test reference SCC file. No production/admission changes and no duplicate broad. Exact emitted artifact pins + raw normalized socketless/neutral equality; tail initiates rejection and retains sole mark1; peer/entry propagate same origin/reason without evaluating, publishing, or running jobs; actual TDZ consumer peer binds uninitialized entry:live despite tail owning call. Explicit tail throw is distinct, and successful deferred call reads initialized same cell after scheduler tail→peer→entry. Eight measured raw forgeries separately denied.

### Held namespace reexport identity specimen (proposed exact 4-module intake)

- Peer `2675d639fc96695a68607c8b3280ca6aeac3fdf8`, scratch `namespace-reexport-held.MMWGAi`, base SCC RPC `a1e2ae75`, scoped `structural-esm-namespace-reexport-oracle.test.mjs` Node/Bun 2/2 each. Exact original public result12 in both lanes; same closed module namespace via barrel versus equal-values direct mirror. Witness distinguishes immediate reexport, actual cache target, member cell on each ordered read and private identity. Same public/native value does not verify private identity. Eight local synthetic forgeries plus valid whole-lane substitution; no production/admission claims from held evidence. Scope correction pending if implementation grammar requires it.
- SCC attribution prepared scoped broad terminal **1354/1355** across 509 files, 284.00s, sole unchanged authored-mock provenance failure; no duplicate broad or actual Test262.

- Exact namespace reexport candidate P `342b3babf4c2f67fe42ce060006da087c3e02715` / RPC `36b100e93a22576db23b6be0fd972a7321446f9f`: independent archive `namespace-reexport-audit.xAoj7H`, cwd `experiments/durable-follow-up`; exact nine tests named in `parametric-ns-reexport-bun.log` run via Node/Bun, **17/17** each, no skips. Entire authored fixture tree and both oracle files byte-match `2675d639`. Main native fixture dir includes mirror but actual enrolled Program source map intentionally supplies only the three requested modules; foil supplies four. No silent pruning in runtime and no claim the unused file was enrolled.
- Both candidate canonical byte pins and five predecessor digests checked. Actual raw normalized neutral/socketless equality; named namespace reexport route is not a scalar import and no fake scalar cell, target-cache member Maps compare by actual identity, reads after actual defining updates6 and exact target-owned field cells. Same scalar12 does not confuse core vs mirror. No namespace escapes: only numeric terminal and no barrel cells. Six static source controls and eight decoder/start denials before effects; no invalid native or duplicate broad.
- Next distinct, read-only proposal: converge exact inert TS/erased/GraphDL source for namespaced reexport with already-reviewed erasure rules rather than another ownership geometry. Begin with scalar annotations and exact same canonical plans; separately check declaration type-only targets leave no runtime namespace/query while mixed runtime named namespace specifiers keep the actual one admitted route. If the common binder lacks a statically checked intersection, retain as a boundary, not a claim of generic namespace values.
- Parametric namespace prepared broad terminal **1359/1360** over 511 files, 255.18s, sole unchanged authored mock provenance failure. No duplicate broad or real Test262.

### Exact typed namespace reexport convergence held

- Peer `41da28023992dfe9c19bae779c50afba4ee25f6e` on RPC `36b100e9`; approved exact original annotations only, inert Program YAML with raw authored trailing newline, three enrolled modules main versus four foil. From exact `experiments/durable-follow-up`, Node/Bun **2/2** each scoped `structural-esm-namespace-reexport-typed-oracle.test.mjs`. Local TS5.9.3 strict ES2022 NodeNext verbatim builds without diagnostics; literal annotation erasure equals prior enrolled .mjs originals; actual emitted native both hosts/lanes public [12]. Native emits may differ in formatting; not a portable digest claim. YAML main portable parity and foil reader denial still candidate scope; no prune, widen, runtime edit, or duplicate broad. V6 to pair prior held member/identity projection; unpruned/wrong-kind controls static only.

- Typed namespace exact production convergence RPC `b0e87d88cf95da3a438456840bd746cedfc03eaa` / unchanged P `342b3babf4c2f67fe42ce060006da087c3e02715` isolated `namespace-typed-audit.9H2LAl`; fixture tree and oracle cmp equal held `41da280`. Exact ten named files from `typed-ns-reexport-bun.log`, Node/Bun **20/20** each no skips on `experiments/durable-follow-up`. Typed both lanes = erased and prior digest. Main YAML byte-identical originals, same Program bytes; foil YAML read and compile deny table shape independently of valid direct typed/erased foil. Runtime raw normalized comparison transports main YAML bytes vs neutral exact source bytes, direct typed foil vs neutral exact erased bytes, each independently checked against held. Extra unowned .mts, whole/inline type-only directives in this profile, and namespace/scalar wrong kinds are separately denied. No runtime changes by candidate (P unchanged) or duplicate broad.
- Read-only next ordinary /1 type erasure proposal (not namespace reexport accommodation): declaration-level `import type * as Shapes from './types.mjs'` vs the same plus explicit `import './types.mjs'`. Provider exports primitive type and observes2; caller observes6, latest6 both, public traces [6] and [2,6]. Current parser expressly declines type-only namespace syntax, so this would be one bounded new type-only role, not a general qualified type or namespace value. Dormant attempt to observe Shapes denied at stage. Existing admitted named whole/inline erasure remains verified and distinct; exact scope requires approval.
- Typed namespace prepared scoped broad terminal **1362/1363**, 512 files, 256.59s; only existing authored mock provenance (no actual Test262 or separate retry).

### Strict actual verbatim emission hold

- Evidence peer `c1e270875016c298cc0e270fcaeb00a9ec5193e1` on prior RPC `b0e87d88`, scratch `verbatim-emit-held.V7hH0p`: exact named `structural-esm-verbatim-emission-held.test.mjs` Node/Bun **2/2** each. Pinned local strict TS5.9.3 ES2022 NodeNext with verbatim and noEmitOnError, four untouched authored erasure lanes, exact independent literal twelve file text/digest measurements, actual native emitted public outcomes on both hosts; dormant TS2693 leaves no emit, never native.
- Held explicitly differentiates all emitted files vs reachable enrollment: mixed/whole direct no `types` request while idle `types.mjs` still emitted; inline-import creates entry→types empty no-binding edge first, inline-reexport creates provider→types empty no-binding edge. Inert local `export {};` is only a module marker (no request); one scalar alias on all four cases. Distinct route owner/order and same-result substitution controls independent. Candidate canonical comparison and measured raw pairing are separate, no production change or new TS namespace type profile here.

- Actual verbatim emitted convergence RPC `1243c8273628d93f88ce850ca89c57f2cbbb3f25` / unchanged P `342b3babf4c2f67fe42ce060006da087c3e02715`; isolated `verbatim-emission-audit.wZ421E`, cmp three held files equal `c1e27087`. Scoped six files as enumerated in `emit-erasure-bun.log` from `experiments/durable-follow-up`: Node/Bun **13/13** each no skips. Literal actual emitter inventory vs separately source-derived reached set; exact old three digest identities over four lanes, ordered owner requests, one scalar bind and zero empty-edge bindings; full raw normalized typed neutral vs emitted socketless equality and independent held evaluation owner/order. Distinct inline route same-observation exchange denied. Illegal undeclared observable type name, missing empty target, duplicate marker, empty form with namespace profile all static; malformed nonempty alias of unavailable type rejects checked reader/start before effects. No P runtime change or broad duplicate.
- Read-only next recommendation: one-hop `export type *` in ordinary /1 profile (entry uses mixed Shape/value; barrel publishes scalar6 and observes1, types exports Shape and observes9). Contrast type-star erased edge with prior inline named type-only reexport retained empty edge: latest6 both, traces [1,6] vs [9,1,6]. This tests separate type/value reachability with prior bytes and stays narrower than a new TS runtime operation. Admission would need explicit one-hop predeclared primitive/type-only constraints, no cycles/multiple stars/general namespace/typechecker, and pre-effects missing/value/role controls. No fixture or permission inferred from proposal.

### One-hop TypeScript type-star independent hold

- Exact peer `3b8a72ced889d5e5a572100db258a629f5cf7a02` based on RPC `1243c827`, scratch `type-star-held.l5KNkQ`; scoped `structural-esm-type-star-held.test.mjs`, Node/Bun **2/2** each. Strict local TS5.9.3 NodeNext/verbatim noEmitOnError; true emitted bytes match prior held maps exactly for star/whole and inline respectively, four TS compile-stage controls only. Emitted originals native public traces [1,6], [1,6], [9,1,6], all latest6. Explicit type-star and whole named create no runtime request; inline named preserves provider-owned literal empty request, not a value binding. Authored opaque type path and exact prior portable digests are held expectations, not production correspondence yet.
- Static only: missing type TS2305, conflicting primitive type stars TS2308, dormant value TS2693, a second-hop type-star strict valid but outside proposed one-hop admission. No native execution for any control, no production edit or new broad.
- Emitted convergence prepared scoped broad terminal **1366/1367**, 514 files, 266.57s, historical authored-mock provenance only; no Test262 body or duplicate broad.

- Exact actual type-star RPC `4e5c20d2b0a1a2c79aa47ca932528830a6972eaf` / unchanged P `342b3babf4c2f67fe42ce060006da087c3e02715`: isolated `type-star-audit.WVH2RI`, scoped Node/Bun **10/10** each, exact named `structural-parametric-esm-type-star.test.mjs structural-esm-type-star-held.test.mjs structural-parametric-esm-emitted-erasure.test.mjs structural-parametric-esm-erasure.test.mjs structural-esm-verbatim-emission-held.test.mjs`, no skips. All fixture modules and both held files match `3b8a72ce`. Strict pinned emitter and checker independently confirm type declaration path; emitted files include idle types even on star/whole, but no runtime request or checked module for it, contrasted with inline checked provider-owned request and actual types→provider→entry schedule. Same old checked bytes and normalized raw neutral/socketless match per lane, inspected no scalar/namespace alias for type shapes, runtime artifact unchanged in P. Missing/ambiguous/hop/dormant/additional declaration/runtime star substitute fail source no plan; strict diagnostics and valid second-hop outside language profile separately, no native invalid. Existing paired test uses fixed held enrollment list for this wave (prior convergence covers independent emitted AST enrollment).
- Proposed next (read-only): prove runtime-emitting TS on existing linked derived parameter-property class original vs actual pinned ES2022/NodeNext emit and existing Construct/Receiver phase contracts. Distinguish explicit field creation and authored/emit-added assignment after `super` on selected replacement versus base failure. If actual emitted .mjs isn't accepted by exact existing lowerer, report explicit boundary; don't normalize away runtime effects or use transpiler as production bypass. Separate proof/evidence milestone first, then narrow shared reducer only if accepted.

### Pinned derived parameter-property emitted-source hold

- Independent exact `c5b94e23b37573083b65bd4c9e20a6db70f996b4`, based on RPC `4e5c20d2`, scratch `derived-emission-held.0EpQZJ`. Restricted to `experiments/durable-follow-up/structural-esm-derived-emission-held.test.mjs`, Node/Bun **2/2** each, using pinned local TS5.9.3 strict ES2022 NodeNext with verbatim, `useDefineForClassFields true` and noEmitOnError. Exact emitted two-module text matching independent literals on four untouched original accepted-domain fixtures. Missing import TS2305 produces no emit and is never native. Native outcomes: First/Twin/base replacement same [2,5] and scalar5; base throw [2]/17.
- Independent held adds own `extra;` field definition after super receiver binding, then required emitted `this.extra = extra`, then authored `this.extra = this.value + 1`; compares emitted field declaration source order separately from actual private execution. Replacement writes actual selected object, not abandoned allocated one; abrupt original does not define/initialize extra or publish. Static/held-only altered missing field, reordered assignment, wrong receiver/origin, and abrupt post-super forgery excluded. Not a claim portable .mjs already admitted or native observes every private event. No production edits or additional broad.
- Type-star prepared scoped broad terminal **1370/1371**, 516 files, 263.09s, historical authored mock provenance only; no real Test262, separate retry, or duplicate broad.

- Exact derived emission RPC `2cc20a0aa901c6b33064955c01f6efe6cfdae5ab` / P `342b3babf4c2f67fe42ce060006da087c3e02715`, isolated `derived-emission-audit.HykpXJ`: cmp all three held files and diff exact old source fixture tree against `c5b94e23`; six scoped named files from `derived-emission-bun.log`, Node/Bun **18/18 each**, no skips. P and all four /6 old canonical artifact pins unchanged. Actual strict pinned emitted class is parsed as source and recognized only exact order; same full normalized raw neutral/socketless pairs satisfy separate original typed graph and independent phase holds. Derived bind then own-field define then parameter initializer then authored overwrite all target base-selected Receiver; First/Twin owner and replacement vs allocated differ despite equal output. Abrupt emits super-abrupt, no bind/define/init/write/export. Missing field, initializer omitted/reordered/duplicate/wrong argument, initialized field substitute, missing import are static/compile-only; wrong selected receiver raw forgery separately denied. No generic JS/TS runtime or production claims.
- Read-only next near-proof seam: non-authorizing symbolic transcript checker for the fixed constructor path. Independent emitted AST signature and checked /6 signature agree on class/field/formal and mandatory sequence. Over two constructor identities × allocated/replaced/abrupt base outcomes with opaque numeric atoms: exactly one selected Receiver, invariant distinct unselected/abandoned receiver untouched, one own definition preceding emitted parameter assignment and authored store, and abrupt completion suppressing all suffix/publication. Check native public, observed raw, and bounded symbolic proof as separate layers; reject equal-result receiver/constructor substitutions and order mutations, no runtime grant or general class/transpiler equivalence.

### Bounded independent Construct source/emit/checked obligations

- Exact peer `943e405f1d997b9d196d1ddc71aed8cca1f02d58` based on emitted-class RPC `2cc20a0a` / P `342b3bab`, isolated `construct-obligation-held.FIqpps`, Node/Bun **2/2** on only `structural-construct-obligation.test.mjs`. Actual pinned strict TS emit on four unchanged lanes; independent original/emitted AST signature (imports only TypeScript/assert) and separate decoder-data-only reader (assert only) agree on binding route, class base/field/formal ops and mandatory super/define/assign/order; test additionally compares exact compiler bytes then reads actual checked /6. Three omitted/reordered emitted source stages denied by hold, never executed.
- A separate finite symbolic transcript model and checker cover two constructor identities × allocated/replaced/abrupt, six histories/56 rows and six altered histories denied. Premises exact closed class topology, fresh distinct receiver IDs, ordinary own data and bounded valid numeric inputs; symbolic operands opaque. Separate untouched/unselected store, exact selected field definition then assignment, and no suffix on base abrupt. No runtime permission, new source admission, generic transpiler/class proof or actual proof kernel; prior native/paired raw validation separate and not rerun here.
- Derived-emission prepared scoped broad terminal **1374/1375**, 518 files, 264.88s, only historical authored mock provenance; no actual Test262, separate retry, or duplicate broad.

### Exact flat Shelf namespace merging held native/original emission

- Independent pin `6bc5c34f49eef61cf2a53f00e165496496d32730`, scratch `shelf-namespace-held.L1ZURa` on RPC `2cc20a0a`; Node/Bun **2/2** on only `experiments/durable-follow-up/structural-shelf-namespace-held.test.mjs`. Frozen legacy Shelf originals under `lexical-callable-fixtures/owned-record/merge/typed` unchanged; exact strict TS5.9.3 ES2022/NodeNext/verbatim with isolatedModules/sourceMap/inlineSources and noEmitOnError reproduces both archived original .mjs texts byte-for-byte, including source map comments. Actual emitted native only for trusted original; scalar [7,11]/latest7. TypeScript namespace declaration is not an ESM namespace export.
- Held private record projection has live slot undefined initially, first open allocates ordinary record, second reuses same symbolic receiver, ordered own writes left7 and right11 and final shape. Legacy extractor exposes writes by cell and snapshots; symbolic same-record inference requires known ensure step and retained shape, not direct portable proof of physical identity/private pointer. Static-only duplicate TS2451, missing import TS2305, third open and cross-member initializer are TS-valid but outside proposed flat two-literal geometry. Six altered expected histories rejected, no production edit/broad duplicate.

### Exact typed flat Shelf audit and independent Construct evidence copy

- RPC `7f66d51e6c025f486be97c64f6cfdc2f051582ba` / unchanged P `342b3babf4c2f67fe42ce060006da087c3e02715`; archive `shelf-namespace-audit.BX8MMI`, exact scope `structural-owned-flat-namespace.test.mjs structural-shelf-namespace-held.test.mjs structural-construct-obligation.test.mjs`, Node/Bun **6/6** each, no skips (not duplicate broad or repeated legacy dep). Hold `6bc5c34f` three files and full original+archived emit fixture tree exact. Five Construct files also compare byte-for-byte to independent `943e405f` and standalone production-evidence-only prefix RPC `89a0f48ed60b689a6c548b481a947c0f01b9dad7`. Construct symbolic test separate from Shelf.
- Actual strict emit matches existing literal cut bytes, with exact old graph/envelope digests and authored-original parity. Neutral versus socketless raw snapshots/signals match; snapshot/field-write cell owns left7 then right11, terminal is scalar [7,11]/latest7 and no ESM namespace or object result. Identity is directly measured only in separate actual heap replay of the two checked ensure rows, same handle/id once; neutral/wire stepper observes cells and scalar fields, not pointer identity. Source shape and scalar escape negatives, malformed key decoder denial, and swapped raw writes independently exercised, none native. No new wire format, semantics or P changes.
- Next possible convergence (read-only): exact existing legacy two-module numeric Tier enum fixture with provider live scalar sibling, original vs actual TS5.9.3 emit, one existing owned record with forward writes and reverse write chronology, imported forward/reverse scalar reads and actual live sibling read after mutation. There are already independent /typed linked-enum and generic old emitted routes; use frozen exact modules and compare observable projection/role rather than requiring unlike envelopes share bytes unless existing legacy route permits direct original lowering. No enum escape/merge/const enum, no new state/host, no generic AST or broader TS claim.

### Held JS base primitive Completion vs selected Receiver

- Exact peer `5b600fc96b421cf79d1f04e7b5d1bd2161f95c43` based on RPC `7f66d51e`; scope `structural-esm-base-primitive-held.test.mjs`, Node/Bun **2/2** each. Frozen old actual emitted implicit/replacement controls byte-equal; new trusted authored .mjs primitive adds only `return 17;` after existing guard, abrupt retains this return text but enters with 0, therefore throws17 before it. Not claimed to originate from successful strict TS primitive-return constructor emit.
- Native expected successful implicit/primitive/replacement public [2,5]/5; abrupt public [2]/17. Independent held normal undefined vs primitive return17 vs replacement return selected object vs throw17, with separate retained/abandoned/absent receiver and only normal Construct suffix. Four local forged held rows and whole-lane exchanges denied. Four shape controls produced for static candidate only (string base result, derived primitive return, duplicate terminal and nonliteral arithmetic); never native. No production change and no broad duplicate.
- Flat Shelf + Construct prepared scoped broad terminal **1380/1381**, 521 files, 269.95s; sole historical authored mock provenance failure. No actual Test262 or duplicate broad.

- Exact primitive base Return P `2121f6dcfe9fd388d3e348113b11544c1f72e205` / RPC `771a2424f510bbf90dbee1769c21c02f588a6d18` isolated `base-primitive-audit.L7Mrpv`, scoped six exact files (base-primitive and derived-emission candidate and held, linked-class, Construct obligation), Node/Bun **12/12** each, no skips. Both held oracle files and full authored fixture tree byte-match `5b600fc9`. Primitive and guarded abrupt new /6 bytes pinned; implicit/replacement prior hashes unchanged; older emitted class four predecessor hash checks remain green. Raw full normalized neutral/socketless pairs preserve base write→primitive Return(17)→select original allocation→bind→define→parameter assign→authored update; implicit equal public lacks primitive event, replacement selects distinct receiver, and guarded Throw(17) has no Return event or derived/export suffix. Four source and five decoder-shape denials before evaluation; missing primitive event or wrong receiver raw forgeries separately refused. No duplicate broad.
- Suggested separate ordinary-call Completion frontier (read-only): one private same-module leaf whose closed body can only set an owned slot to safe literal5, then conditionally throw literal17 or return17. Existing linked entry caller has `try{return leaf(n)}catch(reason){return reason as number}` (erased uses reason directly). n0/1 produce same17 and provider store but distinct normal-return vs caught-after-callee-unwind custody. First check exact worktable composition and that no operand arithmetic, overflow, dynamic calls, coercion, recursion or ambient errors can flow into that number-only catch; no type-cast authority. If unsupported, keep as proposed rather than widening generic catch/call.
- Primitive base prepared scoped broad terminal **1384/1385**, 523 files, 287.41s, sole unchanged authored mock provenance issue. No actual Test262, separate retry, or duplicate broad.

### Exact private numeric leaf catch independent hold

- New held `fa4a5290e967de29a46cd8d6e5c23aa72bc73342` based on RPC `771a2424`, scratch `leaf-catch-held.Pwy2i5`. Scoped `structural-esm-linked-leaf-catch-oracle.test.mjs` Node/Bun **2/2** each with strict local TS5.9.3 ES2022/NodeNext/verbatim and actual emitted native plus original annotation-erased JS native. Exact three-module typed/erased/YAML originals. Both caught and returned expose scalar17/trace[17]/seen1; source numeric catch assertion is not runtime evidence or authority.
- Held paths: exact private leaf writes owned seen then unwinds Throw17 or completes Return17, caller catches only the first with own fresh reason binding and release; normal return bypasses catcher, no finally events. Same public/store whole-lane swap and six local forged phases denied. String/ambient Error throw, arithmetic provider prefix, and substituted actual literal instead of exact forwarded formal supplied only for independent static candidate evaluation, never native. No production edit or broad duplicate.

- Exact leaf catch P `535bb33360f995eb8492a07b0db15460724a977d` / RPC `29648733916fd39209b686ee7751200d1f92841e`; isolated `leaf-catch-audit.YmtU4s`; exact 14 names in focused `leaf-catch-bun.log` run independently only from `experiments/durable-follow-up`, Node/Bun **35/35** each no skips. Entire source fixture tree and both held oracle files byte-identical `fa4a5290). Actual strict typed/erased/YAML parity, same output17/store seen1 and exact neutral/socketless normalized raw matches: trusted private language Throw17 unwinds leaf before fresh catcher bind/read/release and selects catch return; normal leaf Return17 bypasses catcher; real trace contains no fake cleanup/finally. Hard-kernel/adapter sentinel separately verified on direct actual machine: identical thrown exception escapes, without pending, catch bind, cleanup or normal return (not an exposed source/native or socketless hard-failure scenario). Source/decoder deny malformed effect/operand/catcher/cleanup shape before effects. No duplicate broad.
- Next proposed reusable Completion/use composition: exact existing leaf under `try{const saved=leaf(n);return saved;}catch(reason){return reason as number;}`. Require shared expression-use fresh initializer/lease; normal installs, reads and releases; language Throw unwinds and releases uninstalled lease before fresh reason, never a saved read in catch. Same public/store, reject dormant catch access to saved. No arbitrary calls/casts/host, and no fixture or capability claim before actual local feasibility.
- Leaf catch prepared broad terminal **1389/1390** across 525 files, 273.06s, sole historical authored-mock provenance; no real Test262 or duplicate retry.

### Exact fresh initializer under caught private leaf

- Independent peer `a08596adc0fc9d9bc20b0d1e8afde533b3bf68d6` based on RPC `29648733`; scratch `leaf-init-held.8RVWqV`, scoped only `structural-esm-linked-leaf-initializer-catch-oracle.test.mjs`, Node/Bun **2/2** each. Original typed/erased/inert YAML changes only protected use to fresh readonly saved initialized by exact existing leaf, then returns saved. Strict pinned TS emitted native and exact erased native each public [17]/17 and owner seen1 both.
- Independent phase adds saved lease open; normal Return installs, reads then releases before pending; language Throw never installs/reads, releases false before pending and fresh reason. Same public whole-lane swap and six local altered rows denied. Static-only dormant catch reads out-of-scope saved TS2304, self initializer TS2448, alternate legal read and mutable saved type-valid but outside exact intended geometry. No candidate code, broad duplicate or malformed native execution.

- Exact saved leaf initializer catch P `249424ef4ea34644ce09b501bb5af3906e7b03bc` / RPC `0b29b9e7368e7b5e41a48c0a0b3a4a19b25ca19b`, independent archive `leaf-init-audit.gAfNgx`, 12 exact named files from `leaf-init-bun.log` scoped under `experiments/durable-follow-up`, Node+ Bun **32/32** each no skips. Held `a08596ad` fixture tree plus both oracle files byte exact. Same canonical direct TS/erased/YAML checked batch and measured neutral/socketless raw histories: both open exact saved lease, normal actual leaf Return initializes once/read/release true then pending, language Throw skips both and releases false before fresh catch bind/read/release; same scalar17/seen1. Hard adapter sentinel separately on actual local machine releases false without pending/caught language completion, not an external or portable host-exception scenario. Source and checked forged local/region/catcher denied; no forbidden graph native execution, no duplicate full.
- Proposed high-level nonauthorizing evidence receipt: independently join static original sites and checked-byte obligations, finite continuation protocol, actual normalized neutral/socketless phases and separate public native outcomes across existing saved-init catch, derived /6 and shadow/finally. Common law is contingent continuation use, not conflation of receiver and lexical-cell semantics: normal permits owned continuation; abrupt skips it and only separately authorized catch/cleanup can follow. Document model vs observed hard failure and physical identity, attack receipt swaps/forged bind-after-throw/incorrect handler/typed digest substitutions with existing seen same public controls. No rewrite or admission widening.

### Bounded contingent-use correspondence across three existing profiles

- Peer `a56dc02dbfda8c9e1e364130f02b6c306131e205` based on RPC `0b29b9e7` / P `249424ef`, scratch `contingent-use-held.veKvBk`. Node/Bun **2/2** each, only scoped `structural-contingent-use.test.mjs`. Independent source+actual emit+checked signatures reused for shadow and derived plus distinct saved-init AST and tuple-only extractors. Eight exact old artifacts: two saved-init catch, two shadow/finally, four /6 including base abrupt, each measured full normalized neutral/socketless pairing and separate selected receipt projection. No re-execution of native fixtures here; existing focused native and local hard-failure evidence remains separate.
- Boundaries: actual class receiver IDs and lexical frame/catch lease roles differ, no raw pointer/hidden descriptor or transport hard-failure inference. Record normal prerequisite enables exact owned suffix; language abrupt skips affected suffix but independently authorized handler/cleanup may run. Bounded projection checks, not general proof/software authority/admission. Four same-public packet alternatives and four digest substitutions, one forged actual installed-on-throw release and six finite forged prefix controls denied. No production edits or duplicate broad.
- Saved initializer prepared scoped full terminal **1394/1395**, 527 files, 281.89s, only historical authored-mock provenance. No additional broad/retry or actual Test262 execution.

### Retained logical Reference kernel extraction and exact linked hold

- Lexical extraction P `e1bfed411070abe5a634e2b796776293fea9f86d` / RPC `3927e35c9e342afe58658cb9b0c9dc09764cf2fb`: isolated archive `lex-logical-audit.lIKoiy`; exact two scoped files `structural-logical-assignment{,-oracle}.test.mjs`, Node/Bun **6/6** each no skips. Seven old canonical artifact pins, lexical property Reference capture/decision/skip/throw/descriptor Put behavior unchanged, same events normalized. Extraction moves existing choice and Reference callback order; if skip there is no RHS or Put/descriptor writable evaluation; abrupt RHS propagates unchanged and no select or Put; checked opcode syntax unchanged. No candidate broader admission claimed and no full run duplicated.
- Independent linked ||= peer `4408639d5ff883ca7838ef9433dce45f5bcbc608` based on extraction RPC, scratch `owned-logical-held.NcgofJ`, Node/Bun **2/2** scoped linked oracle only with strict local TS5.9.3 actual emit and authored erased native. Exact approved three module typed/erased/inert YAML: own cold4/n2 skipped latent throw (calls0, scalar4); warm0/n1 evaluates RHS, calls1 and exact own held 0→4 Put, scalar4; abrupt0/n2 retains calls1 but no Put, final Get/publication, public Throw17. Native observes public/scalar provider state only; private Reference and writable cutoff held separately, not inspected native descriptor. Four static-only source controls and six same-result/Reference/cutoff mutations never executed natively. No production edits or duplicate broad.

- Exact linked ||= P `5db03be8993a5163d611fc632f9bae4d16e62b39` / RPC `4eacecf802bf8f68cbcc3b9f14ac5f9210b52077`; isolated `owned-logical-audit.hrJ7V9`, exact eight scoped names in `owned-logical-bun.log`, both Node/Bun **19/19** each no skips. Held `4408639d` fixture tree and both oracle files byte-identical. Actual final candidate three canonical hashes checked on typed/erased/inert YAML, against full normalized neutral/socketless snapshots. Raw Reference/Get before preflight selection, cold latent-throw RHS absent/exact no Put, warm actual RHS with exact original Reference coordinate then single Put and final Get, abrupt retained owner calls1 without Put/final read/export. Raw result does not grant hidden pointer semantics beyond observed same receiver/alias/key coordinate; implementation inspection shows kernel commits retained Reference with no re-resolution. Forged raw coordinate and same-public substitutions denied, four source and checked-plan controls pre-effects. Earlier original lexical/reference regressions included. No duplicate broad.
- Offline next proof-like evidence feasible via preinstalled direct **rustc 1.88.0** verified using its binary without shim/network; no local Lean found on PATH or installed elan toolchain. Proposal only: independent Rust std-only fixed-domain transition checker (2 distinct opaque Receiver IDs × 2 truthiness × 2 RHS outcome × 2 current writable/refused descriptor). Separate abstract outcomes from actual linked admission; compare scoped observed cold/warm/abrupt and prior lexical descriptor examples without pretending all sixteen run in runtime. Exact retained token/no re-resolution, no RHS/writable lookup/Put on skip, RHS effects persist after throw/refused Put, zero publication on abrupt. No Rust/Lean downloads or production edits, not general proof/kernel.

### Offline independent finite Rust Reference checker

- Exact peer `a0c732c7a32b2ef0d544ea9871e7c1633bc40e5a`, base RPC `4eacecf8` / P `5db03be8`, isolated `rust-reference-held.SG5Ojz`. Node/Bun **2/2** each only `experiments/durable-follow-up/structural-reference-finite-rust.test.mjs`. Existing direct preinstalled rustc 1.88.0 verified and std-only source compiled locally; no Cargo, shim/network/download, production integration or general theorem.
- Sixteen exact abstract cases (two opaque IDs × two cold/warm statuses × two language RHS outcomes × two current descriptors) accepted by Rust independent of JS-held table. Separate hard sentinel typed path is model-only, not a seventeenth language case. Eleven wrong Reference owner/key, repeated capture, order, hard/language category and after-cutoff publication alterations rejected. Cold no RHS, descriptor attempt or Put; selected throw keeps RHS effect; selected success attempts exact same Ref and current descriptor refusal is distinct.
- Five attested authored portable paired projections: three linked cold/warm/abrupt old artifact digest pins plus legacy readonly cold (old digest) and existing legacy exact zero-left selected Put-refused control. Actual neutral/socketless full normalized matches; only measured phase subsets fed to Rust and each falls within modeled coordinate, not all abstract cases claimed reachable. Cold hypothetical RHS/descriptor not dynamically selected, hard sentinel not injected, legacy refusal not linked admission, opaque identity not native pointer evidence. No guest native or duplicate broad.
- Owned logical replacement scoped full **1398/1399**, 529 files, 260.91s; historical authored mock provenance only. No duplicate or corpus.

- Async retained OR independent peer `00a46cff9c6452e96b53cfb74524f6bc6d0f2e17`: exact scoped linked async logical oracle Node/Bun **2/2** each, pinned strict TS actual emitted controls. Cold left4 skips provider pulse; warm left0 holds actual fulfill0 and abstract exact retained Put0→0; reject17 no Put, final read or publication. Cold/warm terminal literal4, not evidence of hidden store identity. Native public/pulse checkpoints only; caller resume, exact retained Reference and mandatory same-value Put separately held. Six altered held histories, no production or broad duplicate.

- Exact async logical P `aa32664386a407eaf8ec092da0ce1a808de24e76` / RPC `726cb97bbb96f1f9bd7df20d4692b3cbfc6cbc7b`: isolated `async-logical-audit.L7n6xz`, exact eight names from `async-logical-scoped-bun.log`, Node/Bun **19/19** each no skips. Exact full held fixture tree and both oracle files cmp `00a46cff`. Strict TS actual native predecessor and focused own current; original AST independent, typed/inert YAML exact source bytes and artifact digests. Full normalized paired cold terminal and warm/reject held+terminal, exact caller vs provider deliveries. Cold provider no pulse, warm unchanged-value actual Put through pre-await reference, reject provider phase no Put/read/publication and separate caller resume. Static/lower+checked negatives and prior sync/compound-pulse tests pass. No duplicate broad.
- Async logical prepared scoped full terminal **1402/1403**, 531 files, 263.18s; only historical authored-mock provenance. No corpus execution or duplicate broad.

- Exact defensive namespace gate P `86355672b97ec1bfb3866842e84a3751094bafa8` / RPC `a8cc214baa48c564dfdcb5acd6046c3a5c093f65`, isolated `dynamic-then-audit.TyDzPR`, 10 exact scope files from `dynamic-then-scoped-bun.log`, Node/Bun **27/27** each no skips. Direct and resolved-star callable namespace members denied as compiler/checked reader data only: no rejected program reaches start/guest/native. Ambiguous omitted case decode only. Benign scalar/private/static controls only start and return expected [4]/4, unchanged predecessor families hash/phase tests pass. No duplicate broad.
- Independent broader research proposal: ordered ESM request de-duplication and shared execution across direct/indirect aliases. Use only existing owned benign fixtures, compare source AST request order, checked canonical per-module request list and actual local FIFO init; prove duplicate declarations can introduce aliases without duplicate provider evaluation, and preserve first distinct dependency order and cached failure origin. No new dynamic invocation behavior or host admission.

- Promise.all independent native/model peer `587726999ad45d37dc6e060e7d88d0af26f12762` on RPC `a8cc214b`, scoped only `structural-esm-typed-promise-all-oracle.test.mjs` Node/Bun **2/2** each. Exact closed two prior private numeric handles with distinct args 2/3; controlled eight delivery/outcome schedules. Native checkpoints preserve source-index result [7,8,15], immediate rejection while sibling pending, independent later successful sibling write without republishing. First rejection owner/index and both registered reactions held private not native raw evidence; malformed phase swaps/attachment/index/late publication abstract only. No portable implementation, arbitrary iterator/host, new runtime, or duplicate broad.

- Dynamic namespace defensive scoped terminal **1404/1405**, 532 files, 311.10s; identical historical authored-mock provenance case only. No rejected program start, corpus execution, or duplicate broad.
- Read-only Promise.all phase review against frozen `58772699`: source retains two exact private operands with distinct 7/8 results, receives object-free scalar observations indexed by source order. Require both per-index waiter attachments before any controlled provider settlement; first rejection makes entry terminal while a previously minted sibling provider ticket may still be held. Continue only on the original scope/machine and consume the single matching existing late receipt (no re-open/new authority); late success may write own provider cell or late rejection settle its own frame, neither resumes aggregate/entry or publishes. Preserve immutable earlier terminal snapshot and separate drained snapshot; reject replay/foreign/mutated receipts before effects and cover both rejection orders and reverse fulfillment. Native validates public controlled checkpoints, not private attachment IDs or exact microtask scheduling. Candidate not yet pinned at inspection; no code or runs.

- Exact Promise.all P `fdc22f8dc72c047eabb35fb0e243f15c1b3e533a` / RPC `79e86e529d777b68e9297b1e132d7e9fa79f4a05`, isolated `promise-all-audit.PlKEqd`, 9 named focused files from `promise-all-scoped-bun.log`: final pins Node/Bun **20/20** each no skips. Held fixture tree and both oracle files match `58772699` byte-for-byte. Typed/inert YAML exact bytes, eight full normalized paired held/midway/drained snapshots; first reject terminal coexists with single unchanged original sibling receipt, late peer outcome consumes it, own effects preserved, no repeat aggregate/entry publication. Immutable saved midway and journal/event prefixes verified, final queue empty, source-index ordered 7/8/15 on success. Foreign generation, wrong owner/site, and spent duplicate tickets denied unchanged; raw wrong reaction index and source/checked malformed binding controls deny separately. Exact old linear and immediate hashes still pass. No duplicate broad.

- Numeric literal-import replay evidence peer `f26e175bed9abdde2e9e24156bdd34a6a226d91f`, exact local Node v26.9.0/Bun1.3.4 **2/2** on scoped `structural-esm-dynamic-numeric-replay-oracle.test.mjs` after accounting for observed host difference (not equivalent conformance). Two fresh temp trees per exact cached/distinct fixture. Node cached [2,17,17,4]; Bun cached [2,17,4] missing second observed catch; both distinct [2,17,2,17,4] and latest4. Fixture unmodified, no workaround or causality inference about hidden engine state. Abstract independent expected protocol has two distinct waiter/site ordinals, one cached target record per run, fresh run reevaluates, no namespace bind; distinct-target rejection equal payload does not imply identity. No parametric admission/runtime changes or legacy duplication.
- Promise.all prepared scoped full terminal **1409/1410**, 534 files, 295.68s; only the historical authored mock provenance failure. No real Test262/duplicate broad.
- Offline normative inventory limited to existing tracked RPC/P/coverage ledger: general ESM-parity pin, Test262 intake metadata, prior modeled/observed cache notes, no local exact normative dynamic-import rejection law. Numeric replay hold stays evidence-only with recorded Node/Bun divergence; no spec-verification claim, network lookup, runtime change or workaround.
- Next benign request-order study: two already-supported scalar providers observe distinct markers; entry uses repeated literal imported aliases to one provider separated by another provider's request. Compare ordered distinct first-seen requests against raw once-only evaluation and exact alias cell ownership. Source-order foil moves the first request and keeps same scalar even as provider observation order changes. Keep existing closed acyclic static graph, no late requests or widened host authority; only author after exact scope agreed.

- Ordered request/cell provenance evidence peer `a4178442a8ae812257c881f2d60897a1c8583423`, exact scoped oracle Node/Bun **2/2** each. Three original typed/erased/YAML variants name/bare/name A,B,A; foil A,B,B same outward [2,3,12] but distinct b cell; reorder B,A,A [3,2,12]. Native strict emitted and exact annotation-erased fixtures. Independent original AST enumerates declaration occurrences and distinct first-seen requests, while separate held start/defining-cell witness (not native private evidence) catches duplicate evaluation, removed bare declaration, swapped order, wrong equal-valued owner. No production edit or duplicate broad.

- Exact ordered provenance RPC `32db965bff5fdf85f32ecd4d86619e311db9bf19` / P `fdc22f8d`, isolated `ordered-request-audit.OE1TOv`, held `a4178442` full fixtures/oracles cmp exact. Common five scoped files **11/11** on Node and Bun; the requested extra legacy `source-requests` under Bun independently reached its git prerequisite, unavailable in a git archive, so archive 11/12 overall vs V6 git-backed 12/12. Not a new semantic failure; no retry. Actual exact typed/erased/YAML bytes, normalized paired order/starts and owner cells, static or checked duplicate/invalid request controls; only evidence RPC files changed. No broad.
- Next mixed syntax alternative: retain exact interleaved same-scalar graph, replace bare middle dependency with an inline type-only import; versus whole declaration-level type-only plus a later explicit value alias from that provider. Both end with same alias bindings and values but their first runtime request site may differ, depending source order. Compare real pinned TS emit of empty request vs elision, independent AST first-surviving query order and paired provider starts. Keep closed acyclic scalar route, no generic types or namespace runtime changes.

- Passive alias held `2e6264aaba909a691594cbeed72cfc3bc587044b` on RPC `32db965b`; exact `structural-esm-passive-export-alias-oracle.test.mjs` Node/Bun **2/2**. Three strict typed and erased authored native all public [6]/6 plus exact inert YAML. Independent AST distinguishes import-local-export vs direct indirect reexport vs initialized barrel snapshot; held alias/direct provider:value and foil barrel:selected plus extra owned read. Wrong/unresolved local, extra unused specifier, and latent throw static-only original checker; never native. No production or broad run.

- Exact passive local export RPC `9aa145d6ca4ff653d22fe66286f3ee47443f1b23` / P `fdc22f8d` unchanged, isolated archive `passive-export-audit.Wb9tCS`, Node/Bun **13/13** each across seven exact scopes no skips. Fixtures and both oracles byte-identical hold `2e6264aa`. Original typed/erased alias and direct exact equal old /2 artifact bytes and actual paired provider:value ownership; /1 snapshot matches prior digest and adds barrel imported read then entry barrel:selected despite equal public6. Exact YAML blocks parse, /2 alias/direct still denied by existing scalar pilot and snapshot /1 passes byte parity. Wrong local/unused/latent and callable source rejected before effects, no broadened reader/runtime or duplicate broad.

- Passive prepared scoped full **1416/1417**, sole historical mock provenance, no duplicate broad.
- Combined verbatim request/order independent peer `ab0b65a21bc2e7b14570008c25907915382a4674` on passive exact RPC. Exact authored whole type import erased vs inline empty retained; same later named aliases and 12, native [2,3,12] vs [3,2,12]. Strict TS5.9.3 actual full six emitted texts plus independent original/emitted AST declaration slots and first-distinct order; held provider cells, same-public wrong-cell/order controls. Node/Bun **2/2** scoped oracle only. No production changes or portable convergence claim by peer.

### Independent combined verbatim request-order audit

- Exact rejected/accepted evidence audit: RPC `20c01ebee04bfb13a57790428c668dc93dd77ffc`, primitives unchanged `fdc22f8dc72c047eabb35fb0e243f15c1b3e533a`. A fresh pair of archives verified all four peer paths byte-for-byte against independent `ab0b65a21bc2e7b14570008c25907915382a4674`. Node and Bun each passed **12/12** across the same seven selected tests, with zero skips. No broad duplicate.
- Both strict original TS and actual pinned .mjs emission agree with typed-YAML checked bytes independently in each lane (whole `694d87c4…`, inline `cc520d85…`); candidate test authorizes only exact bytes for the MessagePort fixture. Normalized full neutral/socketless snapshots agree. Whole suppresses the first request, inline preserves a no-binding bare request; later mirror value alias coalesces without disappearing. Exact defining links unchanged, each module starts once; traces [2,3,12] vs [3,2,12] with equal scalar 12. Source type-name runtime use and checked counterfeit value import were rejected without execution; same-value switched-order witness was rejected. No production engine change.
- Next distinct evidence candidate: fixed duplicate explicit export names, even when both spellings resolve to the same immutable local, versus two distinct exported names aliasing one local. Keep source early-error/host parse-only and checked duplicate-row rejection separate from valid equal-owner aliases; no malformed guest execution. This is distinct from ambiguities discovered across star paths and intentional request coalescing; no new admission implied.

### Independent strict module binding audit

- Exact RPC `b31ce0c14eb256ba4c33001033a43dcd1a774e45` / primitives `154f8a93ff63e15055b9c84c3018049e9fd93532`, both held files byte-for-byte `0ee46478d6a6c86d6befdf55360d7d23c0fdc3ac`. Independent archives each passed **20/20** Node and Bun across the same eight named files, no skips. Broad log still streaming at observation, no duplicate.
- Narrow evidence for `eval`, `arguments`, `protected`: invalid top-level local declaration/import aliases ran via Node module syntax check only; compiler and manually changed canonical checked-byte roles denied independently without starting any invalid programs. External barrel labels retain all prior hashes, exact defining provider cell links and [6]; full normalized neutral/MessagePort snapshots agree. Separate actual neutral owned data key Get/Put positives show the three spellings are not globally banned. Decoder uses the narrow check in other module binding positions too (including functions/classes/namespaces), but the new dedicated negative controls evidence only scalar declarations and named import aliases, not complete strict grammar.
- Keep duplicate explicit exported names separate: same defining cell does not authorize two identical exported names. Candidate comparison should hold equal binding identity with distinct accepted external names; duplicate-name source should remain parse-only and checked duplicate labels should never enter runtime. This probes export-name uniqueness, not the local BindingIdentifier filter or cross-star same-cell coalescing.

### Strict module terminal and independent strict activation audit

- Exact module predecessor RPC `b31ce0c14eb256ba4c33001033a43dcd1a774e45` / primitives `154f8a93ff63e15055b9c84c3018049e9fd93532`: scoped terminal **1424/1425** across 542 files in 281.05 s; sole historical authored-mock provenance failure.
- Exact activation RPC `03c315cfecd5d9fcfea6b2419c3b2970673bad8d` / primitives `109180e0f362b47e66df6e42b82740cd8d33774b`. In independent immutable archives both peer files matched `42dfce60d38dde440db6916be4c9e50a65c634a1` byte-for-byte. Node and Bun each **30/30** on the same 12 selected files, no skips. Activation broad still streaming at observation; no duplicate run.
- Exact negative coordinates: `eval`/`arguments`/`protected` in simple callable formal, confined Record local, its readonly alias, and caught scalar binding. Node syntax-check only; original compiler and independently changed checked bytes denied all twelve without execution. `await`/`yield` and generic early-error coverage not claimed. Exact preexisting Record and leaf catch digests pinned unchanged. The legal same-spelling Record key lanes match on full normalized neutral/MessagePort snapshots; each actual Put proves provider/callee frame 1, alias with physical left allocation 1, same key and 4→6, public [6]. Valid keys also observed public-only in Node/Bun native.

### Strict activation terminal and independent legacy Method Reference stage 1

- Exact activation predecessor R `03c315cfecd5d9fcfea6b2419c3b2970673bad8d` / P `109180e0f362b47e66df6e42b82740cd8d33774b` scoped terminal **1428/1429** across 544 files (304.40 s), sole historical authored-mock provenance failure.
- Exact stage 1 P `3fe26219e66cd93a5f786d86e342a598a759bc90` / R `80aa30917b59a3798acd4bc86eb4f29932340025`; two peer files match `54e761e67a0613f7f659a80039aee1768cb89108` byte-for-byte. Independent exact archive **24/24** on Node and Bun across ten selected files including accessor and JSON reviver, no skips. No duplicate broad.
- Production extraction touches the legacy reusable lexical machine and factors preparation only; no linked candidate admission. Exact predecessor six aggregate hashes cover 11 serialized plans and 22 full before/after raw normalized episodes across ordinary, optional and super. Paired old fixtures reuse independent held order/Receiver checks; ordinary receiver x vs y (not proof of a separate descriptor owner), explicit super holder Base vs Derived and allocated vs replacement receiver, all distinct despite matching outward results. Optional skip, key/argument abrupt, grouped TypeError kept distinct. Initial explicit stage 2 source not yet frozen at observation.

### Legacy Method Reference stage 1 replacement terminal

- Exact P `3fe26219e66cd93a5f786d86e342a598a759bc90` / R `80aa30917b59a3798acd4bc86eb4f29932340025` replacement scoped log terminates **1432/1433** across 546 files in 296.25 s, only existing authored-mock provenance failure. Original disconnected stream has no footer and is not an independent terminal. No duplicate runs.
- Stage 2 independent peer remains `e3ee461c3cd10b1f8a0aa55945fc557e0b2ebf08`. Suggested distinct custody obligations over actual raw events: one owned setup/lookup on selected allocation before operand evaluation; exactly one positional argument with numeric scalar value 2 (Receiver lives in separate private invocation context, never as arg0 or arg1); child performs this.v on the selected same allocation; successful scalar return after matching once-only context close. Forge equal-output cases by swapping descriptor only, swapping Receiver only, moving Get after operand, injecting a receiver-shaped positional element, or reusing close/frame from other lane. Keep detached source/checked denial and native public checks separate; this checklist is not a universal proof.

### Independent linked own Method Reference stage 2 audit

- P `958b92fed985f050e871f7f29dd4e8f0ca113044` / R `e7659d35cf3ca6c99375819944b4e45f4be769db`, all three held paths match `e3ee461c3cd10b1f8a0aa55945fc557e0b2ebf08` byte-for-byte. Independent archive Node and Bun **29/29** each across 13 selected files, no skips; includes prior canonical/frame pins. No broad duplicate; scoped full streaming at audit.
- True erased JS, strict original TS and YAML converge on exact checked artifacts for both same-[6] source lanes. Full normalized raw neutral/socketless matches. The independently projected physical allocation and descriptor follow selected alias, Get before the operand, one numeric child positional operand with separately bound this, actual child own scalar Get and context close before scalar handoff. Equal-result descriptor/this/close and moved-Get forged evidence denied. Detached and malformed source/checked-byte variants were not started; native evidence concerns valid original public values only. No general method/object escape or host scope inferred.

### Linked ordinary Method terminal and independent optional Method audit

- Exact ordinary P `958b92fed985f050e871f7f29dd4e8f0ca113044` / R `e7659d35cf3ca6c99375819944b4e45f4be769db` scoped terminal **1436/1437** across 548 files (272.32 s), sole historical authored-mock provenance failure. No duplicate.
- Optional exact P `147a4fc6ff07b116892f565475f711ea0c956dd5` / R `c4f041ceb958c58a844dfa5fa55c7e22dd7fb141`, all three held paths identical to `79bd6475b9e232c1d48fa3843f94bc750c61600b`. Independent archives **34/34** Node and Bun, same 15 files, no skips; prior Method Reference canonical and complete frame digests included. No optional broad duplicate.
- Four actual neutral/socketless full normalized snapshots match strict/erased/YAML artifact routes. Cold null guard skips Reference/Get/helper/method, seen0 and fallback6; warm twins retain physical allocation and descriptor, helper activation2 writes seen1 and returns scalar2 before separately bound method this in frame3, close before publication [6]; Throw17 retains seen1 with no method activation/lease/close/this read/fallback/publication. Same-result swapped receiver and wrong guard/trace denied. Dormant missing method and malformed checked bytes rejected without execution.

### Optional Method terminal and independent linked setter hold

- Exact optional P `147a4fc6ff07b116892f565475f711ea0c956dd5` / R `c4f041ceb958c58a844dfa5fa55c7e22dd7fb141` scoped terminal **1440/1441**, sole historical authored-mock provenance failure; no duplicate.
- Frozen setter peer `c73630b7d32f93485be8c36d9e39863445e60f18`, independent Node/Bun 2/2 with strict emitted TS and erased native exact positive/controlled abrupt sources; inert YAML held, malformed missing accessor not executed. Main/foil return RHS 6, seen1; named alias owns left/right physical Ref and own backing-data Put in model. RHS throws17 after seen1 without any setter lookup. Held normal episode explicitly distinguishes setter normal-empty from assignment result 6, with lookup after RHS and no Get of accessor. Native public observations are not physical Receiver measurements. Candidate implementation not part of this hold.

### Independent linked own setter audit

- P `6f9c6e61395a11298eb45d21b79e446daa402bf6` / R `2c739d3f91deaea527ba7e894161a22b12bfdbd4`, three held paths byte-identical to `c73630b7d32f93485be8c36d9e39863445e60f18`. Independent immutable archive Node/Bun **34/34** each, same 16 files, no skips. No broad duplicate.
- All three exact TS/erased/YAML source lanes with full normalized neutral/socketless agreement. Actual Reference retained before RHS, no accessor Get, current setter descriptor lookup only after RHS completion; selected physical left/right receives child own data Put 4→6 via separate this. Setter completion is normal-empty and closes before caller reports the original assignment RHS 6. RHS language Throw17 retains seen1, skips setter lookup/frame/Put/completion/publication; invalid original/checked and forged raw evidence denied without running malformed programs. There is no descriptor-replacement experiment or generic accessor parity claim.

### Setter terminal and compound accessor independent hold

- Exact setters P `6f9c6e61395a11298eb45d21b79e446daa402bf6` / R `2c739d3f91deaea527ba7e894161a22b12bfdbd4` scoped terminal **1444/1445**, sole historical authored-mock provenance failure. No duplicate.
- Frozen compound peer `f2f7ecbb61a844369bdeaf179b6bb5e431e2d53a`, independent Node/Bun **2/2** native strict emitted and erased, inert YAML included. Main and foil [6] and seen2; abrupt retained seen2 and no observation. Held phases differentiate physical Receiver/site, empty getter operands, getter value4 and close before RHS, RHS increments seen and yields2 or throws17, sum6 and setter normal-empty only after successful RHS, resulting scalar6 separate from setter completion. Altered holder, premature/delayed and appended setter evidence rejected. Invalid missing accessor input never executed; no candidate artifact or physical holder claims from native public observations.

### Independent linked compound accessor audit

- P `7eca56f45133d35eac37dc7fee06aadb5c8a8271` / R `6dae61d0cb96ed1dce78dc73fdf67efc27e544ea`, three held paths identical to `f2f7ecbb61a844369bdeaf179b6bb5e431e2d53a`. Independent immutable Node/Bun **37/37** each, same 17 files, no skips. No duplicate broad.
- Actual raw normalized neutral/socketless snapshots match across exact TS/erased/YAML artifacts. One retained Reference; getter descriptor lookup at Get and setter descriptor lookup at Put after sum. Getter frame receives actual [] separately from the private this identity; getter closes before RHS. Warm lanes keep physical owner/receiver at both lookups and setter child data Put, normal-empty distinct from assignment scalar6; abrupt carries getter/helper writes (seen2) and no setter or publication. Forged ordering/receiver/arguments/empty completion rejected, source and wire negatives inert. No descriptor mutation or general accessor claim.

### Compound accessor terminal; iteration cell review boundary

- Exact compound P `7eca56f45133d35eac37dc7fee06aadb5c8a8271` / R `6dae61d0cb96ed1dce78dc73fdf67efc27e544ea` scoped terminal **1448/1449**, sole historical authored-mock provenance failure. No duplicate.
- Stage 1 independent hold `c630a425c48e9b7d921cc22fe13fc010fc997309` adds no inputs or runtime: six old let/var/equal exact normalized episodes and four private phase substitutions, Node/Bun 2/2. Old dedicated graph remains separate.
- Stage 2 review checklist (proposal only): prove relationship between static owner/loop/slot coordinate and each dynamic activation/iteration, rather than transporting a cell pointer or granting write authority from coordinate equality. Same-spelling shadow, other activation or parent owner, stale iteration, and post-teardown samples must not satisfy the same physical relation. Assert capture retention across cursor advance and check terminal/abrupt suffix against frozen observations; distinguish ordinal normalization from actual branded-cell identity. No authored fixtures until exact source and control shape are approved.

### Independent legacy per-iteration branded cell extraction audit

- Exact P `21ed28c7cd2953442754f7308ae0a2dd97190a79` / R `bb6419b07f5a885e42e579641208e368989ef9f7`, two held files match `c630a425c48e9b7d921cc22fe13fc010fc997309`. Independent immutable scoped Node/Bun **15/15** each over seven files (six root modules and one exact nested native file checked separately); no skips. Broad streaming, no duplicate, no Stage 2.
- Direct unit compares branded captured object identity: let clones one cursor cell and var retains the same object on advance. Three predecessor serialized plans and six complete raw frames pinned unchanged, let/var/equal across success/throw; frozen raw neutral/socketless includes capture and advance bindings. Equal public outputs cannot justify conflating the shared var target with distinct let captures. Old dedicated graph remains unchanged and separately tested; normalized raw roles are not direct heap pointer identities.

### Legacy iteration terminal and linked two-holder independent hold

- Exact Stage 1 P `21ed28c7cd2953442754f7308ae0a2dd97190a79` / R `bb6419b07f5a885e42e579641208e368989ef9f7` scoped terminal **1452/1453**, sole historical authored-mock provenance failure. No broad duplicate.
- Exact Stage 2 independent peer `2b1b204d2f946f9283d84769d1e8fd03ddfc22f4`, Node/Bun **2/2** with strict actual TS emit and erased originals, inert YAML held. Public let and var both [4]; on op(2) both Throw17 before second capture, no publish. Independent model distinguishes two retained let cell ordinals with reads0/1 versus shared var cell reading2/2; occupied holders/advance/exit/call order and no later calls after abrupt. Native public result does not attest branded object pointers. No candidate or invalid source run.

### Independent linked two-holder iteration audit

- Exact P `06aba673e7d5ca4547cb6eb39a377c136055c9eb` / R `4e1a34dac4cafd8574e67e954379c61136b17dac`, three held paths byte-identical to `2b1b204d2f946f9283d84769d1e8fd03ddfc22f4`. Independent exact focused archive **13/13** Node and Bun (six new/legacy/object-unit files), no skips. Wider 25/25 was implementer scoped, not this run. Scoped broad streaming, no duplicate.
- Raw neutral/socketless agrees on owner/frame/ordinal and bound cell reads: let ordinals distinct (0,1) and var retained (2,2), aligned equal scalar4; each abrupt path has first capture only, before second capture, no post-loop calls/projection. Branded unit direct object identity is separate from raw trace normalized role attestation.
- Next major read-only ESM question: asynchronous dependency rejection with fan-in and distinct pending sibling, rather than more loop variants. Compare a common already-owned dependency imported through two async routes against an independently failing same-reason twin; require one evaluation, exact origin + blocked dependents, existing sibling work can drain without entry publication, no new host effects. Inventory existing lexical vs parametric lanes before deciding whether this is new; use exact authored inert fixtures only after approval. If already covered, investigate separation of module evaluation promise from per-import waiters under the frozen rejection-replay disagreement, as evidence-only without normative claim.

### Linked iteration terminal; independently held dual-await diamond

- Exact linked iteration P `06aba673e7d5ca4547cb6eb39a377c136055c9eb` / R `4e1a34dac4cafd8574e67e954379c61136b17dac` scoped terminal **1456/1457**, sole historical authored-mock provenance fail. No duplicate.
- Evidence-only dual-await peer `4a04dcf58fae826eaf62068dffcda281560d1caf`; exact synchronous shared leaf and two distinct sibling TLA sites with unique pre-pulse markers. Native Node v26.9.0 all sixteen fresh AB/BA × first delivery a/b × outcomes schedules met both-held barrier and matched independent checkpoints: one leaf, first reject settles entry while other pending, subsequent original sibling fulfillment still emits its effect; no entry republish. Native Bun 1.3.4 reached only first declared sibling (prefix [1,2,3|4,6]) with no entry terminal within 150 ms bounded barrier in all sixteen. No deliveries after an unmet barrier, no workaround and no normative/scheduler causality inference. Node/Bun scoped tests each 2/2 certify the different observations, not equivalent native conformance. No portable implementation or unexpected source execution.

### Independent portable dual-await diamond audit

- P `064c7f14b1563319ae94a60f2156e513bf310d3f` / R `92281497dc9ed6e0263bbfee6b4db36545c9aa83`, three held paths byte-for-byte `4a04dcf58fae826eaf62068dffcda281560d1caf`. Independent exact archive **17/17** Node and Bun, same eight files, no skips or duplicate broad. Primitive delta is bounded graph/profile admission only, not a DFS/queue/scheduler algorithm rewrite.
- All 16 portable cases in each harness: full normalized neutral/socketless snapshots; leaf evaluates once, both held parents have distinct owner/site ticket; exact first rejected origin sticks with the other still pending and owned, later existing sibling can drain without a second publication. Independent original AST emitter checks canonical paths; malformed source/checked controls inert. Harness pass does not imply Bun native timing agreement: independent native Node meets both-held; native Bun fails the bounded both-held barrier before any delivery as recorded above.

### Dual-held module terminal and next read-only consolidation candidate

- Exact P `064c7f14b1563319ae94a60f2156e513bf310d3f` / R `92281497dc9ed6e0263bbfee6b4db36545c9aa83` dual diamond terminal **1460/1461** across 560 files (324.40 s), sole historical authored-mock provenance failure. No new suite.
- Proposed future consolidation: iterator/generator ownership at close. Start from frozen `iterator-binding-composition.test.mjs` (binding default and completion precedence), `structural-generator-iterator-close.test.mjs` (done:false without implicit draining; abrupt cleanup prevents later next/publication), and `structural-async-generator-return.test.mjs` (queued request identity and cleanup yields carrying retained Return). Join only ordered owner/request/selected completion/cutoff obligations that are observable in each exact profile. Keep consumer IteratorClose vs explicit generator return as distinct role adapters, especially accepted done:false versus returned yield and later next. Same outward payload cannot replace a pending completion or authorize another close/request; forgery set would include duplicate close, prematurely discarded retained return, delivery at wrong request, and publication after abrupt. Read-only plan; no new sources/edits/tests.

### Independent terminal-custody correspondence audit

- Exact R `80ab0c3d9b9bc27a6cab0fcb06850d46dad8d4c8` / P unchanged `064c7f14b1563319ae94a60f2156e513bf310d3f`; both independent model files identical to `aa179d5023a23a5af3a95bfef1fec58f9819ff23`. Independent archives Node and Bun **12/12** across the same six files, no skips. No broad duplicate or production delta.
- All 24 frozen portable cases pass actual full normalized pairing plus finite role projections. Promise.all checks source indices and one aggregate resume; module diamond checks one leaf and no entry start on reject, not caller-resume. Shared invariants sticky first origin despite equal reason17, original sibling remains eligible to drain, no second publication. Native Node/Bun divergence separate: portable pair is not a claim about native scheduler or spec.
- Next independent iterator/generator close model plan (no implementation): maintain distinct consumer-close request, explicit generator return request and subsequent next request roles. Log pending Completion, own request/job/receiver, close-body outcome, selected completion, and cutoff/publication. Separate (a) original Throw vs cleanup throw precedence in iterator binding, (b) accepted done:false close result with no implicit draining, (c) explicit async-return cleanup yield whose prior Return remains until the later next. Test duplicate/foreign request, prematurely discarded pending Return, reordered resume, and equal value/wrong kind. Freeze exact existing fixture list and raw observables with implementer before authoring.

### Independent iterator completion custody audit

- Exact RPC `60d988d4` / P unchanged `064c7f14b1563319ae94a60f2156e513bf310d3f`; both held files match `2d2c2f6e5901866e883423237bab10c8059f04ce` byte-for-byte. Independent Node/Bun **10/10** across the same four archived files, no skips, no broad.
- **37 paired cases**, 30 binding (same scalar reason, separate next/default/return origin and close count), three sync generator consumer cases (accepted done:false leaves frame suspended, authored later next resumes retained return, first-next and portable-only cleanup throw separate), four explicit async request cases (request 2 owns cleanup and 3 its later settlement; authored and injected 6 differ; rejected cleanup overrides). Evidence-only, no changed runtime/wire/authority and no broader completion proof.

### Independent parked owned delegate Throw audit

- Exact P `8bdf4207b21a62c8e667db81c2b280d7b490eb06` / R `e02cd9e3536b19273b43c94ff7d7d93acfdec9a0`. Both held files match `e7150ac94534aacf8865ae14eb003f340174a00d` byte-for-byte. Independent immutable archives Node/Bun **23/23** each across same eight files, no skips; no broad duplicate.
- Existing source/plan path and old ordinary interface exercised unchanged. Exact native public and normalized portable pair distinguish child handle and parked pending injected Return9, overriding Throw17 on same child, no delegated result binding/tail, next own undefined/done:true; normal foil resumes 9 and outer tail returns10. Wrong phase/owner/payload, generic throw route, repeated throw and out-of-profile bytes fail without effects, no invalid guest execution. New parked route is narrow evidence only, not general yield-star/catch authority.

### Parked delegate terminal and owned traversal peer

- Exact delegate P `8bdf4207b21a62c8e667db81c2b280d7b490eb06` / R `e02cd9e3536b19273b43c94ff7d7d93acfdec9a0` scoped terminal **1467/1468** across 565 files (318.23 s), only existing authored-mock provenance failure; no duplicate.
- Independent pure traversal peer `e6a9f3ff3718c6e6f1a9ed8c49d4f88ab23a00a5`, Node/Bun **2/2**. Frozen Entries key snapshot, current read/get/deleted/hidden/Symbol dispositions, getter mutation and result; frozen Rest all six model episodes including exclusion-before-descriptor/Get/data define, no allocation on default throw, copied value before later source write. Values explicitly outside the joined relation and left unchanged. No new spread path. Separate spread native evidence `12b8f6ecea99d0c02a4f5ad350e0c04d62560f6f` remains native public plus abstract model only.

### Independent own-snapshot extraction audit

- P `ccccf8985b47d19c571ec8d069911001c9083270` / R `1afbaa42236619a1ed0209cfe0b96d8bc595db42`: both held paths byte-identical to `e6a9f3ff3718c6e6f1a9ed8c49d4f88ab23a00a5`. Independent immutable scoped archives **10/10** Node and Bun each, same six files, no skips; no broad run.
- Active common worktable is one key snapshot, role eligibility before live descriptor, Get once and define only on normal; adapters retain Entries symbol filter/pairs and Rest exclusion/fresh definitions. Exact old pre/post artifact/frame pins plus direct callback sequencing controls. Values independent evaluator out of shared path; no admitted spread or new authority. Separate native spread evidence remains independent.

### Own-snapshot terminal and independent exact live-spread audit

- Extraction P `ccccf898` / R `1afbaa42` scoped terminal **1470/1471** across 567 (311.20 s), sole historical authored-mock provenance failure.
- Exact live spread R `ec199d22d63c395c4135bcab063a709d6a8f2f6d` / unchanged P `ccccf898`, three held paths identical to `12b8f6ecea99d0c02a4f5ad350e0c04d62560f6f`. Independent immutable Node **9/9** over six compatible files; Bun **30/30** over seven including legacy `portable-accessor.test.mjs`, which uses Bun-only imports and is deliberately excluded from Node (implementer's combined Node run lists this loader mismatch). No skips in compatible scopes or broad duplicate.
- Actual exact typed emit and artifact pin, raw neutral/socketless identity, source/getter Receiver0 and new target1 separate in spread; data defines only 2/z/gate/Symbol; Entries same source snapshot but no target. Deleted/late-added/hidden not copied, one getter, no accessor Set. Malformed source/plan rejected before execution. Primitive unchanged, native public evidence is separate from portable private source/target and descriptor traces.

### Live spread terminal and native private brand hold

- Exact live spread R `ec199d22d63c395c4135bcab063a709d6a8f2f6d` / P `ccccf898` scoped terminal **1473/1474** across 569 files (360.36 s), sole historical authored-mock provenance failure. No duplicate.
- Independent evidence-only `82a59f3842e5dd902ecfb642f459a2ba28758638` with exact typed original, strict TS5.9.3 native ES2022 emitted bytes `5827f69fb08029287863567ea7bb372d0503d73f019faf49caf5260436cfa46a`, and actual emitted/annotation-erased public matrix Node and Bun **2/2**. Same private spelling has separate Base and Derived declaration roles; one derived receiver bears both, plain twin with public v and '#v' bears neither. Only three authored local receivers, no private Get or portable admission. Native booleans do not attest interpreter pointers; model rejects wrong declaration/receiver/added private Get.

### Independent confined private brand capsule audit

- Exact R `239ff28bfa67e357bb5dfa7a8767b7b532f1d6e3` / P `ccccf898`; all four held files byte-identical to `82a59f3842e5dd902ecfb642f459a2ba28758638`. Independent archived **4/4** on Node/Bun each across two exact named files, no skips or broad duplicate.
- Canonical no-payload artifact admits exactly the fixed three owned receiver roles; actual heap uses different branded tokens for Base/Derived and shared derived physical identity, public '#v' only in twin/opt-in probe heap. No private read or Throw in the six successful boolean probes; initial private install/write not membership effects. Generic heap still rejects the public hash key and runtime accepts no caller-supplied receiver/name/token. Native emitted public matrix separate from portable raw ownership. No general private-grammar or production authority claim.

### Confined brand terminal and native construction-target hold

- Exact brand R `239ff28bfa67e357bb5dfa7a8767b7b532f1d6e3` / P `ccccf898` scoped terminal **1477/1478**, sole historical authored-mock provenance. No broad duplicate.
- Native-only exact `1c1d286b9401052ae8da15e1f888ca34dc3d4a6b` with strict TS5.9.3 ES2022 emission digest `b82f5dc77656c586888be68bf462145cac149542d5fbbd5e8afa7893bca0294d`. Node/Bun2/2 on strict emitted and directly erased exact sources: direct [1,0]/6, derived [2,3,1]/6, replacement [2,3,0]/6. Model roles distinguish executing constructor, new.target propagation and ultimately selected receiver; native only asserts traces/public scalar. Future narrower /6 source/checked scope remains distinct, not inferred from these three lanes.

### Independent exact derived new.target /6 audit

- P `ec73592bb7e4f1d2dda7bd811680ac081e3cb12b` / R `cf22569312c8cedea08659261384e26e74021342`; all four held paths byte-identical to `2256c825c5d0bf746fbdc166f3d1e08b54d12d8e`. Independent Node/Bun **15/15** across same eight scoped archive files, no skips or duplicate broad.
- Exact original strict ES2022 emission plus actual neutral/socketless distinct constructor and carried identity. Base executes for First/Twin targets and observes before receiver choice. Derived observes after bind and field write on actual selected receiver, including returned replacement; same [2,3,5]/5 cannot transfer identity. Abrupt [2]/17 has no derived probe, malformed source/checked versions inert. Native-only direct new.target hold is separate, no direct /6 or arbitrary newTarget/Reflect claim.

### Derived construction-target terminal and native Find hold

- Exact P `ec73592bb7e4f1d2dda7bd811680ac081e3cb12b` / R `cf22569312c8cedea08659261384e26e74021342` scoped terminal **1482/1483**, sole historical authored-mock provenance failure. No duplicate.
- Native-only Find peer `e4370316d6c1be169e296802d66a1e2acebc4ed4` exact hole, own-undefined and controlled abrupt, strict TS5.9.3 emit and annotation-erased Node/Bun **2/2**. Both normal [0]/seen11, abrupt Throw17/no publication/seen11. Held phase differentiates source presence with same undefined predicate operand and enforces no visit at index2; native public effects are not a private visit journal. Await exact portable pin separately.

### Independent exact linked Array.find audit

- P `2ff4747e4dd4510a11abbf65635f3ff5466a6f30` / R `e22c6510ef9f467cbf6534aaf0cd01f1231eeb39`: all three held paths identical to `e4370316d6c1be169e296802d66a1e2acebc4ed4`. Independent exact archive **25/25** Node and Bun same 14 files no skips with scoped YAML environment set; first invocation missing YAML was setup-incomplete (five predecessor skips/errors), not semantic. No broad duplicate.
- Exact original TS/erased candidate and full normalized raw neutral/socketless; index 1 absent versus own Undefined while both pass the same value to the predicate. No index 2 visit, no result allocation, abrupt no fallback/publication; held public evidence independently preserves seen11. Wrong callback and checked malformed control remained inert.

### Exact Find terminal and independent indexed policy hold

- Exact Find P `2ff4747e4dd4510a11abbf65635f3ff5466a6f30` / R `e22c6510ef9f467cbf6534aaf0cd01f1231eeb39` scoped terminal **1485/1486**, sole historical authored-mock provenance failure. No duplicate.
- Independent pure policy `ed2fb93b05b98ef1c701327777eebe2b064c484d`, Node/Bun **2/2**, 21 old model episodes: dense/sparse Map source-index destination and hole skip, Filter compact fresh, Reduce seeded accumulator and no destination, Find visits same hole with undefined but no allocation and match/throw cutoff. Four altered policy witness checks; prior normalized exact role check remains prerequisite. No production, source or actual adapter claims here.

### Independent five-role indexed traversal correspondence audit

- Exact R `62b0558322493ea21d3a16b603de8c5ee7534784` / P unchanged `2ff4747e`; two held files byte-identical to `ed2fb93b05b98ef1c701327777eebe2b064c484d`. Independent immutable archive **27/27** Node and Bun same 15 scoped files, no skips, no broad.
- Existing actual paired endpoint/projector checks additionally apply independent policy for dense/sparse Map, Filter, Reduce and Find. Scalar parity does not equate sparse Map skipping a hole with Find visiting absent undefined and stopping; compact destination versus ordered result array or no allocation remains distinct. Preserved source/artifact pins and added exact Find pins, no runtime, admission, authority or general host-equivalence claim.

### Independent exact Promise.finally capsule audit

- P `d011877db90f7b95f757cabf5236137584d98080` / R `aa4a5c5de49a017820b7349c262f262c263ec1fe`: all three held paths identical to `4a4eaedc0f596584bcd07147b96dd2af976ae7cd`. Independent exact Node/Bun **21/21** each same eight archive files no skips, no broad duplicate.
- Strict original, frozen actual emitter and annotation erasure produce same narrowly checked private capsule for one authored callback/two fixed pulses, not generic linked Promise grammar or arbitrary thenables. Actual neutral/socketless full normalized snapshots distinguish original outcome holding, one cleanup invocation, separate owned adoption, downstream only after selection, and same reason17 with distinct original/cleanup origin. Native public checkpoints remain separate and not native job count proof. No new runtime registration or host authority asserted.

### Finally broad terminal; independent source/role obligation hold

- Exact Finally P `d011877db90f7b95f757cabf5236137584d98080` / R `aa4a5c5de49a017820b7349c262f262c263ec1fe` scoped terminal **1490/1491**, sole historical authored-mock provenance failure. No duplicate.
- Pure source-role peer `d2d48eea4aab9be0e11392a2da2f8b134b90a393` covers eleven prior finite coordinates (/6 target four, Find three, Finally four) and six altered witness controls, Node/Bun **2/2**. Static obligations separate from expected normalized observations, not an actual snapshot extraction or general proof. Waiting exact bridge pin before scoped audit.

### Independent source, checked plan and observed role audit

- Exact R `e710aede87db90b38e1bbcab4bad99789573b327` / P unchanged `d011877d`; both held files identical to `d2d48eea4aab9be0e11392a2da2f8b134b90a393`. Independent Node/Bun **11/11** same seven archive files, no skips/broad. Separate source and decoded obligations checked against independent frozen expectations and actual neutral/socketless observed role projections; bounded eleven lanes and intentional mismatch controls. No runtime delta or general refinement claim.
- Higher-leverage next offline obligation: independently exhaustive typed transition-prefix checker in preinstalled std-only Rust for two-gate finally (role-tagged receipts, replay/foreign/out-of-order no state changes, legal delivery never publishes before cleanup selection, once-only sticky downstream). Enumerate short schedules and prove/check inductive invariants over explicitly finite states; map only observed raw quiescent checkpoints from existing four routes; keep native jobs and general refinement outside proof statement. Reuse existing Rust direct toolchain only, no installs or new dynamic code. Proposal, not executed.

### Independent bounded DAG Rust audit

- Exact R `652f25623e99ce87df104d2a726c95e55450210a` / P unchanged `d011877db90f7b95f757cabf5236137584d98080`, two JS peer files byte-identical to `ef2ded8647699ceded3ae1c91addf3b2daf8f024`. Independent immutable Node/Bun **3/3** across same two files, no skips; installed rustc 1.92.0 std-only, no download, no broad.
- Full sorted Rust/independent JS abstract transcripts agree for **2586** maximal histories, 6240 repeated-in-history checkpoints and 248 repeated-in-history terminal-before-drain occurrences across 148 ordered DAGs/1001 hold assignments. Rust summary's prefix traversal counts **4047** checkpoints, **3046** edges, **37178** denied coordinates, **124** early terminal prefixes, separate from repeated-in-history counts. Five altered classes checked; finite labeled 1–4 DAG/no root hold/max two controlled owners only. No guest execution, actual paired adapter/refinement, proof kernel or runtime changes.

### Independent exact admitted /1 DAG bridge audit

- Exact R `11418ceb592e1726e7eeb6c1bdf1c9624343e196` / P `d011877db90f7b95f757cabf5236137584d98080`. Independent Node/Bun **4/4** each across same three archived scopes (Rust cross-check, held reference, actual bridge), no skips/broad.
- Exact authored deterministic numeric fixture template and independent module emission plus source and checked-reader agreement for **47** eligible graph/hold configurations, pinned cohort digest `fe0f75dfa048e555d92b9bdf725941d744f34be3477c372a195ecc18fdfc3f6a`. Zero denials within selected cohort; **954** abstract configurations excluded by fixture cohort before source/decoder, untested rather than rejected. **144** complete histories and **366** checkpoints per paired endpoint; raw checks cover module starts/cells/reads and ordered owned deliveries, actual rejection origin publication, and same17 forged origin denial. Explicitly not full /1 coverage/refinement, native parity, or general proof.

### Independent abstract SCC audit and narrow actual study candidate

- Exact R `288aaf7f24e9092a11a50a75686419a7116a27be` / P unchanged `d011877d`; both independent Kosaraju JS peer files byte-identical to `2e66f0fd0bb7d06ccf0eac3ae4c994f2442b71c6`. Independent immutable Node/Bun **4/4** each, same two files; installed std-only Rust 1.92.0, no skips/downloads or broad.
- Cross-language exact abstract histories agree for 581 shapes / 1743 histories / 10210 operation checkpoints, with 1162 commits/precommit boundaries, 798 external waits with direct body-settled dependency, and 581 held rejections. Chordless one SCC only, optional single held first DFS-postorder SCC member, no guest/admission/refinement proof. Old actual endpoints have not been checked by this transcript.
- Proposed actual least-overlap baseline: existing accepted `structural-esm-async-scc-fixtures` base, side-first, side-last only, both hold deliveries, keeping ordered acyclic side placement. Omit existing source-throw (outside abstract domain), dual-held, and TDZ attribution (nested own throw, outside model). Compare stable exposed checkpoints and prove event visibility before mapping intermediate precommit; explicitly mark abstract body-settled-within-component checkpoints not separately exposed by actual if applicable. No code or extra fixtures in this audit.

### Independent exact admitted /1 SCC bridge audit

- R `80a24f9f97f542b91d1a0b935f6375a8605ed730` / P unchanged `d011877db90f7b95f757cabf5236137584d98080`. Independent Node/Bun **5/5** each, same three immutable archived scopes, no skips/broad.
- Selected fixed original templates: **46** source/checked cohort, all agree with independent emission and admit; **1116** explicitly outside before intake, not denied. **69** histories and **115** stable exposed checkpoints each against raw paired snapshots, pinned digest `5b0977dbba4bfaa9bc9a2cb5231444c9d652b5b299124299db51c3bc77dcc018`. External importer observed after component commit; forged early importer start rejected. Model-only precommit states not represented as exposed runtime frames. No full /1, general SCC or native equivalence claim.

### Independent tagged-template private cache audit

- Exact P `5ff2828ea602d68dcd99adc16509a2737248cc13` / R `1a9371fd28d3ab34f93937a41b36602ef9aed158`; three held paths byte-identical to `e569397e7401a7502dc87dc16be78e7c3f19a9f3`. Independent scoped Node/Bun **3/3** same two archived files, no skips; no broad.
- Exact source/emit/erased narrow capsule only. Two actual lexical token keys drive real object equality and separate frozen cooked/raw pair cache, with immutable nonenumerable own raw property. Repeated same realm reuses objects; separate freshly opened realm does not. Prior tag comparator resets independently. Wire neutral/socketless scalar phases only; altered role/raw ordering denied, no generic Call/evaluation/registration or user template object surface.

### Tagged-template terminal and independent native late-lock hold

- Exact tagged P `5ff2828ea602d68dcd99adc16509a2737248cc13` / R `1a9371fd28d3ab34f93937a41b36602ef9aed158` scoped terminal **1504/1505**, sole historical authored-mock provenance. No duplicate.
- Native late-lock peer `a1c5eae9d5c39d98afbe396525ebb4bd539f91e0` Node/Bun **2/2**. Failed shrink partially deletes indices3 and2 while blocked at 1 and restores length2; observable lock policy distinguishes growth, not existing index update. Native establishes final descriptors and presence, not internal deletion schedule. Independent held descending phase and wrong-order/persistence controls await exact actual owned heap adapter to attest identity/growth/descriptor behavior. No runtime/admission claim here.

### Independent exact late-lock ArraySetLength audit

- Exact R `1431fa5d25c2fa0077594cebc426237a98e474ff` / P unchanged `5ff2828e`, three held paths byte-for-byte `a1c5eae9d5c39d98afbe396525ebb4bd539f91e0`. Independent immutable scoped Node/Bun **3/3** each same two files, no skips/broad.
- Exact fixed checked /4 uses existing owned heap and same allocation through nonconfigurable obstruction, shrink refusal/partial deletion, length2 descriptor restored, existing index update, and distinct growth success/refusal by lock. Actual paired snapshots capture post-shrink deletion state and physical identity; **no raw per-index deletion-attempt order**. Descending [3,2] then obstructed1 is independent reducer/model evidence, not established by native or portable raw snapshots. No generic descriptor admission.

### Late-lock terminal and independent Assign/Spread audit

- Late-lock R `1431fa5d25c2fa0077594cebc426237a98e474ff` / P `5ff2828e` broad terminal **1507/1508** across 590 (393.21s), sole historical authored-mock provenance failure.
- Exact Assign/Spread R `b23ad366088ff6bbda8192ff3623b047688e63e5` / unchanged P `5ff2828e`, three held paths byte-identical to `e2cef8cc06509550f165082003f2d879a6b64076`. Independent scoped Node **6/6** in four compatible files and Bun **27/27** in same four plus Bun-specific legacy portable-accessor; no skips or broad duplicate.
- Exact authored source/private plan and actual paired raw own visitation: assign Set to existing target, invokes setter with target Receiver and scalar 6 separately; abrupt retains earlier a and seen writes without evaluating trailing c getter, unlike normal. Spread fresh own data b on new destination without original setter. Same successful public 18 is not phase equivalence; native public observations separate from private actual. No generic Object.assign admission, new host authority or rollback promise.

### Assign terminal and independent traversal custody audit

- Exact Assign R `b23ad366088ff6bbda8192ff3623b047688e63e5` / P `5ff2828e` scoped terminal **1510/1511** 592 files (397.62 s), sole historical authored-mock provenance. No duplicate.
- Traversal evidence R `4fcc1fe0e05b933434c84a5e4d484ab17a698b17` / same P, both held files identical to `a47145e7d6ded63e77f41ae00f782275eaa075ba`. Independent archive **3/3** Node and Bun each across exact two named files, no skips/broad. Nine actual paired role projections over prior pins distinguish initial absent index from live deleted own key, sparse Map skip from Find undefined visit, and existing-target Set/abrupt cutoff from fresh own-data Define. No inferred destination ownership from public result and no runtime/admission change.

### Independent abstract protected activation audit

- Exact R `e7b6def8ff83d41a9523d5ea35815a96e510d890` / P unchanged `5ff2828ea602d68dcd99adc16509a2737248cc13`; two JS held files byte-identical to `ffc934da25a175a652aa531bbfc83520726d8f7f`. Independent immutable scoped Node/Bun **3/3** each same two files, no skips/downloads/broad.
- Existing offline Rust small-step and JS closed-form agree verbatim **80 histories / 760 frames**: shadow mask, install contingent on successful initializer, separate lease release before catch/cleanup, guest Throw catch eligibility and Normal preservation vs abrupt override, exact origin despite equal scalar. Abstract bounded role relation only; not an actual raw runtime bridge, host errors or full static admission proof.

### Independent protected activation actual bridge audit

- Exact R `2bb882d5b67ce79e5396089e7cacda83bb3a6c77` / P unchanged `5ff2828e`. Independent actual-only scoped Node/Bun **1/1** each, no skips on correctly configured YAML invocation; no broad. Six existing strict TS, authored erasure, and exact YAML artifacts converge to pinned bytes. Neutral/socketless normalized snapshots and observable role projection preserve region-local install/release and selected origin; forged flipped release and equal-value wrong origin rejected. No inference of model-only intermediate phases, host throws or full abstract 80-case enrollment.
- Proposed next source→plan boundary: an independently generated alpha-renaming and module-alias invariance check for the exact existing linked active/retained capture subset. Distinguish reusable lexical spelling from resolved owner/frame/slot identity in both independent AST binder and checked-plan decoder; preserve actual capture role, reject equal-value same-spelling foreign slot controls before execution. Freeze source grammar and exclusions before running. This would test compiler binding preservation at more than one hand-picked spelling, not prove arbitrary parsing or scope.

### Independent exact TS auto-accessor capsule audit

- R `c108542e271166ad32892558cb579fb950986f43` / P unchanged `5ff2828e`; three held paths byte-identical to `a69345e6678b49a79ae2520b6d72add963314672`. Independent archived **5/5** on Node and Bun each across same three precise incumbent/new files, no skips/broad. V6 wider configured Bun legacy suite distinct.
- Only two frozen actual TS5.9.3 ES2022 emitted texts recognized, exact private carrier. Real shared owned prototype holder/actual two Receiver allocations and branded per-receiver private backing, separate initializer/read and setter writes; ordinary own enumerable writable data foil invokes no accessor. Full scalar/ownership phase pairing over exact bytes, no callable/object/ambient receiver export or widening general class grammar. Exact native emits/outward descriptor matrix are separate evidence, not private pointer observations.

### Auto-accessor terminal and finite source alpha hold

- Exact auto-accessor R `c108542e271166ad32892558cb579fb950986f43` / P `5ff2828e` scoped terminal **1520/1521**, sole historical authored-mock provenance failure. No duplicate.
- Independent finite alpha peer `e764d6f762bcee9ad53838935e48aac1efb8177e` Node/Bun **2/2** (pure expected relation): 512 occurrence choices, 320 duplicate, 48 legal parameter captures instead of intended owner, 144 retained outer captures (72 per owner). Eighteen shadow cases: nine module-live, six outer-bound, three nearest-inner initializer TDZ. A legal changed binding is not a language diagnostic; `admitted` in this model means TypeScript only, not portable compile or execute. No generated source ran. Preliminary exact role-path example peer `fa768215be6af0beb704c3f99625baacc1a3d652` separate. Await actual static Checker/portable classification pin.

### Independent exact finite alpha source audit

- R `7311dd052ac9b33d8ea72500dccbabe55124dacf` / unchanged P `5ff2828e`; both held files identical to `e764d6f762bcee9ad53838935e48aac1efb8177e`. Independent scoped Node/Bun **3/3** in the same two immutable archive files, no skips/broad.
- 530 typed plus 530 annotation-erased memory-only source inputs checked by TS5.9.3, no generated evaluation or emits. Strict duplicate 320, legal changed capture 48 and preserved capture 144; nine global/six outer/three inner TDZ shadow role results. Separately old portable lowerer admits **51/207** strict-valid configurations with typed/erased same plan bytes within each, and refuses remaining 156 under existing shape. Includes 102 source-binding-preserving yet unsupported configurations; no claim of same bytes across renamings. No lowerer/runtime changes or new approval.

### Independent exact source-only alpha-normalization correspondence audit

- R `80a9e78a3936072dc8c4ec528129ab735aa0894b` / P unchanged `5ff2828e`; both held files identical to `5f9bfefd8ef95ac594677693ec7ee44419dd12d9`. Independent scoped Node/Bun **6/6** each four immutable files (five tests in three alpha files plus exact normalization test run with checked decoder configured), no skips/broad.
- All 96 still-denied capture-preserving originals map to admitted representatives by only child parameter and bound use; 48 unselected scalar and 48 enclosing arrow collisions. Checker validates binding coordinates then original compiler still refuses original and independent checked reader verifies representative. Changed selected capture, duplicates and protected geometry not covered. No generated code executed and no production normalization.
- Proposed implementation can remain compile-time source-only if exact existing restricted shape is proven first, three outer bindings distinct, selected capture and child parameter independently resolved and distinct, rename only exact formal+bound RHS occurrence to fresh reserved name, reject ambiguity rather than change role, no runtime Checker/evaluator or authority. Reuse existing decoder and demand exact normalized canonical artifacts; these tests support the finite rationale, not automatic permission or general alpha equivalence.

### Independent exact readonly alpha compiler audit

- R `36b6dccafa0101ac92f7dd06a604d4f9b938ffc2` / P unchanged `5ff2828e`, independent immutable focused archives Node/Bun **6/6** each same four proof/source files, no skips/broad.
- Evidence-only predecessor refused 96 originals and admitted representatives; this exact source-only change now admits those 96 closed readonly originals (48 unselected scalar/48 enclosing arrow collisions), normalizing only verified child formal + sole bound RHS role to `$alphaDelta`. Each strict typed/erased pair agrees and the checked decoder preserves original selected owner. Existing accepted main/foil digests remain unchanged. Equal-valued structurally valid rival plan rejected by correspondence, not necessarily by generic decoder. Duplicates, changed selected binding, outside names/geometry and six protected variants remain outside. No runtime or decoder change, no generated execution or Checker dependency at runtime.

### Alpha terminal and independent synchronous disposal evidence audit

- Exact alpha R `36b6dccafa0101ac92f7dd06a604d4f9b938ffc2` / P `5ff2828e` scoped terminal **1526/1527** across 603 files (410.41s), sole historical authored-mock provenance failure. No duplicate.
- Exact disposal R `40289c0e575ced06cd37417b59180c06448e8c01` / same P; both held files byte-identical to `81390fb537ee04522d179d590164c6184b3fb6a7`. Independent archived Node/Bun **4/4** each same two files, no skips/broad. Rust vs JS exact abstract **14/160**, separate **10** native reachable coordinates using old authored fixture with strict pinned ESNext and ES2022 TypeScript emit. Native exposes observable reason strings, not abstract scalar/private stack rows. No source intake, runtime, emitted helper interpretation or async approval.

### Namespace exotic descriptor: native law and portable live-cell anchors

- R `38a652ce7aea59ed831992d1bc6204b6b1365058` / unchanged P `5ff2828ea602d68dcd99adc16509a2737248cc13`; all four held files identical to `937901fb72f4ff1b5e14ee008f3e2f2334dfbb64`. Independent archived Node/Bun **3/3** each across two exact files, no skips or broad.
- Authored native Node/Bun directly observe descriptor [4,true,true,false] then [6,true,true,false], SameValue Set false, SameValue Define true, stale Define false, saved descriptor value4 and subsequent read6. Only the provider bump writes. Separately the frozen shared-namespace portable lane pairs neutral/socketless events and terminal, common checked namespace membership identity, same defining `./left.mjs:value` read4/read6 and one provider write. A same-public direct-namespace foil fails shared membership and a forged post-write defining cell fails correspondence. The joined evidence covers live-cell anchors only: no portable Reflect, descriptor engine, new admission or production change.

### Exact cyclic var readiness /7

- R `f5820559d61a47c33311d59d274da7d96f51574a` / P `21b39c80aaf7760603ed6890a16399e08005802f`; peer `9856ae180594f210bfc33131f5f7101a4c2bd33c` eleven held files exact. Independent archived Node/Bun **12/12** each across six scopes, no skips/broad.
- Checked owned `entry:live` is actually present in the scalar lexical Map with value JS undefined before evaluation in the var lane; lexical absence yields TDZ before the guarded operand may compare undefined. Transport projection alone uses the ready-undefined tag; paired actual events and held phase preserve tail call / peer consumer / entry defining cell and later source initializer. Three eligible native lanes agree: [1,0,1,4]/4 ready var; [1]/ReferenceError early lexical, with tail origin; [1,1,4]/4 deferred lexical. Wrong role, downgrade and dormant readiness rejected at decode, wrong guard at source; old SCC artifact hashes frozen. No general var/undefined surface.

### Cyclic var /7 terminal and independent bound function peer

- Exact SCC readiness R `f5820559d61a47c33311d59d274da7d96f51574a` / P `21b39c80aaf7760603ed6890a16399e08005802f` scoped broad **1536/1537** across 609 files (518.68s), sole historical authored-mock provenance classifier failure. No duplicate run.
- Native-only bound Call/Construct held peer `adad7a45c881762fa3b4de4085b67f4ff7f5f227`, independent Node/Bun **2/2** each. Both native dispatches receive [4,2]; ordinary Call uses the captured receiver and absent new.target, Construct uses a distinct genuine Target instance and substitutes Target as new.target, ignores the target's primitive return, and does not write the reset captured receiver. Abstract role transcript separately falsifies receiver/target/reorder/return selection; no portable bind or Reflect claim.

### Bound native and invocation role finite audit

- R `b291a1acdceb6418f15a269893303595c14c11ce` exact 3 files from `adad7a45c881762fa3b4de4085b67f4ff7f5f227`; archived Node/Bun **2/2** each exact native hold. Both routes forward [4,2]; captured receiver and absent new.target in Call, fresh Target instance and substituted new.target in Construct, primitive completion ignored only for Construct. No native internal trace attribution beyond authored observations.
- R `5590acc15f730de6649404bd8519c77cbadb623f` exact 2 peer files from `bf1299ecbfa5fc4ebd88fd291631e25d7073f93a`; archived Node/Bun **3/3** each across two finite scopes (local rustc std-only). Exact 16 eligible histories/80 phase frames Rust vs independent JS; argument cutoffs, distinct candidate/physical receiver/In-NewTarget/effective target, body completion versus base Construct selection. Abstract only; no claimed all-program preservation, custom Reflect newTarget, derived behavior, portable bound implementation, or actual bridge. No broad rerun/production edits.

### Actual invocation roles: restricted correspondence

- Exact R `098fb727a5a48e1651d1df85a7fd2697027d8d49` / unchanged P `21b39c80aaf7760603ed6890a16399e08005802f`; independent archived Node/Bun **8/8** across five exact files, no skips/broad. Existing paired neutral/socketless observations checked before model projection.
- Six frozen plain Call and six Construct coordinates retain observed operands [2,3], site and true Receiver/outcome; contrast with the independent abstract [4,2] domain. First-operand abrupt cuts off dispatch/allocation. Call completion is not entry publication; Construct's operation-level selection is not a new publication. Four derived super cases are a distinct selected-target forwarding observation, not direct/base/bound finite matches. Native bound remains separate. Wrong post-abrupt dispatch, receiver substitution, and new.target actor are falsified. No production or broad refinement claim.

### Exact async generator queued Throw /5 audit

- R `bcc626d5780114979bbe07550a096680f76b441f` / P unchanged `21b39c80aaf7760603ed6890a16399e08005802f`; four held files exact vs `d56f2892162ce2ab0ebb0c9470cc7d23f95011c6`. Independently archived Node/Bun **19/19** each across six exact files, no skips/broad.
- Full actual neutral/socketless history equal in both controlled lanes, and projected queue head, job/PC, catch origin, cleanup owner, and settlement agree with held phase. Both begin with 4/false and trace [17,9]; fulfill-first Throw enters catch and yields4, with Next returning6 after cleanup. Reject-first Throw exits live catch without reentry, runs cleanup attributed to that Throw, rejects17; the following Next completes own tagged undefined. Native public observation remains separate. Static exact source/plan restrictions and inert checks deny wrong lane/input/format/requests, premature delivery and forged job; no generic queue, arbitrary guest, Promise timing or replay authority claim.

### Finite async generator queue custody and /5 terminal

- Exact /5 R `bcc626d5780114979bbe07550a096680f76b441f` / P `21b39c80aaf7760603ed6890a16399e08005802f` scoped broad **1545/1546** across 614 files (435.63s), sole historical authored-mock provenance classifier failure. No duplicate.
- R `7ba013c6857bfa43f99e16fa4a4fc1c4ccaaa055` / same P, both JS peer files byte-identical to `4ab06c24dd29aa252da39cce59c4fd8c64d9f72b`. Independent archive Node/Bun **3/3** each across two files (local Rust std-only). Exact Rust imperative versus JS immutable event-index equality over **24 histories/144 frames**: 12 queued Throw and 12 held Return/normal Next; wait/deliver/resume head stays exact, settlement IDs remain FIFO, normal/Return6 pending distinct despite equal value, catch and cleanup custody separate. This is abstract suffix-interleaving evidence; no new source, scheduler admission, backend equivalence, or guest execution.

### Actual async generator queue custody subset

- R `010a31fa22ce5e85ed5b02e8814c52173807e0cf` / unchanged P `21b39c80aaf7760603ed6890a16399e08005802f`; independent archived Node/Bun **10/10** each across five precise files, no skips/broad. Evidence bridge only.
- Actual paired projection covers **4/24** finite coordinates: queued Throw initial fulfill/reject (request 2 and 3 enqueued before delivery), held cleanup Next and Return6 fulfillment (request 3 enqueued before delivery). Return9 native/portable success and rejection stay predecessor controls, not remapped. Window1/2 cohorts are model-only; 20 model coordinates not observed. Throw projection checks actual FIFO head/job around delivery, parked site, settlements and cleanup marker while collapsing low-level job microsteps under one model row. Cleanup Return projection keeps exact actual snapshot owner, pending kind, and settlement IDs, excludes abstract cleanup counter with own raw cleanup selection checked separately. No new admission or runtime changes.

### Existing carrier switch selector TDZ

- Exact R `78f498251a9cd056278f0b623c949ed6a59d453b` / unchanged P `21b39c80aaf7760603ed6890a16399e08005802f`; all four held files byte-identical to `66421a3162aa2237453d90a33db4eeb43eddb801`. Independent isolated Node/Bun **11/11** each across six exact files, no skips/broad.
- Native hit returns9/[4,9,9,1]; miss throws ReferenceError/[9]. Actual checked exact source/artifact paired raw frames keep discriminant outer9 before case scope; hit initializes scoped4 and falls into case body with no second selector; miss enters selector1, reads physically distinct uninitialized case slot before any body, then exits scope before finally reads outer9. Wrong slot with same public trace fails; old CFG and body TDZ remain separate controls. No runtime/admission changes.

### Exact linked local prefix/postfix increment

- Exact R `ef2d6f62280c1903f28e6f87d3f83eca51021865` / P `ec8b91086eac9803811c55bc942a1dff472db88a`; all 30 authored fixture and hold files exact vs `8c08de332ed6e9086e3c018ef033d0deffdea7e2`. Independent archive Node/Bun **9/9** each four scoped files, no skips/broad.
- Per-lane typed, erased and GraphDL YAML source lower to identical byte pins; neutral/socketless paired observations show one active local read4 and same slot write4→5, selection of old4/new5, then separate saved installation and read. Both publish [5]/5, native public confirmation from strict real TS emission/erased source. Same-public wrong result phase/physical target rejected; static readonly and wrong-role variants never executed. Update is constrained to exact initializer geometry, not a generic scalar expression or property/coercion carrier.

### Local ++ terminal and native destructuring target-order hold

- Exact update R `ef2d6f62280c1903f28e6f87d3f83eca51021865` / P `ec8b91086eac9803811c55bc942a1dff472db88a` scoped broad **1555/1556** across 620 files (408.92s), sole historical authored-mock provenance classifier failure. No duplicate.
- Native-only destructuring R `540a8f88a4ebb8958334b3a3933aadf881c6023c` all 30 files exact vs `8f0d1328c536050f37c6b71192d0632351374e90`; independent archive Node/Bun **2/2** each exact file, no skips/broad. Strict pinned TS -> actual emit and exact erasure both return9/[9] for swap and same-RHS reversed-target foil. Model only: complete [5,4] before target resolution, then target Ref before each IteratorStep/Put to that cell, two done:false and no third Step; IteratorClose resolves missing return without invocation or implicit exhaustion. TS readonly denial and TS-valid repeat target never evaluated. Awaiting portable candidate; no production/admission/wire claim from this native checkpoint.

### Actual owned local destructuring capsule

- Exact R `565a9acf003a685812eda3e07248064e4110ddf9` / unchanged P `ec8b91086eac9803811c55bc942a1dff472db88a`; all 30 held files identical vs `8f0d1328c536050f37c6b71192d0632351374e90`. Independent archived Node **7/7** across 4 eligible files and Bun **101/101** across 6, no skips/broad. Separate initial Node attempt on Bun-only cursor harness fails import of `bun:`, not semantic; the exact cursor suite passes Bun.
- Closed capsule exact typed/erased/YAML per-lane plan and full paired raw match. Real owned Array allocated then populated [5,4] before opening actual heap cursor. Each actual mutable local Reference precedes Next, same physical cell remains live through real Next and Put, including foil same-value Puts. Two non-exhausted Next only; lookup missing `return` on sealed intrinsic yields no call or synthetic done. Wrong target, malformed arity, readonly or invalid plan remain inert. No general linked GraphDL resolver/operand change or native claim of private cursor state.

### Destructuring terminal and native ordinary `in`

- Exact destructuring R `565a9acf003a685812eda3e07248064e4110ddf9` / P `ec8b91086eac9803811c55bc942a1dff472db88a` scoped broad **1559/1560** across 622 files (381.57s), sole historical authored-mock provenance classifier failure. No rerun.
- Native-only R `732e181b7974f8a3a8bbb4cba9e46337c7b70351` / same P, all three held files byte-identical to `b9290c35ea124af2d6fbaf10a86b56c1fd5d6bac`. Independent archive Node/Bun **2/2** each one exact file. Own/inherited both1, missing0; each observes left/right/string key coercion in order [1,2,3], no getter marker. Primitive RHS observes both operands then TypeError, with no coercion or property query. Holder/search steps are the independent model, not native exposed internals. No portable `in` admission/execution or production edits.

### Exact tiny Number power association

- R `cda6bfe767f17d70742271aa51892b0d3d22303f` / P `fad0ad80d5eec3eef112cea0679dace2283ad58d`; six native hold files identical against `70f1aa5d99f87fa47cec6a29a6bf4a119f1550fb`. Independent archive Node/Bun **11/11** each across five files, no skips/broad.
- Native uses exact nullary named operands and attest only public left-to-right [1,2,3]/16 plus inert syntax denial. Separate exact portable unary siblings with fixed zero actual use actual lexical call/recursive evaluator. Equal paired raw traces verify right-grouped inner application after right effect vs explicit-left inner application before right effect; independent model verifies provenance, not native internal instrumentation. Fixed Number pairs only (2,2), (2,4), (4,2); prior operands and scope do not gain a wider power surface.

### Number exponent terminal and default export custody evidence

- Exact R `cda6bfe767f17d70742271aa51892b0d3d22303f` / P `fad0ad80d5eec3eef112cea0679dace2283ad58d` scoped broad **1566/1567** across 625 files (387.63s), sole historical authored-mock provenance classifier failure; no duplicate.
- Default exact R `b1df84d8a278070324144a076303df5d14c7eac8` / same P; all twelve native hold files exact versus post-import `b4dccfc6e4ede5c998e78aabd8a4bcbb90c0b280` and evaluation-write sibling `840293ae39f2aab7a0b1af7ba6d50257ca23a5d0`. Independent archive Node/Bun **5/5** each across three tests, no skips/broad. Original bump remains native-only; sibling native and unchanged legacy/linked paired runtime agree snapshot [4,6]/4 vs live [6,6]/6. Distinct immutable `provider:default` versus exact mutable `provider:live` checked; only latter written4→6. Normalized reads derive from checked operand/route plus actual init/write/owned snapshots, not pretend raw read events. No new compiler/admission/namespace authority or runtime changes.

### Cyclic default availability: non-composed evidence

- R `3e04445d804eebaa362306ccc10dec457f44d02a` / unchanged P `fad0ad80d5eec3eef112cea0679dace2283ad58d`; all six native peer files exact versus `e7686bcc9bb56d2be523a9ebc50e94f6f8d43847`. Independent archive Node/Bun **5/5** each across four scopes; no skips/broad.
- Exact native cyclic alias [2,1,4] fulfills vs expression [2]/ReferenceError. Actual paired named /7 readiness and acyclic legacy default-cell ownership join only symbolically, preserving absent immutable allocation for alias and real ready-undefined vs unavailable state for distinct cells; neither old lane executes the cyclic default originals. Both combined inputs fail parametric source intake; no artifact manufacture, new compiler admission, linked composition or scheduler changes.

### Exact restricted Return ASI normalization

- R `a375b7fe5d3e1053baa1077b91426d8adbbb81eb` / unchanged P `fad0ad80d5eec3eef112cea0679dace2283ad58d`; all eight held files exact vs `474eb2ee85d8f873af136914b4613e5e7924a59b`. Independent archive Node/Bun **6/6** each across three scoped files, no skips/broad.
- Native scanner/AST establishes LF and exact block-comment LF bare Return with a separate dead numeric statement, same-line attachment and explicit void0 controls; invalid Throw only parsed. Restricted source compiler uses exact AST + scanner flag + held trivia and emits preexisting undefined role (no rewritten source or detached statement in graph), identical to frozen void0 graph/carrier pins. Neutral/socketless private call events enter/observe/return tagged undefined only; then exact latest cell init and two observations. Non-exact trivia/statements, source certificates or additional graph shape remain compile-only exclusions, not invalid guest execution. No decoder/runtime changes or general ASI/dead-code admission.

### Return ASI terminal and finite ResolveExport comparison

- Exact ASI R `a375b7fe5d3e1053baa1077b91426d8adbbb81eb` / P `fad0ad80d5eec3eef112cea0679dace2283ad58d` scoped broad **1579/1580** across 632 files (327.24s), sole historical authored-mock provenance classifier failure. No duplicate.
- ResolveExport R `f5ad30eb9b05600281a7a9f7719188ad98954bac` / same P. Both JS held files unchanged vs `e278ff3820df68189ed83ac545e9d1dd50f54637`. Independent archive Node/Bun **3/3** each across two scopes, using local rustc. Exact full ordered row-for-row terminal equality for **28,000 graphs × 6 queries = 168,000**: 93,660 missing, 73,140 physical bindings, 1,200 ambiguous. Rust DFS derives ordered events and tests separate precedence; independent JS solves synchronous union equations and verifies final stage invariance under star reversal. Only this bounded model partition, not general equivalence, actual runtime/source admission, internal chronology correspondence, or native observation.

### ResolveExport actual authored restriction

- Exact R `897fa0f62e2f5c9f15bf30fd5d19b7b589c71c99` / unchanged P `fad0ad80d5eec3eef112cea0679dace2283ad58d`. Independent archive Node/Bun **5/5** each across four exact files, no skips/broad.
- Eight authored query lanes map onto six finite coordinates. Five admitted paired exact artifacts: shared/explicit override star, cycle with leaf, namespace ambiguity omission and namespace override. Named ambiguity and missing are source/decoder denials, only inert real resolver tables examined; legacy default-star denial has no runnable artifact and its leaf query only pure supplemental evidence. Shape restriction removes observer shell only; retains routes, chosen defining owner, ordinary name normalization and star order. Four-owner recursion and two-redirect chains explicitly outside; no generated candidate execution or production/admission changes.

### Exact computed object literal actual Define phase

- R `b72771e0a68029998887039354a03105f953d4e6` / P `994be7f821ac9b8d6cee70c1653f37701e057efc`; all 23 held files exact vs `330b488af8048d866173a6d5634d1b28675d1ff8`. Independent archive Node/Bun **13/13** each across five exact files, no skips/broad.
- Typed, erased and inert YAML per-lane pins and paired private phases show an actual fresh unbound owned descriptor map, normal key call then fixed numeric conversion, RHS call, and own data Define insert/replace via descriptor helper (no getter or Set). Later binding only after both Defines; physical own final Get. Native attest public [8]/8, seen2 in both normal lanes; abrupt17 preserves seen1 but no key conversion, RHS, Define, bind, Get or publication. Unsupported source/byte roles and order falsifiers stay inert. No arbitrary conversion hook/property escape.

### Computed literal terminal and ordinary data Define finite evidence

- Exact computed R `b72771e0a68029998887039354a03105f953d4e6` / P `994be7f821ac9b8d6cee70c1653f37701e057efc` scoped broad **1587/1588** across 637 files (384.90s), sole historical authored-mock provenance classifier failure; no duplicate.
- Exact Define R `35a0663c0eb9cb96fa7d85da61f220e2e71769ab` / same P; two held files exact vs `39603ca2d8ac029b97ad6addd4a1f0194ae57c92`. Independent archived Node/Bun **4/4** each across two scoped files, no skips/broad; initial sparse audit lacked existing reducer import, corrected by archiving exact dependency (not implementation change). All **13,284** ordered data tuples match independent JS/Rust and unchanged owned reducer plus native Reflect on crafted trusted inert records, **8,402** accepted with 162 creations and **4,882** denied unchanged. Exact SameValue classes and omitted vs own undefined; no accessors, arbitrary guest execution, new authority or proof generalization.

### Bounded ordinary data Set with explicit Receiver

- Exact R `ba3843fd18862a8ba675d3c075412589f3044de8` / unchanged P `994be7f821ac9b8d6cee70c1653f37701e057efc`, both held peer files exact vs `21cf49716c79f835efbd88bd3116566a0db75b85`. Independent archive Node/Bun **4/4** each two precise files, no skips/broad.
- Full 16,800 ordered terminals agree among pure JS, Rust, harness-owned inert native Reflect and existing normalized reducer: 4,300 accepts including 100 creations and 200 same-object accepts, 12,500 unchanged refusals. After known holder data descriptor, holder lock refuses even with writable Receiver; receiver lock refuses SameValue (unlike Define). Inherited terminal snapshots leave holder unchanged; new Receiver own descriptor has true attrs while updates retain its flags. No claim of prototype traversal/runtime integration, non-object Receiver/accessors/coercion or arbitrary guest execution.

### Existing /20 integrity Set bridge

- R `7930ae898ed156be9559fd56a96d262b5ce3d0d8` / unchanged P `994be7f821ac9b8d6cee70c1653f37701e057efc`; independent archive Node/Bun **5/5** each across three exact scopes, no skips/broad.
- Three frozen source/checked operation/pair fixtures cover non-extensible inherited receiver refusal (parent writable value6 unaffected), same-value frozen own Set refusal (4 unchanged), and same-value locked Define success plus distinct sealed writable slot update1→7. Raw prototype edge, actual errors and terminal PC−1, write and own post-state, no publication for refusal; no fabricated lookup event. Native scalar receipts and finite normalized-helper matrix separately scoped. No inherited accepted creation or generic runtime dispatch/refinement claim, no production changes.

### Native default closure parameter/body separation

- Exact R `ad4a1060f39f7987b9744d9d136b065097c42fbc` / unchanged P `994be7f821ac9b8d6cee70c1653f37701e057efc`; all five held peer files exact vs `38c6d085185757a066f9269830dd38c2de312c97`. Independent archived Node/Bun **2/2** each in one native-only scope, no skips/broad.
- With supplied formal4 and omitted default closure, same-name and renamed body var both trace[6]/return4; true parameter write gives trace[6]/return6. Closure capture of the pre-body formal, same-name body var initially copied versus distinct-name initially undefined are independent role premises, not public native heap observations. No portable source, generic closure semantics, or evaluator changes.

### Exact portable omitted-default parameter capture

- Exact R `c505b22fa3ef84835ab39546e0a1747dce6ac0bd` / P `53da42dc13a347f120f0796ed0a1b70d61cda7b4`; all five prior native peer files byte-identical vs `38c6d085185757a066f9269830dd38c2de312c97`, plus separate portable `entry.mjs` only. Independent archive Node/Bun **10/10** each five scopes, no skips/broad.
- Fixed authored [4] call and sealed checked role reader (explicit second undefined outside) open one owner-local nullary capture aperture over real formal cell before body. Actual mint identity distinguishes same-name distinct copied mutable body var and renamed initially undefined private cell; no-var foil writes the captured formal. Own capture consumed once and closes; no callable or cell on wire. Native only public trace [6]/values4,4,6; paired checked source/bytes and actual cell IDs track private phases separately, no general module/default/closure admission.

### Parameter environment terminal and finite UpdateEmpty

- Exact parameter environment R `c505b22fa3ef84835ab39546e0a1747dce6ac0bd` / P `53da42dc13a347f120f0796ed0a1b70d61cda7b4` scoped broad **1599/1600** across 644 files (344.04s), sole historical authored-mock provenance classifier failure. No duplicate.
- Exact UpdateEmpty R `b0686336515ef4cc222f9de646f25c6b7df890d7` / same P; both JS held files identical vs `a896d453237ced5a236942f1f412dc09fbbcafb7`. Independent archive Node/Bun **3/3** each two files, no skips/broad. Local Rust vs independent JS exact **363** rows across list fill, normal-vs-abrupt finally, Try Undefined fill and ordinary label consumes only matching Break with previous value; explicit undefined Return/Throw never empty and Continue targets active enclosing loops. Tail cutoff is a derived JS assertion, not a serialized test axis. Effects-free finite model, no eval/guest/production inference.

### Exact linked terminal comma

- R `c3e71d3f9ed28e721439098a6107ac038a32b031` / P `0f0ad67b171024204650db5696c782f7e2e30d63`, all 23 held files byte-identical vs `665ed0eb91e92b0d802ee8616e32d0c93078131a`. Independent archive Node/Bun **8/8** each four scoped files, no skips/broad.
- Exact typed/erased/YAML per-lane pins; neutral/socketless actual scalar Call visits left and discards prior normal completion before acquiring right, then selects right. Normal [4]/4 seen7 or seen8; abrupt17 retains seen1 and cuts before discard/right/publication. Native confirms scalar effects separately; held private role order verified from actual phase events. Decoder and source restrict exact parenthesized terminal role and denied alternatives remain inert; no generic comma or property-reference/authority change.

### Terminal comma broad provenance

- Exact comma R `c3e71d3f9ed28e721439098a6107ac038a32b031` / P `0f0ad67b171024204650db5696c782f7e2e30d63` scoped broad **1606/1607** across 648 files (313.39s), sole historical authored-mock provenance classifier failure. No duplicate run.

### Exact SCC declared-binding typeof

- Exact R `be3f3b83ec17dd26b5e9ad5156d340646fc16903` / P `385437e084bbf31776a9becc6be670ba65050913`; all 12 peer files exact against `dc025d1b3e6a989e4e9851a4ca4b32cd8dd01acf`. Independent archive Node/Bun **10/10** each five scoped files, zero skips/broad.
- Fixed declared import lookup checks real readiness first; Map-present raw undefined is typed before any old numeric normalization, initialized number has its own type diagnostic, lexical TDZ has no typeof/selection and retains peer consumer/entry defining cell/tail origin. Exact neutral/socketless private and public traces pair; previous /7 guard bytes and scheduler preserved. Native unresolvable control independent and portable intake denied; no ambient lookup or type string/undefined authority.

### SCC typeof terminal and native ordinary instanceof

- Exact declared typeof R `be3f3b83ec17dd26b5e9ad5156d340646fc16903` / P `385437e084bbf31776a9becc6be670ba65050913` scoped broad **1610/1611** across 650 files (325.33s), sole historical authored-mock provenance classifier failure. No duplicate.
- Native-only instanceof R `d199b5bc1089d6544155f5ec8999108e38b7629d`; all four peer files exact versus `612824b2d7e1b075a8c639057b9afa0584120063`. Independent archive Node/Bun **2/2** each one file, no skips/broad. Ordinary Derived and Base membership returns true/true from allocated receiver, false/false for ordinary replacement, same raw4/extra5/latest5. Receiver/prototype walk modeled independently, not native heap instrumentation. No old /6 or portable class/prototype admission claim.

### Exact linked owned nullish assignment

- R `c190e40347060a32e1de1262e95edfc8a0cb3fa1` / P `244e33206c0f08e9c4364135ba8cdf7f3189cae8`; all 23 peer files exact vs `2dcc576b877e06c76d80dabd5cb8e0ecdbb1253d`. Independent archive Node/Bun **14/14** each six scoped files, zero skips/broad.
- Typed/true erased/YAML exact per lane; full neutral/socketless snapshots match, independent held phases confirm one captured Ref and one semantic Get. Own zero skips RHS and Put even when RHS would throw; own undefined normal puts4 through the original property, current descriptor value evidence not a second semantic Get; abrupt preserves own undefined and RHS calls1, no Put/final Get/pub. Both normal return literal4 and [4], native confirms public scalar/calls only. Undefined marker diagnostic, no generic binding/transport surface. Existing ||= and owned-default old scopes separately green.

### Nullish assignment terminal and finite contingent expression model

- Exact nullish assignment R `c190e40347060a32e1de1262e95edfc8a0cb3fa1` / P `244e33206c0f08e9c4364135ba8cdf7f3189cae8` scoped broad **1616/1617** across 653 files (359.46s), sole historical authored-mock provenance classifier failure. No duplicate.
- Exact finite R `a414e2d2d65f6716531892b416319f8af9badf65` / same P; two JS held files identical to `2fe40636b685d97a4dce12fe4d93da9037d0cdfe`. Independent archive Node/Bun **4/4** each two scopes, no skips/broad. Rust explicit stack matches independent JS algebra on every ordered row of **516** trees (41 return, 117 throw, 358 pre-effect denial). Static all descendants including dormant; dynamic records exact writes, discard/enter/skip only after normal left, and attributed terminal even for equal payload; abrupt left cuts suffix. No code generation/runtime admission or production correspondence claim.

### Actual contingent-expression observation restriction

- Exact R `6679326fe9acbd99762a27d0cbf13f06149c1ceb` / unchanged P `244e33206c0f08e9c4364135ba8cdf7f3189cae8`; independent archive Node/Bun **10/10** each five scoped files, no skips/broad.
- Ten prior typed/erased/YAML episodes with independent static original roles and checked bytes, full paired actual raw receipts. Three comma lanes compare effects, selection and terminal operand origin; optional/nullish compare gate/right reachability only, with Put checked separately (different real effects/results than model); saved initializer compares local exit/install cutoff only, actual catch/release and publication separately; caught throw does not equal program termination. Dormant source and four forged checked plans refused before start; malformed observation receipts separately fail comparison. No new runtime/admission, fabricated denied histories, or refinement of full 516-model domain.

### Exact /8 cyclic default endpoint

- Exact R `7c91211de1328c713890217609128dc020e242d6` / P `2af543370d4061205893b93af6c10270f259b8e9`; all six held native files unchanged vs `c5c348bc4ff802b7da875d6bb25981fd27d73149`. Independent archive Node/Bun **8/8** each six scopes, no skips/broad.
- Owner local default alias resolves the genuine ready var cell with no synthetic request/allocation and publishes initialized latest4 after early peer; snapshot resolves distinct immutable uninitialized default cell, faults in peer before any owner initializer; no exports, var remains ready-undefined. Source/checked plan validate snapshot initializer order without claiming that unexecuted private phase as observed. Exact paired raw link/instantiate/reads and terminal trace, scope still two authored endpoints; native public only. Prior /7 and independent non-composed native evidence stay separate. No scheduler or generic default/undefined wire changes.

### Cyclic default /8 broad provenance

- Exact endpoint R `7c91211de1328c713890217609128dc020e242d6` / P `2af543370d4061205893b93af6c10270f259b8e9` scoped broad **1626/1627**, sole historical authored-mock provenance classifier failure. No duplicate.

### Exact for-in prototype shadow and suppression

- Exact R `33d2d93e5447e71185dd034a969e319168a3684e` / unchanged P `2af543370d4061205893b93af6c10270f259b8e9`; all four native held files unchanged versus `e6b338143e46a13427fd606c17e23d2d4946bfdf`. Prior independent archived Node/Bun **6/6** each across four precise files, zero skips, reconciled after Mac reconnect with no rerun.
- Sealed actual owned heap enumerates real per-holder own-key snapshots and string descriptor visits before checking enumerability; a present nonenumerable child key suppresses the parent key, predelete reveals it. Symbol skipped, only actual owned prototype edge, no value Get, no active mutation. Neutral/socketless compare private identities and emitted marker order; native only [2,3,5] vs [2,3,4,5], both latest6. No generic for-in, host prototype, runtime heap or admission expansion beyond the exact sealed capsule. Existing broad log incomplete upon reconciliation, no inferred footer.

### Bounded inert scalar source translation

- Exact R `0934cd4c1b4764b462f3f2fa8a977b8e96548d68` / unchanged P `2af543370d4061205893b93af6c10270f259b8e9`; both held files unchanged vs `eff25b32b97ec90b4982c4ea57e8c9f1986d6a56`. Independent archive Node/Bun **3/3** each 2 exact offline scopes, no skips/broad.
- Fixed strict pinned TS5.9.3 memory host and existing all-three-source intake verify exact inert **280** ordered trees. Observed 132 TS unbound diagnostics/no emit, 82 successful strict emit with typed/erased/emitted portable qualified-read refusals, 66 actual per-tree common bytes with checker/AST and independent decoder preserving literal/activation/provider owner and complete ordered addition grouping. Grouping and ownership falsifiers do not substitute equal scalar meaning. Generated syntax only inert compiler input; nothing invoked/executed/transported; no production change or general compiler theorem.

### Actual scalar translation: restricted authored activation evidence

- Exact R `035b3d23249b123f1e3c8b5a67387c43ad8f7351` / unchanged P `2af543370d4061205893b93af6c10270f259b8e9`: independent archive Node/Bun **6/6** each four scopes, no skips/broad. An initial harness pass lacked explicit YAML dependency setting and therefore skipped/failed prior YAML test; reran precise same files with local pinned YAML path, not implementation edits.
- Existing authored unary wrappers only: four lanes assert same exact checked owned-live + formal subtree scale, paired event/terminal order shows provider write and owner read then formal read when reached, and argument0 rejects before the terminal sum (separate prior initializer read retained). Same-public twin executes only as old authored control and fails subtree correspondence, not generic decoder. The 280 generated inert source trees remain unevaluated; no admission/runtime changes or whole-model execution claim.

### Bounded lexical freshness and TDZ model

- Exact R `1fb275e95d45ae355ad3d0c76f56b4c412c72b49` / unchanged P `2af543370d4061205893b93af6c10270f259b8e9`; both held files unchanged vs `a7649e6b587eefd88a0c51db0c35dfdac42923a5`. Independent archived Node/Bun **3/3** each two offline scopes without skips/broad. Local Rust cell environment and independent JS closed-form rules agree across all 22 ordered coordinates.
- Static duplicate denies before any scope/cell. Independent preprobe sees nearest inner TDZ rather than an outer fallback. Readonly inner installs only on success; initializer throw has no postprobe/assignment and outer survives O4. Only selected mutable outer write affects after-leave O9. Probe outcomes are hypothetical checkpoint observations, not injected source continuation. Model-only; no generated execution, intake or production inference.

### Inert parameter alpha placement and bounded normalization recommendation

- R `23c4dfdd41596bf3364988b429a7235c078772b6` / unchanged P `2af543370d4061205893b93af6c10270f259b8e9`; both held peer files exact vs `4cadcdd5068c920d2be4225deacdfc57cf6516f7`. Independent archive Node/Bun **4/4** each three scoped files, no skips/broad. Exact **108** role/color variants; strict JS parse 36 duplicate denies /72 syntax-valid, strict TS diagnostics/no emit 90 variants /18 successful emits across three role-preserving groups; portable existing source accepts only three canonical originals. Inert AST, strict emit and role correspondence; no generated source execution.
- Recommended future compiler-only bound: verify complete original AST/effect geometry, palette and ownership tuple before canonical plan emission. Capture p0 and call p1; no-var write p0 or var write b0; initialization copy-p0 only on the actual coupled formal/body identical spelling, otherwise distinct fresh b0 initialized undefined. No generated source rewrite/Checker runtime dependency, no other roles; keep exact old digest pins and compare 15 additional source variants only against the corresponding unchanged canonical checked role and plan. No implementation in this audit.

### Source-only parameter alpha canonicalization

- R `e114493dfc1c8c5049025e5bddc58d3fabb659e7` / unchanged P `2af543370d4061205893b93af6c10270f259b8e9`; independent archive Node/Bun **6/6** each four precise files, no skips/broad, generated cases inert. Earlier observed for-in scoped 6/6 remains the only proven footer on that exact prior audit (its interrupted broad has no recorded terminal).
- Actual source compiler confirms AST and declaration palette, matching captured formal p0 and callable p1, identical-declaration coupled shadow vs distinct body name and no-var formal write. Maps the 15 additional exact proven color variants onto three preexisting role plans/digests; erased/actual-emitted rails agree; 90 unrelated role variants stay denied. No textual rewrite or generated execution, no TS admission on this JS lowerer, no runtime/decoder/transport change. Exact original runtime/native fixtures remain separate and unaffected.

### Parameter alpha canonicalization broad provenance

- Exact R `e114493dfc1c8c5049025e5bddc58d3fabb659e7` / P `2af543370d4061205893b93af6c10270f259b8e9` scoped broad **1640/1641** across 667 files (412.00s), sole historical authored-mock provenance classifier failure. No rerun/other inference.

### Exact direct-route leaf catch and saved initializer catch

- R `b975d2ff610450f74269b2c1f8bae04f2aa845e3` / P `44121bd10004935320d497350c4ecf6ca92abce4`; all 22 native held files compare exact vs `fe05fb6f177fdc15e4913bf83bbbc7a65420a971`. Independently archived Node/Bun **10/10** each across four precise files, zero skips/broad.
- Exact C/IC four authored lanes typed/erased/YAML per-lane wire pins, no barrel on actual paired direct route, unchanged private provider/leaf bodies and legal source/decoder role validators. Same public17 and seen1 through distinct Return/caught Throw; saved slot installed/read/released only after normal leaf; admitted actual lease and internal origins verified, not inferred from native equal value. Inert wrong private leaf/role/arg denial retained, previous /2 named counterparts still checked. Source/checked route extension only, no runtime interpreter changes.

### Direct protected catch / saved initializer broad provenance

- Exact R `b975d2ff610450f74269b2c1f8bae04f2aa845e3` / P `44121bd10004935320d497350c4ecf6ca92abce4` scoped broad **1644/1645**, sole historical authored-mock provenance classifier failure. No duplicate.

### Exact direct terminal comma

- RPC `50818e9e5516cf78d5c781570a2df8a446a53340` / P `6abfaa2e86facbdad5dd16cfad4cb81e5e271403`: independent held files byte-match `be462a3d7d9ef612e22e90157eca8493da022576`. Archived Node/Bun **9/9** each, four named files, zero skips. No broad rerun.
- Typed/erased/YAML exact pinned /1 bytes with two enrolled modules; providers and lowered provider subtrees match named counterparts. Actual neutral/socketless normalized raw snapshots enforce a direct link to provider:choose, no reexport, ordered private Call/discard/selected completion and owned seen7/8 despite scalar4; abrupt17 preserves seen1 and never acquires the right Call or publishes. Wrong imported/local callable, public helper exposure, and dormant wrong right target are source/checked-only denials. Scope is direct route reuse with existing C/IC, not interpreter or scheduler change.

### Direct comma broad provenance

- Exact RPC `50818e9e5516cf78d5c781570a2df8a446a53340` / P `6abfaa2e86facbdad5dd16cfad4cb81e5e271403` scoped broad **1649/1650** across 671 files (413.89s). Sole failure remains the historical authored-mock provenance classifier. No duplicate or new broad execution.

### Exact comma saved initializer and catch

- R `75555875520fa54254e5c5c036c2eb546acaf9ea` / P `7973f7ea65376540a79debdfdbf525b2cbbe342a`: all 17 peer files byte-identical to `d39bc9b9184cc25a0fe12471ea794c973631ccf5`. Independently archived Node/Bun **11/11** each across five exact files, zero skips. No broad rerun.
- Direct route with fixed two private ordered Call operands. Same public 17 on all lanes, but seen2/1/2 and distinct body/catch or left/right throw origins. Actual paired neutral/socketless checks cover discard only after the completed left, no right acquisition on left Throw, and slot install/read/release only on normal; uninstalled release precedes binding the caught scalar. Typed/erased/YAML converge on per-lane pinned bytes; inert source/checked denials do not execute. Native independently corroborates the public result and accumulated effects, not private phases. No interpreter change.

### Composed comma broad provenance

- Exact R `75555875520fa54254e5c5c036c2eb546acaf9ea` / P `7973f7ea65376540a79debdfdbf525b2cbbe342a` scoped broad **1653/1654** across 673 files (417.75s), sole historical authored-mock provenance classifier failure. No rerun.

### Inert protected comma correspondence

- R `f4ac1acf16450f46cca552a20f5c883af9bc0ac9` / P `7973f7ea65376540a79debdfdbf525b2cbbe342a`: both held files byte-match `23626f795432fed5c6d52b0bf88a549fbb6968ec`. Independent archived Node/Bun **5/5** each across three scoped files, zero skips. No broad.
- 72 inert cases, strict TS5.9.3 40 TS2304/no emit and 32 emits. Typed original/erasure/actual emit: three common exact byte admissions and 29 well-typed exclusions; independent checked carriers admit three and reject 69. Source rejects unresolved/foreign in either position even when dormant. Abstract prefix and normal-only installation tested separately from the three older authored paired trajectories. No generated case runs and no production changes.

### Exact saved comma initializer, catch and finally

- R `36250129b20869d549ddec15e91f9b6c6b9cc2fe` / P `191a21d396e51119d7b3f1a3843d8ee1d4693cc3`: all 22 held files byte-match `41a929b33e1985d43e9959c1745b7e81cf90508b`. Independent archived Node/Bun **9/9** each across four named files, zero skips; no broad.
- Typed/erased/YAML exact four byte pins, paired neutral/socketless preserve body/catch Return(17) through normal cleanup, replace it with cleanup Throw(17) and suppress publication otherwise. Seen3/2 by origin survives either cleanup; real saved release and catch release precede cleanup, no recatch. Internal cleanup origin differs from consuming-entry rejection. Escaped slots, helper substitutions and other cleanup are inert-only denials; native observes outward result and counts, not private order. No new instruction or callable.

### Saved/catch/finally broad provenance

- Exact R `36250129b20869d549ddec15e91f9b6c6b9cc2fe` / P `191a21d396e51119d7b3f1a3843d8ee1d4693cc3` scoped broad **1660/1661** across 677 files (405.46s); sole historical authored-mock provenance classifier failure. No rerun.

### Exact ordered nested terminal Call

- R `cab0fbbeea9325c514c5fd76e6a6583d3f3602f1` / P `01012ecf3c28b0f7ad87f3fa8a2339b8633f46e5`: all 22 held files byte-match `a2bcd6fe14169353fc699789e66b01b3a6756834`; independently archived Node/Bun **10/10** each across five named files, zero skips, no broad.
- Four exact typed/erased/YAML artifact byte pins and paired neutral/socketless phase validation. Actual acquired combine role precedes both indexed private mark Calls; normal staged vector [1,2] vs [2,1] enters combine once despite same outward3, seen17/18. Abrupt argument origins retain seen1/7 with no combine entry/publication. Native independently witnesses outward state, not the ordered private vector. Denied shapes stay inert; no runtime/transport change or generic terminal Call admission.

### Ordered nested terminal Call broad provenance

- Exact R `cab0fbbeea9325c514c5fd76e6a6583d3f3602f1` / P `01012ecf3c28b0f7ad87f3fa8a2339b8633f46e5` scoped broad **1664/1665** across 679 files (361.93s); sole historical authored-mock provenance classifier failure. No rerun.

### Exact SCC namespace membership before read readiness

- R `722b19d561c62f9a1f8bb2489a17a84b7a0e9706` / P `1b814969a78ff6e667bbd8a38fc640cedb2dd43a`: all 11 held files byte-match `f9b36b6320195627186606bbeb9c41f8c1fb1dde`. Independent archived Node/Bun **8/8** each across four scopes, zero skips; no broad.
- Actual paired membership before read of the same resolved owner cell. Read distinguishes true ready undefined, lexical TDZ before a typeof result, and deferred ready number; tail call attribution and provider-defining cell stay separate. Prior named-import typeof/native evidence separate, exact unsupported carriers/source inert. Native confirms outward traces without exposing namespace or asserting private readiness records.

### Cyclic namespace membership broad provenance

- Exact R `722b19d561c62f9a1f8bb2489a17a84b7a0e9706` / P `1b814969a78ff6e667bbd8a38fc640cedb2dd43a` scoped broad **1668/1669** across 681 files (371.25s), sole historical authored-mock provenance classifier failure. No rerun.

### Finite namespace readiness noninterference model

- R `7289f81a1932db32c69bd2b8b86b28ff8323a899` / unchanged P `1b814969a78ff6e667bbd8a38fc640cedb2dd43a`, exact held match `36d6a697732232017b259fcdabf8178545018db8`. Isolated Node/Bun **3/3** each, two files, no skips/broad.
- Exact transcript agreement across 28,000 abstract graphs and 168,000 queries between Rust per-index readiness and JS fixed point with row formula. Missing/ambiguous have no admitted read; a selected cell returns only its own readiness despite changed rival or equal numeric values. Abstract only, no source, decoder, execution, or actual receipt claim.

### Observed restricted namespace readiness bridge

- Exact R `89d93b542fea6fa513ae26c5ad40eefbf1c927b7` / unchanged P `1b814969a78ff6e667bbd8a38fc640cedb2dd43a`, independent archive Node/Bun **4/4** each, three files, zero skips. No broad.
- Actual neutral/socketless comparison before projection: three frozen cyclic lanes yield four ordered membership/read pairs (var undefined then number, early let TDZ, deferred let number); two acyclic star artifacts show ambiguity omitted and exact explicit override, with no read of that member. Maps only queried keys and their defining cells; the evaluation cycle is not an export-star edge. No observed missing-member read or rival perturbation and no coverage claim across the entire abstract domain.

### Exact constrained generic identity source erasure

- R `1ea169c6c0cb7d5863e7f3ed2298ad4bb0fff1db` / unchanged P `1b814969a78ff6e667bbd8a38fc640cedb2dd43a`; all 20 held files byte-match `f08b5f8c0ad917cea4a911c86404b867d6870e3e`. Independent archive Node/Bun **5/5** each across two files, zero skips, no broad.
- Both exact original typed forms, strict TS5.9.3 emitted JS, authored erasure and inert YAML converge to old numeric direct /1 bytes. Actual neutral/socketless resolved callable and value formal read agree. Exact source AST binder/constraint/call-role gate only; strict-legal narrower bounds and bad generic roles remain inert denials. No source rewrite, general inference, generic ABI, decoder/interpreter, or transport change.

### Constrained generic identity broad provenance

- Exact R `1ea169c6c0cb7d5863e7f3ed2298ad4bb0fff1db` / P `1b814969a78ff6e667bbd8a38fc640cedb2dd43a` scoped broad **1677/1678** across 686 files (421.95s); sole historical authored-mock provenance classifier failure. No rerun.

### Exact whole imported primitive constraint

- R `df651198b88aa8995150bd807704761245c87f4a` / unchanged P `1b814969a78ff6e667bbd8a38fc640cedb2dd43a`: all 15 held files byte-match `192f7c1dc3d64222d43d608af9d2c61049a6c01f`. Independent archive Node/Bun **7/7** each across three files, zero skips; no broad.
- Actual exact original three-file source enrolls no runtime type provider; old /1 bytes match independently measured TS5.9.3 emitted entry/provider subset, not the full unpruned emitted map. Actual neutral/socketless no type-only dependency effect, latest4. Inline emits a real empty request and native [9,4], but stays portably excluded; weaker/wrong constraint source inert. Source-only exact type-origin proof; no carrier/resolver/runtime or general imported constraint change.

### Whole imported primitive constraint broad provenance

- Exact R `df651198b88aa8995150bd807704761245c87f4a` / P `1b814969a78ff6e667bbd8a38fc640cedb2dd43a` scoped broad **1682/1683**, sole historical authored-mock provenance classifier failure. No rerun.

### Exact inline imported constraint and retained request

- R `034f21119028b8743eac36311bf003e586ccb430` / P `228c932a95e9c2fa819ddbc88f620e78d262577b`: all 15 held files match `192f7c1dc3d64222d43d608af9d2c61049a6c01f`. Independent archived Node/Bun **8/8** each across three files, zero skips; no broad.
- Exact typed inline and actual emitted empty-import/marker converge on the checked three-module /1 chain without creating a value alias. Actual neutral/socketless start order types → provider → entry and [9,4]/4 are distinct from the frozen whole-import [4]/4 bytes. The checked artifact verifies chain/roles and fixed observation, not empty-import source spelling. Full unpruned whole emission and wrong origins remain inert denials; no evaluator/scheduler change.

### Inline imported constraint broad provenance

- Exact R `034f21119028b8743eac36311bf003e586ccb430` / P `228c932a95e9c2fa819ddbc88f620e78d262577b` scoped broad **1683/1684** across 688 files (396.24s), sole historical authored-mock provenance classifier failure. No rerun.

### Post-test first-body participation evidence

- R `c1a2bf9bd8a85d576d39998bd43e674350c743b8` / unchanged P `228c932a95e9c2fa819ddbc88f620e78d262577b`: all 17 held files byte-match `50658e8a2cc73cbac8aa5d2d949616a3dffaffac`. Independently archived Node/Bun **3/3** each across two files, zero skips; no broad.
- Actual paired legacy pre/post plans show zero/one first-body participation at initial remaining 0; post commits actual 0→−1 after its accumulator write. New strict emit and erasure native sibling instead increments 1→2 in the held internal model; native witnesses equal 6 and seen0/1, or Throw17 after seen1. Cross-profile bridge covers first-body participation only: no fabricated actual predicate event or paired abrupt lane. No production changes.

### Exact branch statement Return versus readonly initializer value

- R `860454003847b37076523e6838e7b724d217c1ca` / P `9a7315f14e15b874bdac25fa650a83a59090c4b1`: all 22 held files byte-match `2f8f2a66f9c2e6f6d4375e89c92f7ffeac7559d1`. Independent archive Node/Bun **6/6** each across three named files, zero skips; no broad.
- Four typed/erased/YAML byte pins; both actual neutral/socketless receipts check chosen branch value, readonly installation then suffix write, versus true statement Return cutoff. All public6; only statement-zero seen0. Statement-block completion and addition are held-only phases where raw events do not expose them. Both arms checked statically, dormant wrong operands and other placements inert denied; no general conditional intake.

### Branch expression-use broad provenance

- Exact R `860454003847b37076523e6838e7b724d217c1ca` / P `9a7315f14e15b874bdac25fa650a83a59090c4b1` scoped broad **1690/1691** across 692 files (378.66s), sole historical authored-mock provenance classifier failure. No rerun.

### Finite inert aggregate countdown budget

- Exact R `834e18ff74bf72316a73192a9927ff66fee69d8d` / unchanged P `9a7315f14e15b874bdac25fa650a83a59090c4b1`, both held files byte-match `97b0b1d79db9d66a5c859e47775d047be8699323`. Independent archive Node/Bun **3/3** each across two files, zero skips; no broad.
- Across 512 typed originals and independently formed inert carriers, both intake paths agree: 132 admitted with exact matching bytes (62 at charge48), 380 refused under existing guard. Accepted checked plans keep the same owner and four syntactic sites; selector changes only two selected sites, not admission. No matrix input runs. No runtime exhaustion/termination or budget-change claim.

### Exact numeric logical value initializer

- R `e9cb670bdaa274726fb25c88ae226c2b5943b46d` / P `94631873d0b1022295afb098c8ff3faac95d6964`: all 17 held files byte-match `858f0d91b0c7b8b34bb9f17b68f2be2f18ed36f7`. Independent archive Node/Bun **8/8** each across four named files, zero skips; no broad.
- Actual paired typed/erased/YAML artifact pins and held roles agree on original left4 vs selected right4 then readonly install plus suffix, seen10/11; Throw17 cuts install/suffix/publication and keeps seen1. No property Reference, Get or Put for the expression; explicit module writes are separate. Exact helper/operand/placement reject inertly even dormant, original logical-assignment and conditional paths unchanged. No general logical expression admission.

### Logical value initializer broad provenance

- Exact R `e9cb670bdaa274726fb25c88ae226c2b5943b46d` / P `94631873d0b1022295afb098c8ff3faac95d6964` scoped broad **1697/1698** across 696 files (484.51s), sole historical authored-mock provenance classifier failure. No rerun.

### Exact logical consumption observed synthesis

- R `d71105657534c7df51e462ff07dcef22fc59f827` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: both held files match `068a09073261f5f74ac6c39eadf0039264b9234b`. Independent archive Node/Bun **3/3** each, two files, zero skips; no broad.
- Twelve frozen paired receipts across && guard, readonly ||, ||= and ??=. Distinguishes initial predicate from guard's later branch, selected original operand and readonly install, and actual retained-reference Get/Put on assignments. No fabricated selected-value row on assignment or consume after abrupt; deny cross-role and same-scalar evidence substitutions. Evidence only, no source, decoder or runtime changes.

### Native class expression inner and outer readiness

- Exact R `c9a04eb476b7d533373139738c78d2581850c193` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: all six held files match `daf7b90deebed32377edaf3f458307c791c9e997`. Independent archived Node/Bun **2/2** each, one native held test file, no skips/broad.
- Actual strict emitted and exact erased rails both distinguish [1,5,6] TDZ catch from [1,2,4,6] ready-undefined at the same latest6. The held model distinguishes the inner class name/receiver, outer binding and final assignment only after normal static evaluation. Native observations are public only, no portable runtime or admission claim.

### Exact passive callable source alias with old resolved callable

- R `978a3cd8ebae5663c71361746776b0a28f7aee98` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: all 38 held files match `8406e88e9994114ef5def3f2fa3669b032b873db`. Independent archive Node/Bun **6/6** each across three files, zero skips; no broad.
- Only the frozen named provider logical guard: typed/erased original passive source alias path remains distinct from direct reexport while preserving three old /2 pins. Native cached callable equality without another call; actual neutral/socketless preserve provider callable and cold/live/abrupt owned phases. No extra barrel runtime alias, local value or work. Wrong target/helper, additional work and source changes denied inertly; no decoder, runtime, YAML, or broader authority change.

### Passive callable reexport broad provenance

- Exact R `978a3cd8ebae5663c71361746776b0a28f7aee98` / P `94631873d0b1022295afb098c8ff3faac95d6964` scoped broad **1706/1707**, sole historical authored-mock provenance classifier failure. No rerun.

### Bounded inert ESM alias binding lineage

- R `566b3b7777d98ffbc34ae421d340e12630dea1e7` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`. Both held files byte-match `32b425a1d55337171a983484174be62ec86e676b`; independent archive Node/Bun **3/3** each across two files, zero skips; no broad.
- Exact 80 declarations: 40 TS2305/no emit; 15 strict-valid actual emits refused at all three portable inputs; 25 across typed, exact-erased and actual emit produce common checked bytes. Nine accepted passive/direct pairs converge byte-for-byte. Independent source aliases/request roles and TS checker declaration kind/arity distinguished from checked owner: scalar snapshot owns barrel cell, relay retains provider cell; eight callable snapshot and seven alternate passive callable excluded. No generated source or plan evaluated, no runtime or admission changes.

### Finite existing data-only slot-use predicates

- R `d25b6765f1ce9127ff8240138c2753a5f93cb04f` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: both held files match `d5a60169558ac197702756028de04b5fc2be1ea8`. Independent archive Node/Bun **3/3** each across two files, zero skips; no broad.
- 148 legitimate data-view coordinates agree with the closed-form table (8 module + 14 activation permitted tests). Distinguishes owner/foreign/aggregate/catch and callable-role views; reserved/live, lease and iteration visibility remain separate from scalar values. A pure replacement-role predicate does not admit replacement or grant authority. No source generation, runner/dispatch, runtime claim or production changes.

### Frozen terminal source and checked-role triangulation

- R `59bd64612c5bb2b2211481570163f2f8bf06249e` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: both held files match `fc5c264d96f0f9abe5d94a3745d5d5ab18ed9a79`. Independent archive Node/Bun **5/5** each across two files, zero skips; no broad.
- Original typed, authored erasure, strict actual TS emit and existing lowered/decoded roles correspond on eleven frozen lanes. Static distinctions cover early statement Return vs install, comma discard/select/catch and outer callable with indexed argument owners/order; public equal scalar is not a role witness. Inert checked controls only; no guest evaluation, production change, independent encoder or roundtrip claim.

### Native missing delegate throw and close precedence

- R `2efd5f860580d8aaa7ee947aa0dceebf286bd47c` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: all four held files byte-match `d1748792376a114580aaeb3f16ace0493a4e0e24`. Independent archived Node/Bun **2/2** each in one native file, zero skips; no broad.
- One original-receiver, zero-argument native close in each lane. Normal returned object with done:false still leads to missing-throw TypeError; throwing close wins with 17, independent held origin distinct from equal injected17. No suffix/yield from close, subsequent next has own undefined and done:true. No portable path or runtime change.

### Numeric satisfies evidence before source admission

- R `c4b39a37aa5f323e8d387d80c00ca3c6d07c816c` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: all 12 held files match `94cc5a5de30d457925198aa60154130d24252b50`. Independent archived Node/Bun **3/3** each across two files, zero skips; no broad.
- Exact strict real emit and archived hand-erased forms converge on existing checked /2 bytes and distinguish choose/live from twin/spare. Authored satisfies original remains refused at scalar front-end; no portable artifact executed in this evidence lane. Native exact positives [7]/7, live5/spare4; incompatible/wider checker-only and literal4 vs number measurement remain separate. No source/decoder/runtime admission change in this revision.

### Exact portable numeric satisfies readonly initializer

- R `a48416eea2bb60ae0cacb9672a2a2fea5c6b684c` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: all earlier 12 held files unchanged from `94cc5a5de30d457925198aa60154130d24252b50`. Independent archived Node/Bun **3/3** each across two files, zero skips; no broad.
- Exact authored wrapper now accepted only at first readonly numeric initializer of the named mixed-branch choose role. Strict actual emit, archived erasure and typed authored inputs preserve the old /2 bytes. Actual neutral/socketless read provider live4, install readonly prior and match native [7]/7 with live5/spare4; twin remains spare. Wider targets, wrong positions/owners and mutable slot inert exclusions. Source-only guard, no new instruction, decoder/runtime/typechecker claim.

### Numeric satisfies broad provenance

- Exact R `a48416eea2bb60ae0cacb9672a2a2fea5c6b684c` / P `94631873d0b1022295afb098c8ff3faac95d6964` scoped broad **1722/1723** across 710 files (477.40s), sole historical authored-mock provenance classifier failure. No rerun.

### Finite abstract owner-write prefixes

- Exact R `a91ed69d9faf582e560d374135659be3f58baea1` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: both held files match `1bb35dad52fc9e3e0055022ab1301920c01f63ea`. Independently archived Node/Bun **3/3** each across two files, no skips/no broad.
- Rust transition and independent JS closed form agree on seven fixed owner-write trajectories. Protected comma holds retained prefix and catch/body origin; ordered nested call commits combine only with full vector and never publishes after either abrupt argument. Same terminal/state is not evidence of prefix identity; abstract owner and scalar publication only, no actual runtime receipt or production change.

### Observed restriction of the owner-write prefix law

- Exact R `a37a37e6287699bf47d7edbeff9f7669550cbaa7` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`. Isolated exact Node/Bun **2/2** each across two files, zero skips in configured run. The initial missing-HELD_TSC run was harness-only (Node skipped/Bun's skip implementation entered the test); preserved logs, no broad.
- Seven frozen authored artifacts preserve pins and normalized neutral/socketless receipts, then agree with the bounded projected prefix. Real write target and old/new values checked; child/source-ordinal custody is correlated from observed activation/completion and operand-start rows, not a claim the write opcode embeds a child ID. No native or broader scheduler/untested transition claim, no production changes.

### Native owned optional delete

- R `c77ea1d932ad3548577d510a8d2eb342be779471` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: all three held files match `a3628a3d78e30d3a78e4ea68fc593d0750d98cd8`. Independent archive Node/Bun **2/2** each in one native scope, no skips/no broad.
- Null skips computed key and returns true; present removes own data and absent performs a no-removal success with equal visible true/trace/post-ownership. Strict locked case observes key, throws TypeError, preserves property and never visits suffix. Held phase distinguishes physical removal and absent no-op; no portable admission, decoder or runtime changes.

### Restricted passive route contraction evidence

- R `3acfa372ef1370eb4ccdf13fcac72323f31559ff` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: two held files byte-match `d40c88d02bbf819a04c2e1df8aea85b311f268b5`. Independent archive Node/Bun **3/3** each across two files, no skips/no broad.
- Seven exact direct/named C, IC and terminal comma pairs independently retain requested routes, labels, visibility and 14 distinct pinned checked carriers. Neutral/socketless observed route evidence is checked before projecting only the passive relay; remaining callable activation, store, completion/order and cutoff agree. Provider source and checked subtree match; no arbitrary contraction, byte-equivalence or authority claim. Snapshot, extra request, helper exposure and provenance collapse are pure falsifiers, not new inputs. No production changes.

### Standalone native sparse membership

- Exact R `fa2ae56136e141d712563d8bbbee02e7114131ba` / unchanged P `94631873d0b1022295afb098c8ff3faac95d6964`: all six held files match `451f741a78c90f198b9cc7daa5bd1221f3dcc07d`. Independent archived Node/Bun **2/2** each, one file, zero skips/no broad.
- Strict actual TS5.9.3 output and unchanged authored erasure: includes succeeds in both; hole trace [1,0,6], own undefined [1,1,6], latest6. Independent held tracks Get on hole for includes versus Has/skip and later tail for indexOf, reserved -1/1 not a native private trace. No portable path or runtime.

### Exact linked sparse includes versus indexOf

- R `eae289fcd7942fde40dd9638406c705f5c35fa86` / P `4bf4a004f1d066e601b17a6c3aba8a98801cca46`: all ten held files byte-match `f3794a457a9edc82d60dfe39d15e1a92587b519c`. Independent archive Node/Bun **6/6** each across three files, zero skips; no broad.
- Typed/erased/actual strict emit converge on two old-shape carrier pins. Actual neutral/socketless preserve one physical indexed allocation/frame, includes Get at hole, indexOf presence test and no Get on missing; only indexOf hole visits tail and returns private not-found. Public numeric projection only 0/1. Inert wrong member/route/argument/unowned/mutated shape refusals; no generic lookup/callback/extra array semantics.

### Linked sparse membership broad provenance

- Exact R `eae289fcd7942fde40dd9638406c705f5c35fa86` / P `4bf4a004f1d066e601b17a6c3aba8a98801cca46` scoped broad **1737/1738** across 719 files (489.24s); sole historical authored-mock provenance classifier failure. No rerun.

### Exact method arrow lexical Receiver

- R `aff7ad612dfe943e38be774eedb2fce0f7626c22` / P `acc4abfdeb14d424c397a00627a6995f9c890684`: all 17 held files match `22a8c44bc64f27f5ca455795d31e00b7bcf5f095`. Independent archived Node/Bun **6/6** each across three named files, zero skips; no broad.
- Actual paired owned Member Reference keeps holder and original physical Receiver separate from scalar [2]. Exact single active lexical arrow loan binds original parent/descriptor, reads its same own data property and closes before method lease/entry publish. Different Receiver ordinals despite same 6. Old owned-method carrier path remains pinned; ordinary nested strict TypeError stays native-only and other source/carrier forms are denied inertly. No generic nested-this, escape, optional/setter role expansion.

### Method arrow lexical Receiver broad provenance

- Exact R `aff7ad612dfe943e38be774eedb2fce0f7626c22` / P `acc4abfdeb14d424c397a00627a6995f9c890684` scoped broad **1741/1742** across 721 files (500.63s), sole historical authored-mock provenance classifier failure. No rerun.

### Finite abstract sorted ownership equivalence

- R `d0f8ba74fd7c1c1e42349c1a8bd4043326515a91` / unchanged P `acc4abfdeb14d424c397a00627a6995f9c890684`: both held files match `58fc80cd49571c5c5fbd20475747e45aac62fda8`. Independent exact archive Node/Bun **3/3** each across two files, zero skips/no broad.
- Nine fixed semantic projections and all 79 sort-respecting permutations (frames independently from receiver/cell roles). Rust transition and JS closed-form rows agree and inverse projection preserves equality/alias structure. Cross-sort equal labels and merged formal/iteration cell forgeries remain distinct. Abstract names only; no native/portable execution or observed rename claim.

### Observed restriction of the sorted ownership model

- Exact R `c259279fe78a81c369eebfdda681b74c1786d97f` / unchanged P `acc4abfdeb14d424c397a00627a6995f9c890684`. Independent isolated Node/Bun **4/4** each across three files, zero skips; no broad.
- Nine exact authored input map and checked carrier pins, original identity observations only, full normalized neutral/socketless parity before restricted comparison. Method retains observed physical Receiver/frame/loan and close order. Parameter projects only observed cell and phase roles, omits abstract frame numbers and unobserved copy-source ID while checking copy destination/value and separately validated plan mode. Actual iteration exhaustion stays an `iteration-exit` row related positionally to held final cursor, not rewritten as a native cursor; abrupt lacks exit/consumption. All 79 relabelings stay abstract. No production changes or further guest inputs.

### Exact method-arrow loan with protected cleanup

- R `35c76f40197950374af2ce947f45d1585d27cb75` / P `2c8da26b30fce2fa2b309367fc6c9b257aeac447`, separate inert specification `5fff31bb`, all 20 held files match `6334e23275c93414ebac29b9b16ff9faba75ee93`. Independently archived Node/Bun **10/10** each across five named files (native hold, portable variant, and three predecessors), zero skips/no broad.
- Three typed/erased artifact pins `e5e21d7b`, `ad141e77`, `d9fa71e4`. Actual paired raw confirms same physical Receiver Get and total installation in child, loan close before pending body Completion, one owned Normal cleanup and original Return6 or Throw17 retained; method lease closes before publication/rejection. Abrupt retains cleaned1 with no publish; native independently observes outcome/counter, not loan identity.
- Old owned method, lexical arrow, and saved-catch-finally pinned bytes rechecked in scope. Other routes, cleanup/operand roles and modified carrier shapes are inert refusals. No catch of internal failure, receiver transfer, scheduler, or broad authority claim.

### Exact equal-payload lexical arrow cleanup override

- R `639917a4163f325044249b1198356eeac3b5f483` / P `70386e19f8e8760a1c16dacd0e2d5e469eb2d84a`, inert red `bc8dd02b`, all 26 held files match `8cf45ba545497739d8830c422aab21502de042d6`. Independent archived Node/Bun **10/10** each across five named files (native, portable, three predecessor scopes), zero skips/no broad. Initial concurrent Bun timed out in native subprocess time budget; preserved failed log and verified sequential scoped Bun with 15s test timeout, no code/artifact change.
- Four typed/erased byte pins `e8a7f4dc`, `59765959`, `588913aa`, `f2471bc4`. Real paired same-Re­ceiver scalar Get/total and one loan close before pending body Completion and one cleaned write; selector distinguishes body Throw17 from cleanup Throw17 even with same rejection/publication. Method closes after selection and before publish/reject. Native cleaned1 and outward value only, no internal origin claim.
- Prior normal cleanup, method arrow and saved-catch-finally byte assertions remain green in scope. Other receiver, exact guard/cleanup and checked shape are inert denials, no new Completion op/scheduler.

### Method cleanup override broad provenance

- Exact R `639917a4163f325044249b1198356eeac3b5f483` / P `70386e19f8e8760a1c16dacd0e2d5e469eb2d84a` scoped broad **1753/1754** across 728 files (558.26s), sole historical authored-mock provenance classifier failure. No rerun.

### Abstract cleanup receipt observational separation

- R `f9451213983f1a249dbbcecd495d8b94a391047e` / unchanged P `70386e19f8e8760a1c16dacd0e2d5e469eb2d84a`: both held files byte-match `077553710caeeda89c2497b14c36e030d6f9941c`. Independent archive Node/Bun **3/3** each, two files, zero skips/no broad.
- Seven abstract receipt rows; independent model and Rust agree on public/selected/pending/custody partitions with 3/4/5/6 groups. Prior abrupt and new normal-throw stay equivalent even at custody; cleanup vs body origin and pending Return vs Throw refine same-public pairs, late loan mutant rejects despite equal values and origin. No global minimality, actual receipt or runtime claim in this layer.

### Observed cleanup receipt separation

- Exact R `4f0af70e4926cb113d2886dac59e5114b8cccd68` / unchanged P `70386e19f8e8760a1c16dacd0e2d5e469eb2d84a`. Independently archived Node/Bun **4/4** each across three files, zero skips/no broad.
- Seven original pinned authored receipts compare full normalized neutral/socketless before deriving actual custody positions, counter write, pending/cleanup/selected ownership and public completion; actual labeled partitions match the independent quotient. Old abrupt and new normal-throw remain equal only under that projection, despite different source/pins and private parameter-vs-total branch predicates. Late-close mutant is pure model only. No new input, runtime, general observational or global minimality claim.

### Native strict unmapped arguments, both write directions

- Exact R `58a1ebdd4cc9c2ded79e0055b67d18765b49d477` / unchanged P `70386e19f8e8760a1c16dacd0e2d5e469eb2d84a`: all ten held files match `83d4b13f888580fc5b1e9eda4f96456ee36cd459`. Independently archived Node/Bun **2/2** each, one native file, zero skips/no broad.
- Exact authored strict TS5.9.3 emit and true erasure show [6,4,1,4] for formal write and [4,6,1,4] for index write at actual4, with same latest4. Formal vs argument index and own length are modeled roles, not native pointer observations. No portable admission, argument object exposure or sloppy/mapped claim.

### Exact strict original actual-index read

- R `24c5cbc66c583547333b34bc035fc7433050247a` / P `5c35cddec8d9873c022a976e67b4c8fd1df6a327`, inert red `d953d229`; both native cohorts byte-identical (six held files `c3359296`, ten `83d4b13f`). Independent archived Node/Bun **9/9** each across five scopes, no skips/no broad.
- Exact typed/erased map pins `bd808d`/`b47c52` and checked /1 `803f83c7`. Actual paired snapshots seal actual [4] before independent p0 lexical cell bind/write4→6, then read original actual index0 as 4; private one-use view closes before scalar Return and publication. No Arguments object, property API, or other writable-formal authority. Inert route/arity/ownership/index/escape and changed write denials.
- Archived strict wider indexed-write comparator stays native-only; scoped prior parameter environment and numeric generic pinned bytes remain green. Native confirms public effects only, not private vector/cell identity.

### Exact lexical versus ordinary actual-operand context

- R `edca48f6f2dc6c39075b0df095b69084965a1bc5` / P `31dd465bba11367c7d51aaa4b531eefffe982502`, inert red `cd82d3be`; all 14 held files match `7d6a967f88dfbdd5c9af5a61899265800ad58b9c`. Independent archived Node/Bun **7/7** each across four files, zero skips/no broad.
- Three authored typed/erased pins `c29bb1e1`/`bba2e5c3`/`54360401`. Actual paired parent p0 write4→6 preserves original vector; arrow takes single exact live-parent loan (reads original4), ordinary child seals own distinct actual2/3, and all read own formal x for second add operand. Child aperture closes before parent view/publish. Equal public6 at arrow and ordinary foil cannot attest selected source ownership. No Arguments object, writable index, callee, escape, generic lookup or hoisting timing claim. Foils inert, preceding strict index and parameter carrier pins checked independently.

### Contextual arguments broad provenance

- Exact R `edca48f6f2dc6c39075b0df095b69084965a1bc5` / P `31dd465bba11367c7d51aaa4b531eefffe982502` scoped broad **1767/1768** across 736 files (485.60s), sole historical authored-mock provenance classifier failure. No rerun.

### Native pre-super returns and abstract Construct selector

- Native R `bea699a7e949fe8109645e329655c110bac7b485` / unchanged P `31dd465bba11367c7d51aaa4b531eefffe982502`, exact held files match `33967f9d29287f78f196032317bc00282fc349fa`. Independent Node/Bun **2/2** each one file, no skips. Exact fixed native imports only, scalar observations: replacement6 both with base field effect only, pre-super primitive TypeError, bare return ReferenceError. No runtime object or private binding exported, no portable.
- Abstract R `61e3fb8cd6ae7ef4ee774e3e3d0f4b070b11e99d` / same P, both files match `de8ce237d0af2354424df68d1d03e469f8ecc78d`. Independent Node/Bun **3/3** each two files, no skips/broad. All 15 rows compare Rust and independent JS: field premise separate, object/Throw bypass binding, derived nonundefined primitive TypeError before any binding read, normal/undefined use binding where applicable, unbound ReferenceError, base explicit primitive/undefined retains receiver. No guest inputs or ownership proof beyond symbolic tokens. Native fixture observations remain separate.

### Observed Construct field custody restriction

- Exact R `7c727eadc51bcac545439b0a04f9c08dd7973e1f` / unchanged P `31dd465bba11367c7d51aaa4b531eefffe982502`. Independent exact Node/Bun **4/4** each across three scopes, zero skips/no broad.
- Two pinned original /2 artifacts compare actual paired receipts. Both publish [4,5,5]/5; replacement selects actual B distinct from initial A, while base control keeps A. Phase projection checks existing field/read/selected-token custody without claiming an actual exit GetThisBinding event. Five counterfactuals are inert receipt-only; abstract 15-row selector remains separate. No generated input, portable extension or general Construct agreement claim.

### Exact pre-super scalar replacement endpoint

- R `b1d6d66dc705b84e6fad955ace192b11c3bcb26f` / P `7077a3b9c0ed3fa71d7b4d27f470b7622a08d1b0`, inert red `87172e94`; all four held files match `663c48f11a014a065a74a355eb5967482056520c`. Independent archived Node/Bun **5/5** each across native, portable and observed /2 predecessor files, zero skips/no broad.
- Exact authored source SHA-256 `bcb75f85…`, canonical checked `a1c99bad…`; actual paired same unbound derived frame and owned record allocation→object Return/selection→own v read→6. No super, field initialization, leaked object, ABI/prototype/instanceof expansion or generic no-super semantics. Source and canonical carrier foils inert; prior /2 observed replacement/base control pins still pass. Native [2,6]/6 public only; symbolic identity not a native observation.

### Pre-super scalar endpoint broad provenance

- Exact R `b1d6d66dc705b84e6fad955ace192b11c3bcb26f` / P `7077a3b9c0ed3fa71d7b4d27f470b7622a08d1b0` scoped broad **1777/1778** across 742 files (442.86s), sole historical authored-mock provenance classifier failure. No rerun.

### Restricted Construct custody across bound and unbound origins

- Exact R `b62309363af7ac57c0f0afd8453d8e51b76e67c3` / unchanged P `7077a3b9c0ed3fa71d7b4d27f470b7622a08d1b0`. Independent archived Node/Bun **4/4** each, two scopes, zero skips/no broad.
- Compare each original neutral/socketless authored receipt before restricted projection, keeping actual bound-via-super old route separate from the new unbound local scalar replacement. Relative object custody links local allocation/return-selection/read inside each artifact, not cross-artifact ID identity, common prototype or unobserved exit GetThisBinding. Existing exact source/carrier pins retained. No production changes.

### Native strict block declaration instantiation

- Exact R `c7035171bb6af9476ebceda5ed8b7fd5b58f6fa9` / same P, all five files byte-match `df1f035f5c931ba92c1594824c70a95cd41f2b4e`. Independent archived Node/Bun **2/2** each one native scope, zero skips/no broad.
- Strict authored .mjs only. Inner block function ready before textual declaration, then restored outer role: [1,6,4,6]/6. Inner const foil [1]/ReferenceError with no module publication. Fixed literal local imports; no Annex B/TS/portable claim and no native cell IDs inferred.

### Exact portable strict block function instantiation

- R `4085e199c2bfdd48f30679fc8772cdc518dd3cba` / P `91c056c32f16d2af0a8a62784094b59f2805015e`, inert red `7113c2b9`; all five held files byte-match `df1f035f5c931ba92c1594824c70a95cd41f2b4e`. Independent archived Node/Bun **4/4** each across two files, zero skips/no broad.
- Exact source `d56a5dcc…` and canonical private carrier `046bdc8f…`. Actual paired prelude initializes one distinct inner cell before observe1, keeps textual declaration index inert (no late second init), uses ordinary actual [] on both calls, closes child scope then restores original outer function cell. No exported function/cell. Generic decoder/arity unchanged; const-arrow TDZ remains native-only and source/checked position/scope/target/owner/arity foils inert. No generic hoisting or Annex B claim.

### Strict block function prelude broad provenance

- Exact R `4085e199c2bfdd48f30679fc8772cdc518dd3cba` / P `91c056c32f16d2af0a8a62784094b59f2805015e` scoped broad **1782/1783** across 744 files (412.52s), sole historical authored-mock provenance classifier failure. No rerun.

### Exact named FunctionExpression self versus outer replacement

- Native-only R `418b05cb9ffb3296fb679a7ff2e864a068c7243e` and portable R `e622b220956c3e1c2ee5a1c8ef124a3edc0080cc` / P `709faf33d3795cc09a0a26984c4337f6b17c51a8`, inert red `815b02ad`. Both exact revisions retain all five held files of `b6a8db3599d0e7be0386e7221779bb2b1bea54bd`. Independent Node/Bun **2/2** each native-only and **4/4** each portable + prior block scope, zero skips/no broad.
- Named/anonymous source pins `453648d9…`/`293d52f1…`, carriers `fba89602…`/`817cd187…`. Actual paired ordinary [] invokes separately saved original F, named private readonly self cell holds F versus anonymous actual outer cell changed to G. Exact private comparison of callable records yields [1,6] versus [0,6], same latest6; native independently confirms public only. Inert malformed source/byte and wrong-cell receipt forgeries, predecessor block byte pin, no generic callable ABI/recursion/object exposure.

### Native array assignment member target and IteratorClose

- Exact R `3b255a33a4abdd4d5c2d7349a9417acbdbb3a85f` / unchanged P `709faf33d3795cc09a0a26984c4337f6b17c51a8`: all six held files byte-match `36f028974270f8e49fd721bd51f02e43c9106efe`. Independently archived Node/Bun **2/2** each one native scope, zero skips/no broad.
- Three fixed strict .mjs originals differ only in mode. Normal [1,2,3,4,5,6]/6; key Throw [1,2,5], setter Throw [1,2,3,4,5], both outward 17 despite authored close Throw29. Held target Reference exists before Next only after successful key, and normal write belongs inside setter before completion. Close provenance/receiver/call identity are held roles, not native pointer observations. No portable admission or runtime.

### Exact finite array member target / IteratorClose phase product

- R `3c5abfdc8872c08a35e3a9e7abe52c07044e12c6` / unchanged P `709faf33d3795cc09a0a26984c4337f6b17c51a8`: both held files match `44c98f8a955d3d5c1ef6f703ecb7f6d4a6677949`. Independent archive Node/Bun **3/3** each two files, zero skips/no broad. Full 12-row JSONL SHA-256 `5d91d77854b6538dff7153817959d4bd6f009ccbd77aee5325d050aaa8c23014`.
- Rust operational versus independent JS closed form: target acquisition before Next; step abrupt and true exhaustion no close (latter sends Undefined to setter); still-open close can take precedence only over Normal, never prior key/setter Throw. Inert wrong order/owner/selection/close falsifiers. Model-only, no generated inputs or new runtime observation; separate existing native anchors, exact normative algorithm text was not present in targeted offline repo docs.

- Independent native no-close anchors: exact RPC `f7560267632ff7e955d24f62eeae288346981e8e` / unchanged Program `709faf33d3795cc09a0a26984c4337f6b17c51a8`, five files byte-equal to peer `cfb657eea175ec22d49351173afc7e55fa5fc65d`. Scoped Node/Bun 1/1 each (outer test itself invokes both engines for each fixed lane). Next Throw19 observed [1,2,3] without setter, return or publication; true exhaustion delivered undefined to setter despite literal value4, [1,2,3,4,6]/latest6 without return marker5. No getter poison: no claim of observed internal Get absence, physical ownership, or portable behavior. No broad.

- Independent readiness/native scoped archive: RPC readiness `1609cfe00e331cc61eb8a46623afa8472c703a23`, async missing throw `d404b3fcd7bd4f73f05a3634827e20aca8121f1d` / Program unchanged `709faf33d3795cc09a0a26984c4337f6b17c51a8`; all four native files byte-equal to `6ae0d5b2cf542a3dd76b8726bc7e0d4cb58bd464`. Node/Bun 4/4 each across exact 2 files, no broad. Readiness seed statically checks 12 rows, archive blob and shape; orthogonal H/N/C/P/D with explicit P→C linkage, not verification of cited semantic claims or coverage percentage. Native marker 2 jointly observes delegated return Receiver identity and empty actuals, explicit return-open before enqueue, task handoff sees both reactions still pending; after release fulfillment with done:false yields TypeError, rejection29 passes through rather than injected17; queued Next settles second, own Undefined/done:true; no suffix. Held-only phase/ownership mutants separate; no general scheduling or portable claim.

- Independent Stage0 native awaited destructuring default peer `40e5ac66ea1268583e5196feb831a46d79e22379`. Node/Bun 2/2 each (each outer native test exercises all four fixed combinations in both engines). Explicit pulse-open and task handoff found one call, target4, trace[2], result pending, no close/publication. Fulfill0 + normal close returned0, target0, trace[2,4,0]; fulfill0 + close Throw29 left target0 and trace[2,4], rejected29; both delivery Throw17 rails left target4, trace[2,4], rejected17. Native does not expose actual Reference/frame/cursor or independent discarded completion; held roles do not prove those observations. Stop before portable changes or broad runs. A future portable receipt should tie genuine retained identity across wait/delivery/take, close-owner and prior/secondary/selected Completion, and independently enforce one-shot phase after take.

- Independent archive of integrated native-only awaited default RPC `52539cefbed1568878a272f5e94da6cc5101bc19` / unchanged Program `709faf33d3795cc09a0a26984c4337f6b17c51a8`: five byte-identical files vs `40e5ac66ea1268583e5196feb831a46d79e22379`, Node/Bun 2/2 each, no broad. Separate sync-only held peer `c8ea6eb1fbe47d5d1db8b25e1bd85789e3584041` Node/Bun 2/2 each (all four fixed cases both subprocess engines). Pulse returns0 or throws17 once, fixed return {} or Throw29; normal returns0 target0 trace [2,4,0]; close throw after normal pulse rejects29 target0 trace [2,4]; pulse Throw17 on either rail rejects17 target4 trace [2,4]. Native catcher is measurement only, no setter or pending rail. Independent roles/foils preserve Reference before Next, Put before close, same cursor, primary origin; no private native event or portable claim.

- Independent sync composition archive `64afc81240672c31f2ddddf8c1459a01438efcc5` / `709faf33d3795cc09a0a26984c4337f6b17c51a8`, red `f4131559`, held on-line `7449d3a2` equals native peer `c8ea6eb1` (five compared files). Node/Bun 10/10 each across five focused files including two legacy predecessor suites, no skips or broad. Source and checked bytes independently asserted `0560a66d/9779779a`, `04e5f47f/c7551056`. Existing trusted Reference resolves actual own v receiver before one real cursor Next; actual accepted Put uses same Reference and takes descriptor samples 4→0 (audit samples not source Get); one same-cursor return captures true secondary Completion before selection (prior17 sticky, otherwise close29 selected), and only Normal emits final source read/publication. Neutral/local and socketless MessageChannel receipt equal. Nonadmitted canonical/source shapes inert; forged raw identity rejected despite unchanged scalar. Old ordinary iterator close return shape intact. Default execution is bounded fixed delivered Completion, not native pulse or general JS evaluation.

- Independent Stage2 exact awaited Reference/cursor audit RPC `6711aaf4d3dc11efc6dc1d253aca79e54c429add` / Program `709faf33d3795cc09a0a26984c4337f6b17c51a8`, red `7b7fc88a`: five native artifacts byte-equal to both held `40e5ac66` and integrated `52539cef`. Node/Bun 8/8 each, exact native+portable, old sync carrier and older iterator-binding composition, no skips or broad. Source/carrier SHA pairs ef1650aa/3e6e0834 and b4a42a7c/ea8815aa asserted; inert source/byte rails do not open trusted ports. Existing P queue/reaction journals waiting→deliver→take one identical digest/generation/owner/site/occurrence ticket/job; offered stage changes readiness only (stored 4, trace[2], terminal null, no Put/close/publication). Same actual branded Reference/receiver/key/cursor fed from shared prepare into finish; Post-take source Get only normal and sampled descriptors not source Gets. Close records actual secondary 29 vs selected prior default17 independently, and retains 0 when close throws after Put. Exact ticket foreign/stale/early/dup/spent rejection snapshots unchanged; trusted pre-Put fault after actual take leaves consumed reaction and empty queue, faulted owner, unchanged upon replay, not transactional rollback claim. Socketless paired with independent generation normalized only, no cross-machine identity. Native checkpoint only, no native internal pointer/queue claim; static carrier/ticket does not choose dependencies or imply public auth, durability, or arbitrary scheduling.

- Independent finite release-fencing archive RPC `435936779584c986f29ef826196e9b2e35650f83` / Program unchanged `709faf33d3795cc09a0a26984c4337f6b17c51a8`; both held files byte-equal to `db4ccb6b92d31b26852b09d2b08bd86e0ec0dd30`. Scoped Node/Bun 3/3 each (two files, no skips); pure Rust operational and independent JS closed-form complete transcript equal across 65 cases/255 frames, SHA256 `c7302cfb04a84f91c0992c7ea5072906baedac162a76a7ec4f3c5e8af4251d5d`. Full before/after denial erasure around five histories preserves queue readiness/consumption, target, effects, original/secondary/selected completions, publication; no actual adapter or additional language evidence in this commit. Independently read historical broad footer for RPC `6711aaf4d3dc11efc6dc1d253aca79e54c429add` / same Program: 1805/1806 across 756 files in 478.25 s, sole authored mock classifier test failure. No broad rerun.

- Independent observed/readiness addendum audit RPC `bc8c2f0e67e691f9588c97b188bc921758f06497` and metadata `a77e4a0373f867554bfa06900a779bcd8e5830cd` / unchanged Program `709faf33d3795cc09a0a26984c4337f6b17c51a8`: Node/Bun 5/5 each across three exact test files incl unchanged seed checker; no skips/broad. Observed comparison executes four fixed source/carrier-pinned neutral/socketless paired baselines and one neutral-only trusted pre-Put fault (not a language Outcome or rollback assertion), never the other 60 abstract denial insertions. It checks actual queue/payload, identity lineage and event sequence before projection, counts one Next and verifies its actual returned row rather than filling from model. Optional actual rows project to null when absent; isolated in-memory receipt mutant replaces close Throw29 with object while same observable terminal and is rejected by held comparison. Metadata verifies byte-identical original seed JSON/blob, archived evidence links and one partial awaited fixed own-data obligation; actual setter composition still native-only, no generic or family-wide claims.

- Independent two-owner audit RPC `d090694b86f2925920974950e04e42f6e4dce877` / P unchanged `709faf33d3795cc09a0a26984c4337f6b17c51a8`, all three native files byte-equal to peer `9c6ce92de7736b6474cc6f3f2cc0529ea3919c5a`. Scoped Node/Bun 5/5 each across native, shared-queue observed, prior single-owner observed; no skips/broad. Fixture gives two unmodified Stage2 starts the same real P queue. Reversed ready order verified despite same bytes/result in equal rails; mixed A pending17/secondary29 and B stores/publishes0. Otherwise legitimate non-head exact take reaches real FIFO rejection before mutation, full state unchanged; exact spent A replay while B ready unchanged, B still consumes. Test-local instrumentation forwards actual P operations and verifies different physical reference/receiver, same per-owner identity at write; cursor ordinals verify only within each frame. Native probes only public held/release/final scalar and owner labels, not manual head scheduling. Neutral-only proposed follow-up can use the already-controlled A trusted pre-Put fault after take to prove B's proper remaining ready job survives and can complete; distinct from guest rejection, no remote fault injection, no rollback/fairness claim.

- Exact independent neutral AB trusted pre-Put fault RPC `437e5cf48872bb5d368e28253434b36f3ff4b130` / P `709faf33d3795cc09a0a26984c4337f6b17c51a8`: Node/Bun 2/2 each in named shared-queue file (ordinary paired control separate, no broad). One trusted A pre-Put fault after true take consumes A, retains target4 and trace[2], absent close/Put/publication or language completion; B's local checkpoint unchanged, still genuine sole ready, spent A replay inactive. Original B ticket and Ref then deliver Put4→0 and one close/publication, actual P journal drains. No remote fault, rollback, or broader scheduler claim. Native-only JSON peer `06a1ca40ffa02c8ce654aa39477ef868eeb472cb`: Node v26.9.0/Bun1.3.4 scoped 1/1 each. Two fixed byte-equal local JSON sidecars, same static/dynamic attributed default identity vs distinct other sidecar; separate fresh subprocess warm observation differs Node TypeError vs Bun fulfilled same local default, subsequent attributed same original both. Scalar observations only, no workaround, portability or host authority claims.

- Native JSON integration RPC `7fb657ee4c11258950a5622eb1e93a5571526d46` / P unchanged `709faf33d3795cc09a0a26984c4337f6b17c51a8`: six authored files byte-equal to independent peer `06a1ca40ffa02c8ce654aa39477ef868eeb472cb`; scoped Node/Bun 1/1 each, no broad. Pinned hosts agree on attributed static/dynamic same local default and distinct equal-sidecar default; separate warm missing-attribute branch is host/version-specific native observation only, not portable evidence, admission, or a workaround. Subsequent attributed identity agrees. Only fixed local sidecars and scalar receipt fields; no production code in this integration.

- Independent inert ImportTypeNode archive RPC `8ba83ac098a84c038854d396bf84acdb75d1c9a6` / unchanged P `709faf33d3795cc09a0a26984c4337f6b17c51a8`, nine files byte-equal `ffdb3065ba96f205c96642b72e3489ea10a6d7bc`; Node/Bun 2/2 each scoped, no skips/broad. TS5.9.3 fixed in-memory tree resolves Bound producer types.mts and type number, formal/return T and body own n. Strict emitted entry/provider/types bytes match pinned erased whole control; provider has no ModuleRequest, entry targets provider only, types emits observe9 solely as dormant bytes. Full output map remains inertly denied when unrelated types output included; entry/provider subset produces old checked /1 carrier SHA `ed9e06d74dc66be089e589bc99f679a499596ea81083cfb88ad68621997c6f7b`, direct provider choose slot and unary formal read, no type producer enrolment. Typeof import erased, bad qualifier TS2694/no emit, value import persists in emitted AST. No emitted/portable execution, authored-source widening, or runtime claim.

- Independent narrow source ImportTypeNode RPC `8a69e34a79035d8571a3c16befebda954b66a073` / unchanged P `709faf33d3795cc09a0a26984c4337f6b17c51a8`, red `d5751766`; held `ffdb3065` byte-equal via `8ba83ac0`. Scoped Node/Bun 5/5 each in three exact tests, no broad/skips. Shape guard requires literal fixed own type producer and exported Bound:number plus exact callable/entry; rejects typeof, qualifier/owner, attributes, type args, out-of-profile body/call and dynamic value import before evaluation. TS5.9.3 checker/emitter evidence separate: actual emitted subset and authored source converge to unchanged checked /1 ed9e06d7; old whole equals, retained inline predecessor ba24edf1 still requests types. Only admitted /1 bytes executed under local + socketless adapters, actual provider then entry starts and provider n4 read, [4]/latest4, no runtime types module or marker. No emitted/native guest evaluation, new decoder or general type import claim.

- Independent stable sort audits: native RPC `d6e00fdb92a5f424c692543e83b96eaab948f95f` three files byte-equal pointer-amended peer `b0a8a02a97383f70aa1e5a8be75771410f3e0058`; pure RPC `e4509ae904a27ef0f2ae49b5d968d15892954dd0` / P `709faf33d3795cc09a0a26984c4337f6b17c51a8` two held files byte-equal `9028c6b7edbaa81c8364852ee135096b5e69288e`. Combined exact scoped Node/Bun 5/5 each, no broad. Native checks actual original item identity inside fixed harness before projecting scalars; stable origin order, mutating same sparse result versus fresh dense result and unchanged source, and fixed Throw17 no mutation. No comparator schedule/count or general writeback law. Pure independent Rust insertion and JS key buckets agree bytewise on 2,731 symbolic rows, SHA256 `4b902b27fa756b93475dbd784ab977da236f9f30dab7c948c70a4789e6db9de5`; 2,730 normal abstract finite and one pre-write Throw17 premise, no generated/native/portable permutation execution. Historical ImportType scoped broad exact RPC `8a69e34a79035d8571a3c16befebda954b66a073` / same P: 1821/1822 across 766 files in 516.28s, sole recurring authored mock classifier/provenance failure, no rerun.

- Independent exact static private receiver native integration `352768b4f1583404c6d58ba14548259bb11bdd4c` / unchanged P `709faf33d3795cc09a0a26984c4337f6b17c51a8`: three fixture/model/test files byte-equal peer `7f85791f9b381f279bb7e80ba74e2b8729c6ef58`; extra note only. Node/Bun 2/2 each scoped, no broad. Native actual Base constructor prototype relationship to Derived, identical inherited method and own public v on each=4, valid Base.read/Derived.own both 6; Derived.read TypeError with no result/suffix or fallback. Lexical private brand/defining method owner and class-side Receiver separate symbolic roles, no raw private host token, portable support or class-record equivalence. A future genuine bridge needs independently observed class-side descriptor walk preserving Derived Receiver and lexical Base brand, not a reconstructed scalar foil or ordinary record surrogate.

- Independent native computed Symbol rest RPC `9c0479cf3d0b79acca4fcb753a972c0fd1006d43` / P unchanged `709faf33d3795cc09a0a26984c4337f6b17c51a8`: three files byte-equal peer `797b459bea0dad8637e29655a010e6d89a529581`; scoped Node/Bun 2/2 each, no broad. Both exact local choices call key once and yield scalar8; opposite sole fresh own Symbol is the original selected foil by strict identity, despite equal description and value; selected key absent; own data descriptor [4,true,true,true], source key identity/order/descriptors unchanged. No Symbol or handle exposed; native private sequencing not read from held symbolic roles. No portable or runtime admission.
