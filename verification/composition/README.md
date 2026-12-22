# Record selection from one implicit definition

A Product with the default source can declare `Record.select(id): Selection`.
The [selection catalog](catalog.json) adds obligations for that signature in
this opt-in experiment. It does not change the shared GraphDL parser or the
default catalog. The second Product explicitly binds the same operation to GLEIF.

[Compilation](compile.mjs) uses the [existing resolver](../implicit/contract.mjs)
and [Digital Specs compiler](../implicit/compile.mjs). One resolution produces a
revision, typed assertions, required success and refusal cases, and a 20-byte
program. A consumer must bind both outputs to that revision. Equal bytecode
does not imply equal contractual origin. Pinning an inherited value can leave
the program unchanged and still change the revision.

[Source checks](check.mjs) use the two Builder declarations. Inspecting and
collapsing a definition preserves inheritance. Editing only the provider pins
it even if it equals today's default. Removing the edit follows the current
catalog. A weaker promise or stronger caller requirement fails compilation.

## Program v1

| Byte offsets | Meaning |
| --- | --- |
| 0–1 | Format 1, followed by source 1 for npm or 2 for GLEIF |
| 2–7 | Instructions 16–21 check current authority and scope, resolve the requested ID, read the original intent and current head, then dispatch |
| 8–15 | Index by the three bits for prior key, identical intent and current version. Values 0–3 mean stale, append, conflict and replay. |
| 16–17 | Instruction 22 appends the key, expected version and selected row and emits its receipt. Operand 0 selects the resolved row. |
| 18–19 | Instruction 23 replays a reply without writing. Operand 0 selects the first receipt for the key. |

Operand 1 in either position selects the current head. This is well typed
and fails certification. Approval requires all eight decisions, the exact
instruction order, the source tag expected by the release owner and both
approved operands. A clear passes absence explicitly. A missing requested
record is a refusal, never a clear.

## What the theorem covers

[Program.lean](Program.lean) defines decoding, approval, finite lookup, execution
and a request-based specification. `lookup_spec` proves a matching ID returns
that ID in the same scope and an absent ID misses. `checked` proves the
approved operand and dispatch rules. `sound` derives the exact command on
admitted calls, including the key, new version, intent, selected identity and
reply. `refusals` handles lack of access, scope mismatch and missing ID.

The checker in api.qa supplies a separate serial-history specification and the
application of these theorems to the emitted bytes. The host must present a
correct index over one immutable edition and an accurate view of the first
receipt and current head. The model identifies a row by workspace, source,
edition and ID. Full publisher fields, input parsing, host execution, storage
and deployment are outside this proof.

## Check the source

Use Node 22, pnpm 9 and Lean 4.24.0. Set `SB` to the matching Builder checkout
and `LEAN` to the checker. Run from this repo's root. These commands only
compile sources and check declarations and theorems.

```sh
pnpm --filter @graphdl/core --filter digital-specs install --frozen-lockfile --ignore-scripts
pnpm --filter @graphdl/core build
node verification/composition/check.mjs
"$LEAN" -DwarningAsError=true verification/composition/Program.lean
ROOT="$SB/spec/examples/first-five"
node verification/composition/compile.mjs "$ROOT/composition/npm.json" "$ROOT/sources/selection.json"
```

Use `gleif.json` for the second declaration. The compiler proposes the bytes.
Only a separate check against independent requirements can certify them.
