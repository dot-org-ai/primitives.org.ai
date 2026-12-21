# Current evidence and remaining gaps, exact cross-family gate

Historical entries in COVERAGE.md recount what was true at each pin. This index distinguishes support in one admitted subset from exclusions in newer pins; it is not a release statement.

| Family | Bounded evidence | Standards behavior unavailable or not established |
|---|---|---|
| Ordinary calls and lexical state | Defaults/raw actuals have distinct evidence at 1fee9476/91fbcf6; CaseBlock same-name discriminant/tests/body/post-switch at 7f7e6a34/aae3e76. | General arguments object, sloppy aliasing, arbitrary switch lexical shapes, arbitrary labels/nested loop ownership and switch AST. Earlier later-arm exclusion at f7e7386e is specifically superseded by 3fa56010 within its two-case shape. |
| Synchronous loops and completions | Structural counted for, clamped while and post-test do-while have independent effects; shared replay preserves exact owner and distinguishes per-case break from continue in 3fa56010/756f61f. | No general JavaScript loop/control semantics, unbounded loop liveness, unrestricted tooling or support for combined arbitrary exit/suspension. |
| Modules and typed pipeline | Exact modeled ESM graph/linker, owned ports, bounded static/async/dynamic module examples and fixture-based TypeScript erasure have pin-level evidence in COVERAGE.md. Actual checked ESM undefined feeds Values in 33386a1. | Arbitrary asynchronous ESM promises/cycles and host dynamic resolution/realms do not follow from admitted fixtures. No broad separate typechecker or emitter correctness theorem. |
| Scalar semantics and stepped records | Bounded primitive conversions/truthiness, typed logical operators, tagged undefined /2 and exact special Number /3, tested at 102579d/33386a1/c09b06d. Native comparisons preserve short-circuit and distinguish representation from strict equality. | Unrestricted arbitrary host coercion, thenables, general scheduler, ambient JS facilities, production crash recovery, and externally authenticated capabilities are not established. A rejected shape is not a JavaScript runtime exception. |
| Arrays, rest and surface codecs | Named exact examples for partial ArraySetLength, indexed extension/lock, raw rest slot/forwarding (dd0d2b3/18f3a75/70be1d1/4cf2c95). | Generic object/prototype mutation or iteration is outside these dedicated profiles. Numeric/scalar projection is not raw object transport. |

## Verification levels

- **Engine/conformance observations:** pinned authored native differential and local Cap'n Web evidence. The published output scope of a fixture is not an implementation coverage claim. No deployed execution checked.
- **Independent executable models:** bounded effect projections with separate reference functions (including the 25 typed-port native pairs and five wire projections at c7dc48a). Useful tests, not machine-checked semantics preservation.
- **Lean candidates:** BoundedQueueSimulation.lean, ClosureAddition.lean, LiveCell.lean, ShortCircuitEffects.lean exist locally and remain unelaborated/unverified; no independent checked implementation theorem. PATH recheck found no Lean, Lake, Elan, Coq/Rocq, Agda, or Z3. No install attempts. Node v26.9.0 and Bun 1.3.4 ran authored fixtures; local existing deps TypeScript 5.9.3 and Cap'n Web 0.12.0.
- **Official corpus:** reference ECMA-262 17.0 and Test262 bc82ccc, no vetted local corpus previously found and no official tests run. The executable matrix is an authored fixture coverage index with normative anchor hints only. No full TS/JS ESM parity claim.
