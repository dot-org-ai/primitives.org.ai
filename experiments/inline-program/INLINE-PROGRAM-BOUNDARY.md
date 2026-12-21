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
