# Verifying primitive contracts

To describe a reference lookup, a workflow or an entire business in the
same format, try the [capability language pilot](language/README.md).
Start with the overview and expand one operation to inspect its checks.

[primitives.feature](./primitives.feature) names the required properties for
every direct `packages/*/package.json` in this workspace, including the private
verifier. The root, examples and site are outside that inventory. Each
package owns a `spec.mjs` with a finite input domain, a model of the expected
answer and an observer of the implementation. For declaration-only contracts,
the observation is the TypeScript compiler's acceptance or rejection of a
small program. An unresolved import fails the probe.

## Run locally

Use current Node 22 (22.15 or later for `registerHooks`) and pnpm 9. The
`ai-tests` probe substitutes the Workers RPC base class while counting
suite outcomes. The startup lifecycle probe resolves the local type package
from source. The owner checks exercise the real runtime on loopback.

```sh
pnpm install --frozen-lockfile
pnpm --filter @graphdl/core --filter digital-objects --filter @org.ai/types --filter language-models build
pnpm --filter digital-specs test
pnpm verify:primitives
pnpm verify:business
pnpm --filter digital-objects test:owner
pnpm verify:workerd
```

The [business example](./business/README.md) runs one operating model
against two playbooks and two startups. It verifies the shared requirements
and each startup's offer terms separately, then replays both together.

The [franchise example](./franchise/README.md) runs one approved desk across
2,048 isolated startups, replaces every agent after a lost payment reply and
checks the ledger against provider records. It also reopens real Durable Objects
across four local workerd processes.

After `pnpm build`, `pnpm verify:entrypoints` loads every built
`WorkerEntrypoint` in local workerd and calls it over a service binding. It
finds the classes itself, and fails for a new one until it has a probe.

Also after `pnpm build`, `pnpm verify:installable` packs every public package with the manifest that
`scripts/publish.ts` would send, installs each one with npm in an empty folder outside the workspace
and imports its entry points. A registry on loopback serves the packed files; all other packages come
from npm, so it needs a network. It publishes nothing. It fails on a `workspace:`, `link:` or `file:`
range, on a dependency on a package that is not published from here, on a missing file and on an entry
point that does not load. `notForNode` in [its source](./installable/check.mjs) lists the entry points
that Node cannot load, most of them because they need Workers: for those it only checks the files. It
does not run install scripts.

This install gets the newest versions that our ranges allow, and the lockfile can have older ones. So
it also runs `installable/<package>.mjs`, if there is one, which uses the package: `ai-evaluate` runs
a script in its sandbox, and `ai-functions` asks a made-up model for an object.

It also type-checks a program that imports every entry point, with `skipLibCheck` off. Entry points
that need Workers are checked with the types of Workers, and there only errors in our own packages
count. `brokenDeclarations` lists the packages of others whose declarations have errors of their own.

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
inputs and expected outputs. The runner checks a private copy of every model
table against the reviewed feature before calling any observer. Missing
packages, missing or duplicate scenarios, changed model results and attempts
to demote a check to a warning fail the gate. The digest covers the model's
table. It excludes observer code.
Review both when changing a contract.

[The owner model](./workerd/progress.mjs) enumerates reachable states by
breadth-first search. For each state and event, a fresh SQLite owner executes
a shortest trace to the state, then the event. The check compares the prior
state, result and next state. Nine reachable states and six events give 54
transitions for **one retriable write**. Exceeding a search limit aborts the
run. Three other SQLite properties cover 36 atomic batch and retry cases,
52 route and recovery checkpoint cases, and 32 combinations of independent
audit and publication progress. The restart fixture drops an acknowledgement
after a local R2 write, restarts workerd with its data directory intact,
retries the command and checks the receipt, duplicate delivery and absent
suffix. A separate task Durable Object handles 16 retry cases. The driver
keeps the responses from the first process and checks the reloaded task
after restart. Two callers may race, but only one may consume a failure.
Another 16 cases exercise execution against a local model binding. Blocked
tasks must never call it, and a missing or failed response cannot count as
completed work. The task test configuration omits the production AI binding.

