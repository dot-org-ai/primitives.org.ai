# Can a retry recover the original invocation?

North submits request R4 three times concurrently. The [offline experiment](invocation.test.mjs)
uses the `ai-database` memory provider to create one record. Two competing
writes encounter duplicate IDs. All three callers recover Action A7.

Run from the repository root after [workspace setup](../README.md#run-locally).
The Git checkout must contain commit `df81af801f333f9ef8b329f1585bbe223afb3389`.
The test checks that the tracked database sources and verifier file still
match that revision.

```sh
(cd verification && shasum -a 256 -c portable/SHA256SUMS)
PRIMITIVES="$PWD" TSX_DISABLE_CACHE=1 node --import tsx --test verification/portable/invocation.test.mjs
```

The six tests cover the race, a lost reply after a default change, conflicting
inputs, a new request or scope, uncertain or denied lookups, and evidence
comparison. The `digital-specs` verifier reports a match, a mismatch for a
substituted revision and an inconclusive result for missing evidence.

The test supplies the admission logic, simulated grants and lookup outcomes.
It uses synthetic IDs, flat inputs and revision labels in one process.
It leaves durable recovery, external effects and independent attestation
untested. The next check is to recover A7 after restarting the owner.
