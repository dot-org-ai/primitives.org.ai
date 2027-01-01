---
'ai-evaluate': minor
---

**Security:** `outboundRpc` is also asked for the requests of a `facet`. They followed only `fetch`, and could go to the network without it.

- The requests of the facet fail between evaluations, and when the facet runs in another isolate than `evaluate()`.
- A facet restarts when `outboundRpc` is another function, and only its SQLite storage is kept. Pass the same function each time, in the same isolate, to keep it running.
- Evaluations of one `sandboxId` that run at the same time need the same `outboundRpc` function, as they need the same `fetch` policy. Otherwise calls of the facet fail. The error now also names `outboundRpc`, `limits` and the compatibility settings.
