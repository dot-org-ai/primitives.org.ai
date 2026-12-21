# Candidate continuation substitution invariant

Scope: an authored evaluation parks at a cleanup await with a pending body completion. This note is a proof obligation for the next structural witness, not a theorem or authority design. Receipt validity below is an assumption supplied by the receiver's independent admission and ownership checks; neither a witness nor a replay journal creates a receipt.

## Relation

A source checkpoint and target frame are related when:

1. Their current binder and lexical owner maps agree through a capture-avoiding, scope-respecting injective renaming. An owner in a nested scope must not be substituted by an equally spelled outer owner; abrupt control labels name binding identities, not display names.
2. They model the same dynamic key `(owner, activation, lexicalSite, occurrence)` under the relation. Strictly separate static lexical site from dynamic visit count, and use activation as a separate coordinate even when site/occurrence and reply payload coincide.
3. The pending body completion is structurally related (kind, related payload, and, for break/continue, related target). Initialized cells are related in the environment; uninitialized cannot stand in for a successful undefined value. The next continuation and ordered lexical cleanup/unwind stack correspond. A structural certificate must check these rules on its static tree, while a dynamic replay checks the realized frame separately.
4. Prior admitted observations correspond and may not be removed or repeated by substitution. No output is projected solely from a parked frame.

## One-step obligation

Under related frames, for one independently admitted corresponding receipt:

- If no live key matches, transition is *absent*; it cannot become a catchable language error, publish, or consume a different continuation/reply. A stale or foreign key is a negative case even if it names the same source label or carries the same scalar.
- If keys match and cleanup completes normally, preserve the pending body completion. If cleanup completes abruptly, discard that pending completion and use the cleanup completion, including its lexical target where applicable. Equality of payloads must not absorb differences in kind, target or origin. Then dispatch to the exact lexical owner, not a dynamic nearest-name guess.
- The related delivered step appends the same projected observation and consumes the same key once. Fresh same-site scheduling produces a fresh occurrence under the correct activation, with the same prior frame preservation; any newly issued authority still comes from the receiver, never from the translation witness.
- Replacing a continuation by another *related* continuation under a capture-avoiding owner renaming preserves the next projected step. Replacing a frame by a genuinely different activation/occurrence is not substitution under this relation. For composition across a prefix, induct on admitted steps; account separately for internal steps omitted by the observation projection and establish they cannot block required progress or duplicate effects.

## Executable control vs proof gaps

The dependency-free finite executable compares separately written source/target transition functions across all 16 dynamic keys, 25 pending/cleanup-kind pairs and two admissible-label sets (12,800 cases; 704 modeled transitions). It rejects mutants ignoring any dynamic-key field and preserving body completion over abrupt cleanup. It maps invalid delivery to no transition, not a promise about APIs. It does not formalize a runtime identity store, generation/increment, queues or capture substitution, arbitrary scopes, or authentication. Fresh occurrence, ordered effect prefix, and live program→frame relation require separate executable bridge and proof. Scope recheck found no proof kernel; nothing installed.