The [purchase fixture](./workerd/purchase.mjs) adds 32 cases across two
workerd processes. A workflow writes an order, event, usage record and audit
entry in one owner transaction. A stale write or an injected exception must
leave all four absent. After commit the caller loses the reply. The test
driver retains the workflow input and independent observations, restarts the
process and compares the persisted records **before retrying**. A renewed
session can recover the original receipts even after a later approval.
Changing the buyer, units, scope, generation or current grant prevents replay.
The driver simulates the Workflows binding and step acknowledgement. SQLite
and process restarts are real. No outside payment occurs in this transaction.

The [effect fixture](./workerd/effects.mjs) adds 24 cases. The first process
stops before the provider is called, after it acted, or after a lost reply. The
provider keeps its own SQLite file and either deduplicates keys or repeats them.
A second process retries under a new release, with other arguments, with a fresh
key or after the grant is revoked. Each history is then compared with the
provider's statement. The [fault tests](../packages/digital-objects/test/effects.integration.ts)
in `test:owner` stop the runner at every call it makes, and again at every call
of the recovery. The provider is a local double. No real provider's
deduplication is tested.

These are exhaustive checks over the named finite models. They cover selected
behavior per package. They leave arbitrary payloads, longer histories, hidden
state, scheduling, production infrastructure and scale outside the claim.

## What a business can rely on

Review a change from the perspective of a caller that can lose its session,
resume on a new worker, or act for several businesses. The contract should
specify the effect, the authority to cause it, and the evidence left after a
failed attempt. Use small examples that can survive changes in the product UI,
storage layout and choice of provider.

The [assembly checks](../packages/ai-primitives/assembly-contracts.mjs) exercise
several packages together. Each includes a host fixture that chooses the
trusted scope and binds the operations. The fixture shows what a host must
supply for the property to hold.

| Question | Required result in the model | Boundary of the check |
| --- | --- | --- |
| Can a paused build publish different terms? | The worker must resolve the approved definition and check the current grant. Replaying a completed step reuses its result. | A fresh workflow adapter reads a serialized input. A local step store and publisher stand in for outside services. |
| Can a portfolio agent combine grants from two businesses? | A direct invocation, HTTP request and catalog tool call all require the same scoped permission. A revoked grant stops the database read. A stale or foreign projection cannot supply the offer. | The host binds a single permission to the business, environment and operation. The test exercises MCP discovery and a local handler invocation. |
| Can an approval release a different build with the same local ID? | Only the assigned, authorized human can release work in the selected scope. Rejection keeps automation blocked. | The host partitions queues and review stores by the full scope key. Both stores address items by local ID. Project filters alone provide no isolation. |

### Checks informed by the builder references

The reference sites describe intended capabilities. Their examples help
choose failure cases. Their interfaces, providers and prices can change
without changing these contracts.

| Reference | What the primitive checks | What the host still supplies |
| --- | --- | --- |
| startupbuilder.dev | [Selective pauses](../packages/ai-primitives/effects-contract.mjs) stop the affected operation after discovery. Caller input cannot change the environment, release or destination. [Review deadlines](../packages/ai-workflows/spec.mjs) survive actor reconstruction and delayed alarms. | Trusted release selection, current grants, simulated Test destinations and durable scheduling. The deadline probe uses cloned storage and a controlled clock. |
| apis.dev | [Purchase preflight](../packages/digital-tools/spec.mjs) preserves approval and payment challenges. Malformed declared JSON cannot trigger settlement. The [restart check](./workerd/progress.feature) covers atomic local recording and receipt recovery. | Input schema validation, a payment provider, authorization bound to quoted terms, and reconciliation of uncertain outside results. |
| salesbuilder.dev | [Expense routing](../packages/business-as-code/spec.mjs) selects the smallest covering limit. [Delivery acceptance](../packages/services-as-software/spec.mjs) requires both named roles and an affirmative result from the required verifier. | A total budget across composed purchases, verified signer identities and authenticated evidence. Two role labels alone cannot establish two distinct people. |

The [per-package scenarios](./primitives.feature) cover additional decisions,
including startup lineage and launch readiness, worker handoffs, metering,
tool settlement, service disputes and verification of evidence. A passing
scenario covers only its stated domain. A type-only check can establish what
a TypeScript consumer may declare. Runtime enforcement needs its own observer.

Important outstanding checks include the behavior of real providers after a lost
reply, independent proof that a later projection contains an earlier write, and
the custody of the approved profile and collected evidence.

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
