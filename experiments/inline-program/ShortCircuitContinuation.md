# Short-circuit continuation preservation, abstract model

**Mathematical argument for the model only.** This is not a kernel-checked
proof, compiler validation, or proof about the production implementation.

## Model and assumptions

Values form a set V with fixed total predicates truthy and nullish.
Every nullish value is falsy; there is no user code, coercion, or
external call in either predicate. An expression is a value, a language
throw, an observation followed by an expression, a uniquely labeled
await, or (L\mathbin{op}R) with op in {&&, ||, ??}. An await emits no
observation by itself: it requests its label, suspends, and accepts a
subsequently supplied matching resolve or reject. Rejection is a
language throw and no handler lies in this grammar. Each syntactic await
occurs at most once because there are no loops or calls. If a mismatched
reply is offered, both semantics reject that input without a transition;
this is label matching within the model, not a custody or security claim.

Define \(take(op,v)\) as \(truthy(v)\) for &&, its negation for ||,
and \(nullish(v)\) for ??. The source first evaluates L; if that
evaluation returns v, it evaluates R exactly when take is true,
and otherwise returns v unchanged. A throw from L propagates.
An observation appends exactly its event to a list prior to proceeding.

The target uses a control stack. A binary expression pushes frame
\(Branch(op,R)\) and evaluates L. On receiving a returned value,
the frame is popped and either starts R or re-emits that same value by
the predicate above; on throw it is popped and propagates the same throw.
Pausing retains the current label together with all pending frames.
Await and observation transitions otherwise match the source.

## Theorem and argument

For each finite source expression e, and each finite sequence of reply
attempts, source execution and evaluation of its structurally lowered
target expression have the same ordered observable event prefixes,
suspension labels, and terminal value/throw if reached. More strongly,
each matched pause pair gives the same observable behavior for every
suffix of attempted replies. Administrative target frame/branch steps
are unobservable. The theorem compares partial executions, including
too few replies; it does not require successful termination.

Prove the stronger statement by structural induction on e, uniformly
for an arbitrary related enclosing continuation. In the value and throw
cases, both pass the same terminal completion to that continuation.
In the observation case both append the identical single event and the
induction hypothesis applies to the remaining subexpression. In the
await case both expose the same label and preserve the related outer
continuations. For any next reply attempt, a mismatch changes neither
state; a match invokes the related outer continuations with the same
value or throw. Finite induction on attempted mismatches before a match
(or the end of input) handles this case without a termination assumption.

For the binary case extend the related enclosing continuation with
the source's “decide when L completes” continuation and the target's
Branch frame. These are related: throw is propagated unchanged; return v
takes the same predicate branch, forwarding v unchanged or starting R
with the old outer continuation. The induction hypothesis on L therefore
gives identical prefixes and paired suspensions before either decides.
If both reach R, the induction hypothesis on R supplies the conclusion
under the old continuation. No right-hand observations or awaits can
appear in the bypass or thrown-left cases because neither branch rule
enters R. List concatenation preserves the observation order across
both subexpressions and across resumed segments.

## Trust and missing correspondence

The predicates, source relation and target frame rules are assumptions
of this handwritten model; no proof kernel checked this document.
`bounded-continuation-native.mjs` supplies finite differential evidence
for hand-authored pure fixtures (including pending left then selected or
skipped right), using existing Node and a separately coded reference
frame machine. Node, the fixture scripts, frame model and assertions
are trusted for that finite check. This does not show that TypeScript
parsing, GraphDL lowering, portable runtime checkpoints, budget aborts,
or wire protocols refine these abstract rules.
