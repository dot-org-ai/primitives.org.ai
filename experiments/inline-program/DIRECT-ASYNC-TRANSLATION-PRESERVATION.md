# Direct async callable: one static derivation and a conditional step refinement

Version target: the selected declaration of the ordinary direct scalar async
fixture at `d044e387e440bcff19e54fcd5c2016dd1bc028a8` and its impending
structural certificate. This is a model statement with reviewable proof
obligations, not a machine-checked theorem. It is independent of the existing
closed two-owner executable matrix.

## Static claim

A source factory initializes captured cell c from literal seed; the returned
closure binds a formal a, finishes `const r = await pause(1)`, and returns
`c += (e)`. Its caller observes the initial scalar in exported cell q, awaits
that closure once, writes q on success and observes it. Source binding names
are pairwise distinct; r is absent before fulfillment and not a catchable value
on rejection. The target has the matching factory definition, capture slot,
formal/reply operand selectors and caller destination cell, and exactly one
site numbered 1 in the direct-closure graph with no handler.

Expression rules (source AST → independently projected target operand) are
literal → number, formal → argument read, await binder → reply read, ordered
sum → add, ordered numeric less-than → less, conditional → choose. Each leaf
and child position is checked, including the dormant arm. A scope relation
maps *lexical* a and r to the distinct operand names. Maintain a constant
static owner/site relation for c and q; declaration spelling is not a dynamic
identity or activation key.

Induction on the paired typed expression derivations: literals match; scope
agreement supplies equal input at read leaves; ordered children match in sums
and comparisons; equal guards select the same child, then apply only its
hypothesis in execution. Therefore for every related initialized scalar
environment in the *declared* admitted domain, the numeric result and ordered
selected reads agree. This claim is conditional on the same numeric operations
and executed range guards on both sides. Use JS Number SameValue for observation
when a permitted domain includes signed zero. The historical finite tests
specifically used replies 0 through 9; they do not establish the implementation
for all wider numeric values. If proof claims a larger bound, derive its
safety separately from the bounds on operand literals, argument, reply, and
captured seed; no unbounded additions or arbitrary environment extensions.

## Dynamic refinement with an independently admitted delivery

Let projections relate (A) the source initialized c, a, q and saved continuation
with (B) the actual target frame's capture, formal, visible q and awaiting
site. Related frames also have a correspondence between their *receiver-issued*
activation and occurrence coordinates, and between previously appended
observations. The current fixture projects owner and occurrence, not an
independently exposed activation token; do not assert an observed activation
mapping where the runner supplies none.

Use only a delivery the receiver has already admitted for the matching live
request. Proof of preservation then splits independently of the static
certificate:

1. Park: no r or side effect from e; q remains at its initial value and the
   later caller observation has not happened.
2. Fulfilled delivery: bind r to the related delivered scalar. The expression
   lemma relates the selected branch, reads, and result. The capture update is
   applied once; when the separate caller resumes it writes the same q and
   appends the same observation. Publication of importer exports also requires
   the actual linked conditions; selected-module certification excludes sibling
   success and global job scheduling.
3. Rejected delivery: never bind r or execute e; c and q are unchanged;
   propagate the typed reject through the caller with no success publication.
4. Stale, foreign, absent, duplicate, or otherwise inadmissible delivery:
   no semantic transition is offered by the model. The receiver's rejection
   (which may occur before scheduling) is not a user-level catchable error or a
   successful empty result.

The resulting diagram commutes on this projected trace assuming the backend
honors admission, queue, and target evaluation rules. No statement compares
native to hidden portable jobs as if native exposed the same labels. Relation
includes prior observation prefix, so equating end scalars cannot erase a
changed pre-pause write or realize the untaken continuation.

## Why diagnostic evidence has no authority

The certificate domain is source spans, target paths, lexical binders, static
site and proof rules. None is a live receiver receipt. Its judgment only
returns a related static pair, not credentials, a queue mutation or an invocation.
The dynamic simulation requires admission as a separate premise not derivable
from that judgment. Keeping receipts outside the proof's codomain is necessary
but not alone sufficient for implementation security: verify the actual
receiver and transport separately. A genuine valid diagnostic for the correct
source can coexist with refused delivery at the wrong occurrence; conversely a
receiver can run its separately admitted artifact without submitting this optional
diagnostic. Already-observed local controls provide this discrimination, not
proof against arbitrary transport behavior.

## Executable checks to keep distinct

The exact historical commuting-square model compares **111** scripted runs
(110 fixed-domain combinations plus a replay control), **six** projected frame
transitions each, **666** comparisons as already recorded, and four finite-table
mutants. This is exact for tested rows and order only. It neither proves the
structural induction nor derives authority from successful testing. The next
audit should hand-construct a well-typed proof term independent from any proposal
generator, then change only an untaken arm that diverges on another reply;
change the await binder/owner/site separately; and test stale receipt with the
unchanged correct artifact and valid static certificate. A new structural
certificate must not pretend to establish suspension authenticity or
whole-module/host behavior.
