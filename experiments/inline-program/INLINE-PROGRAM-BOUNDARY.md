# Next convergence: a shared Program consumption boundary

There are two different artifacts, not one shared Program: primitives
c95dff31 supplies the original YAML readSource and inline-branch-fixture/1
with exact operation pins and an independent reference evaluator; rpc.do
1cf49ca1 uses a pure linked namespace envelope with linked cells and a fixed
harness. Sharing the code reader does not establish a common Program interface.

The next useful experiment is a cross-repo consumer contract, not another
YAML spelling. Define a minimal versioned inert Program envelope in the
primitives ownership repo, with exact operation/profile semantics, entry and
result ports, versioned operation pin manifest, and an independent structural
admissibility function. Start with the pure port, then add the original
effectful branch as a separate bounded profile; do not conflate their
semantics. Supply explicit mock effect bindings outside the Program. A source
translation diagnostic likewise belongs outside caller/receipt authority and
must state which source and target scope it covers.

Compiler owns code-string to Program. rpc.do should consume the same Program
through transport without knowing YAML or re-lowering it. The receiver owns
actual invocation, independently permitted effects, receipts and budget.
Digital Specs describes the contract; API.qa reports observations rather than
owning compiler/runtime.

First acceptance gate: one identical, versioned portable artifact in an
independent primitives-owned reference runner and in rpc.do over the local
registered Cap’n Web adapter. Match ordered traces and typed output; refuse an
unsupported operation/profile before effects; prove valid diagnostic does not
replace an independently valid receiver request. Equivalent YAML wrappers
may share normalized source; different normalized body with identical artifact
must receive corresponding new evidence. If the consumers require different
Program schemas or silent per-consumer compilation, call that a blocker, not
cross-repo success. MDXLD and arbitrary TypeScript remain future and separate.

## Independent audit matrix

1. Reuse the exact serialized Program text on both sides (test UTF-8 bytes
   within the authored envelope, not a reconstructed semantically equal tree).
   Bind format/profile, entry and export type, operation versions, and legitimate
   declared behavior bounds explicitly. A receiver may impose stricter budgets,
   but cannot relabel extra work or wider permissions as the same profile.
2. Compare canonical semantic events at the effect-call boundary
   `(sequence, versioned operation, arguments)` and terminal typed outcome.
   Actual backend adapter acknowledgments/batching can differ, and are not
   semantic calls. Record both kinds separately. A same output after a different
   ordered effect trace is *not* a pass.
3. Independently validate caller input and fixture output domain, and ensure
   no producer trace becomes permission. Reject an unsupported operation,
   wrong version/type/port, wrong artifact on a registered route, or invalid
   execution grant. Distinguish per-artifact preflight refusal from all-batch
   atomicity and from effects before a late dynamic error. In the historic
   branch fixture the preflight is a closed exact tree, not general type safety.
4. Keep digest/pin or exact byte identity separate from authentic provenance.
   Local matches only show observed artifact identity; a proof term, RPC ack,
   digest, or inferred input profile is not a reusable capability. Include
   uncertified but independently registered test artifact and valid certificate
   with wrong registration as separate controls once both integrations exist.

The reusable ledger probe `check-inline-branch-program-consumers.mjs` tests
only the original branch Program's independent primitives reference and rpc.do
interpreter, not the newer linked namespace version, not generic validation,
or source/route registration. Its trace boundary deliberately ignores the
simulated adapter's two acknowledgments. The existing Cap'n Web suite supplies
transport evidence separately. Avoid claiming new semantics from wrapping an
already interpreted result or by lowering separate artifacts for each consumer.
