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

## Latest independently verified gate (Wave 6)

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
