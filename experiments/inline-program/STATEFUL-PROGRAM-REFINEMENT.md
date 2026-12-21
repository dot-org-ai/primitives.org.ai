# Stateful Program cut: private heap and intrinsic queue refinement

Source owns one class instance and observes an approved scalar before awaiting.
The same instance survives the intrinsic suspension. Success permits an
approved own-field write and bounded array/default body; rejection retains
the prefix and leaves the original field unchanged, without the post-await
body or result. There is no live array iterator across this await.

An independent relation needs normalized phase/PC and site/occurrence; one
allocation mapped from the source variable to the actual target heap identity;
exact own shape and field; raw actual argument count and present undefined,
separate from defaulted formals; ordered observation prefix and result-port
absence/readiness. Absence is not scalar zero or a successful named result.
The native control can compare true JS reference identity but does not expose
portable PC or job IDs. The reference model derives from admitted operands,
while the adapter should project actual linked steps, not reconstruct a
history from final output.

Prefix is observed once. A successful resume writes only the same allocation;
the separate settlement, if exposed by the runtime, makes results public.
Rejection never fabricates a post-await operation. Wrong owner/phase is an
invalid transition, not a catchable source error. A useful counterexample
keeps all outward observations unchanged while selecting another initialized
allocation; this requires an actual shape the cut admits, or stays model-only.

Same bytes across two independent interpreters establishes agreement for
tested artifacts, not normalized source equivalence or checked translation.
Proof, bytes, and replay history grant no authority, and no persistence,
custody or exported raw heap claim follows from these controls.
