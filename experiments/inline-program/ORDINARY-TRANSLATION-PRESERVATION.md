# Scope of ordinary translation preservation

This is a reviewable inductive argument about a model, not a machine-checked
implementation theorem. Predecessors: rpc.do `e3366ce141567bc5decc9bd49286b5acb36fc0ff`,
`59aade0027b82f1341b1b1b8d065c1ce264f4e14`, selected declaration only.
No parser, linker, runner, receiver policy, or ECMAScript spec implementation is proved here.

## Judgments

Types are Num, Bool, and Cpl. The source grammar has decimal literals, one
formal, one named local read (after initialization), binary numeric addition
and comparison, lazy conditional, and body forms `const l = e; return v`
or `const l = e; try { throw r } finally { return v }`. The target grammar
is independently interpreted, not implemented as a call back to the source
evaluator: number literal, argument slot 0, lexical slot by exact name,
add/less, choose, let, protected throw-number, and finally-return.

An environment pair is related when source formal and target argument slot 0
have the same numeric value, the source local and target name have the same
presence, and when bound their numeric values agree. Presence is not inferred
from truthiness. Locals are absent during initialization. Let extends both
environments with equal values using fresh local identity, not module lookup.

The model numeric carrier may be defined in either of two precise ways:
(1) JS Number operations with exact IEEE Number observations (compare using
SameValue where observation distinguishes sign/NaN), projecting independently
through both evaluators; (2) the target's bounded safe-integer semantics, where
an inadequate run budget or out-of-range executed primitive does not become a
catchable source throw. To compare the current runner with *native JS*, require
a valid admitted argument and budget, and require every **executed** addition
to stay safe. An untaken arm need not have safe evaluated arithmetic.
Numeric type alone is insufficient: outside this exact entry contract,
JS computes a Number for MAX_SAFE_INTEGER + 1 while a safe-integer model
rejects it. The historical /1-/2 runner explicitly admits integers from
0 to 3 (signed negative zero also satisfies that predicate); literals are
bounded at 9999 and AST nodes at 20. A conservative arithmetic bound even
with duplicated local reads is (21 * 9999) * 21, far below the safe-integer
limit. Budget validity remains a separate entry condition. Mathematical Int
as a stand-in needs a signed-zero representation or a domain/observation
that excludes that distinction.

The observation relation records numeric/Boolean values including signed zero,
selected conditional branch if instrumented, and, for the abrupt body, pending
throw followed by final return. Runtime administrative markers such as frame IDs
are outside this model. It is not sufficient to compare final outputs alone.

## Structural inductive argument (all related typed environments)

For each checked source↔target derivation, do induction on its tree; child
induction hypotheses are quantified over **all** related environments.

- Decimal and formal leaves are equal by the literal rule and initial environment
  relation. Local reads agree by boundness and value on the corresponding lexical
  name. There is no local lookup in the initializer.
- Add and compare apply the child hypotheses left then right. Addition agrees
  because identical admitted numeric operands use the same operation. Comparison
  yields equal Boolean. A bounded overflow is an explicit model boundary, not a
  language-level replacement completion.
- Select applies the guard hypothesis first. Equal Boolean chooses the same
  designated child; apply only that hypothesis at runtime. The relation still
  validates both children structurally, regardless of the evaluated valuation.
- Let applies initializer IH before extending scope; the equal fresh local
  values reestablish the relational invariant. Apply body IH in the extended
  environment. No local name read can bypass lexical initialization.
- Throw applies the argument IH and constructs the same typed pending Throw.
  Finally-return first evaluates that protected derivation, then its own
  result derivation in the same local scope. The latter yields Return, which
  replaces the pending Throw with its value. It is not equivalent to skipping
  protected evaluation, even when the final Return happens to agree.

Thus the model observations agree for every related typed environment satisfying
the stated resource and numeric preconditions. This argument does not verify a
JS implementation, prove that native JS implements the projection, certify a
parser, or grant any authority. The current executable verifier checks tree
shape, rule and immediate correspondence; its recomputed certificate is
evidence, not an authority grant or trusted proof kernel. To turn the argument
into a theorem, define typed safe primitives and two semantics in a proof
kernel, prove the derivation relation implies the observational equation, then
separately establish parser and evaluator correspondence from actual code.

## Counterexample and negative control

With initializer `const slot = n + 0`, the two returns
`n < 3 ? n : slot + 1` and `n < 3 ? n : slot + 2` agree at argument 2:
both return 2 without evaluating the differing branch. They disagree at 3:
4 versus 5. An output-only validator would accept this accidental match.
A correct derivation check refuses cross-pairing even when the tested argument
agrees. Equal at *all* inputs is not by itself a valid witness either: a target
can be extensionally equal yet have changed the typed protected-throw trace.
