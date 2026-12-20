# Proposed convergence test: one linked Program, one effect trace

The current profiles are useful as contrasts, not as mutually substitutable
engines. One mixed batch proves wire coexistence; it does not prove a single
source can use their semantics together. Avoid a new semantic profile per
feature. Keep compatibility readers for old artifacts, but use one versioned
portable Program foundation for the next composed fixture. Capability flags
are **admission gates** against the same instruction meanings, not alternate
meanings. Cap'n Web negotiates and transports only; it does not link source,
choose cells, schedule jobs, or reimplement an instruction.

## Smallest composed witness

A hand-authored .mts entry statically imports a mutable value cell from an
admitted bundle module. It reads the alias, awaits one explicitly declared
fixture operation, calls a local function that updates the original cell,
then reads the same alias. An independent sibling observes once while the
entry is paused. No ambient host globals or external module resolution.
Use one off-format or conflicting import, one unsupported instruction
in an otherwise unreachable arm, and one invalid resume binding as
negative controls. Defer dynamic import in this fixture until the static
instance/cell/await composition holds; don't collapse dynamic-resolution
failure into static admission failure.

The canonical artifact is a linked plan with version, module/instance
identity, pinned import edges, distinct cell locations, semantic function
bodies with ordered operations, units of continuation, and declared effect
requirements. Keep source names and spans as debugging data; they
must not silently substitute for binding identity. The host assigns authority
and scope. The transport must not trust a submitted requirement as a grant.

## Required independent checks

1. **Frontend handoff.** Compare emitted JS and a known ordered module edge
   list against the authored TS fixture, preserving effect-only requests.
   Independently recognize the restricted emitted source (not a manifest
   produced by the same compiler) and check source locations/bindings,
   literal operations, and the ordered entry block against the actual IR.
   Match witness to exact emitted source/artifact. Reject retained effect
   drift and a copied value passed off as a live import.
2. **Linking and execution.** Relate the source environment to a shared cell
   allocated to this module instance, not to a process-global name. Record
   one initialization, the pre/post reads, one suspension, one authorized
   settlement, order of side observations, and terminal completion. The
   sibling's observations do not imply permission over the entry. No external
   call may be attempted during recognition, linking, validation, or before
   selecting a permitted instruction at execution.
3. **One artifact across boundaries.** A reference interpreter not using
   Cap'n Web and the in-process RPC target obtain the same artifact bytes,
   ordered settlement inputs and starting conditions. Compare outcomes,
   ordered trace and final linked cell; use an authored bounded native
   control where possible. Track pre-admission evidence versus actual
   dispatch, and value/language error versus transport or authority failure.
4. **Proof claims.** A local symbolic argument can relate source and target
   by cell identity, next instruction, trace prefix, and pending completion
   at each modeled transition. Prove rules separately: immutable import
   aliases, exactly one initialized cell per module instance, continuation
   at authorized next step, and ordered effect/observation trace. Subset
   witnesses and controlled tests do not prove the full JS checker, decoder,
   scheduler, compiler or durable ownership.

The seam stays useful if an implementation replaces a runner or transport:
the invariant is checked on the same artifact and trace. This sketch is a
review contract, not a package-placement decision or runtime shipped claim.
