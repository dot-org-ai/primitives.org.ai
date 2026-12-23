---
'ai-database': minor
---

Types only: the classes and bindings fit the types of Cloudflare.

- `Service<DatabaseService>` has `open()`, and `DurableObjectNamespace<DatabaseDO>` compiles. Before, the first had only `fetch()` and `connect()`, or failed to compile.
- A `VectorizeIndex` or `Vectorize` binding is a `VectorizeIndexLike`, so `createDOSqliteAdapter({ vectorize: env.INDEX })` needs no cast. For this, `values` of a `VectorizeMatchLike` can also be a `Float32Array` or `Float64Array`.
