---
'digital-tools': minor
---

The result of `createToolExecutor().execute()` no longer has `error.details` in its JSON or in copies, such as `{ ...result.error }`, `structuredClone(result)` or a result that is sent over RPC. It is the whole value that the tool threw, which can hold secrets such as request headers. You can still read `result.error.details` on the result itself.
