# Authored rejection/exception phase matrix

A refused fixture is not automatically evidence of an ECMAScript exception. `ecma-phase-negative-matrix.mjs` contains eight closed, reproducible evidence rows:
- TypeScript checker refusal vs JavaScript-only runtime behaviors and checked initialized success.
- Native-valid source refused by older portable AST admission and admitted by a later pinned profile.
- A runtime TDZ error caught by authored code, preserving preceding effects and restoring the enclosing binding.
- The same braced pre-read as an uncaught runtime ReferenceError/no export, contrasted with var success.
- Equal observable TDZ failures with different modeled helper-entry journals.
- Caught captured TDZ followed by a reinvocation after the same lexical cell becomes ready.
- Receiver artifact rejection versus a correctly admitted program which remains pending or terminates with a lexical runtime error and no export.
- Receiver-registered entries/values projection and rejection of incompatible submissions, distinct from ECMAScript ordinary property enumeration.

Run `node ecma-phase-negative-matrix.mjs --verify` for the authored local checker/lowering/runtime tests. Use `--verify-wire` to stage the exact local checked-out artifacts and rerun both closed coexistence suites (longer); `--verify-wire-logs` rechecks prior audit logs, requires the exact local wire Git HEAD and matching completed test names, and is not a fresh run or cryptographic attestation. Rows print JSON and exact commands. Normative anchors are hints within the pinned edition, not newly fetched or verified Test262 metadata. These are authored regression specimens, not official Test262, broad parity, a formal theorem, or deployment.
