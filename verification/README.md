# Verifying primitive contracts

[primitives.feature](./primitives.feature) names the required properties for
every direct `packages/*/package.json` in this workspace, including the private
verifier. The root, examples and site are outside that inventory. Each
package owns a `spec.mjs` with a finite input domain, a model of the expected
answer and an observer of the implementation. For declaration-only contracts,
the observation is the TypeScript compiler's acceptance or rejection of a
small program. An unresolved import fails the probe.

## Run locally

Use current Node 22 (22.15 or later for `registerHooks`) and pnpm 9. The
`ai-tests` probe substitutes only the Workers RPC base class while counting
suite outcomes. The owner checks exercise the real runtime on loopback.

```sh
pnpm install --frozen-lockfile
pnpm --filter @graphdl/core --filter digital-objects build
pnpm --filter digital-specs test
pnpm verify:primitives
pnpm --filter digital-objects test:owner
pnpm verify:workerd
```

To record and replay package comparisons without rerunning observers, use

```sh
pnpm --silent verify:primitives --json > /tmp/primitive-report.json
node packages/digital-specs/bin/replay.mjs /tmp/primitive-report.json --profile verification/primitives.feature
```

The package check exits 0 for a pass, 1 for a mismatch or invalid run, and 2
for inconclusive evidence. A report includes input counterexamples and
exact JSON claims and observations. With `--profile`, a separate process
reconstructs and checks the complete model tables before comparing the
supplied values. It never imports the candidate packages' observers.
Omitting the profile checks only the comparisons supplied in the report.
Neither mode proves observation provenance. No report carries an attestation.

## What is verified

For each property, `digital-specs/finite` enumerates the full Cartesian product
of the declared domains. Every assignment must produce the model's exact
canonical JSON value. Missing evidence is inconclusive. Empty, duplicate and
oversized domains fail. Each scenario pins a SHA-256 digest of the ordered
inputs and expected outputs. The runner compiles the feature and checks the
entire plan before observation. Missing packages, missing or duplicate
scenarios, changed model results and attempts to demote a check to a warning
fail the gate. The digest covers the model's table. It excludes observer code.
Review both when changing a contract.

[The owner model](./workerd/progress.mjs) enumerates reachable states by
breadth-first search. For each state and event, a fresh SQLite owner executes
a shortest trace to the state, then the event. The check compares the prior
state, result and next state. Nine reachable states and six events give 54
transitions for **one retriable write**. Exceeding a search limit aborts the
run. The restart fixture also drops an acknowledgement after a local R2 write,
restarts workerd with its data directory intact, retries the command and
checks the receipt, duplicate delivery and absent suffix.

These are exhaustive checks over the named finite models. They cover selected
behavior per package. They leave arbitrary payloads, longer histories, hidden
state, scheduling, production infrastructure and scale outside the claim.

## Journal compatibility

Run `pnpm verify:primitives` for the CDC contracts in
[`digital-objects`](../packages/digital-objects/spec.mjs). The byte comparison
uses fixed historical strings, including exact JSON text, Unicode and integers
above the JavaScript safe range. The interval property covers every pair of
checkpoints in the four-entry history. The mixed-history property tries
every three-entry combination of v1 and a synthetic format, with two readers
and seven delivery conditions. Only the test reader knows that synthetic
format. This exercises schema selection and chain continuity without defining
a production v2.

For an actual format change, keep the v1 profile and its raw fixtures intact.
Add independently pinned samples for the new format and exercise both readers
on a single owner history spanning the switch. Check the original receipt
digests, the final trusted head, missing positions and conflicting retries.
Test restoring an older snapshot, catching up through the switch, then
resuming v1 writes. Deploy readers before writers. After the first new-format
commit, a rollback must keep a reader capable of verifying that commit.

## Review a contract change

Add a property with an independent expected result and an observer of the
real primitive. Include denied and malformed cases where relevant. Start with
[the assembly contract](../packages/ai-primitives/spec.mjs). Generate a
candidate separately and inspect the domains, model and feature diff.

```sh
pnpm --silent verify:primitives --propose > /tmp/primitives.feature
diff -u verification/primitives.feature /tmp/primitives.feature
node verification/workerd/progress.mjs --propose > /tmp/progress.feature
diff -u verification/workerd/progress.feature /tmp/progress.feature
```

Only promote reviewed changes. The default CI profile is versioned with the
implementation. To compare a candidate to a separately controlled package
profile, set `DIGITAL_SPECS_PROFILE` to the approved feature path. A verifier
running untrusted code needs separate isolation and custody of evidence.
