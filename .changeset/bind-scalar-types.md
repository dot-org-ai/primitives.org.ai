---
"@graphdl/core": minor
---

Add `bindScalarTypes(graph, types)` to resolve named scalars to their primitive
storage types without adding relationship edges. The original `Graph(input)`
behavior and explicitly declared relationships are unchanged.
