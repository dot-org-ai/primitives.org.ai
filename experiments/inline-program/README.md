# Inline Program boundary spike

This is an experimental fixture, not syntax ratification, a complete GraphDL
parser, or a package. A YAML reader extracts one inline TypeScript body as
plain data. The sibling RPC experiment compiles that body via its existing
TypeScript AST compiler. In this experiment the portable semantics admit one
versioned, closed program profile and pinned operation identities. The
reference interpreter has no RPC or compiler dependency.

The selected operation and ordered effect trace must agree with the fixture
expectations through both implementations; unknown instructions even in a
nonselected arm reject before dispatch. This is finite conformance evidence,
not formal verification of arbitrary translation or a deployed runtime.

Reusable Program semantics and verification obligations can live here or in
the owning specs once accepted. A language-neutral Program need not depend on
Cap'n Web. Source lowering should have a separate upstream-facing interface;
wire encoding, negotiation and dispatch belong to the RPC adapter. The
experimental compiler adaptation does not settle its final package placement.
