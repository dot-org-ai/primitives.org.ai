---
'ai-functions': minor
'digital-workers': minor
'autonomous-agents': minor
---

The Workers of `digital-workers` and `autonomous-agents` are smaller, because they no longer ship parts of `ai-functions` that they do not use. Bundled and compressed:

- `digital-workers/worker`: 19 KB instead of 1,667 KB
- `autonomous-agents/worker`, only the service and the Durable Object: 5 KB instead of 1,666 KB
- `autonomous-agents/worker` with `agentAsWorker()`, which needs the model providers: 384 KB instead of 1,668 KB. A Worker that also imports `Agent` from `autonomous-agents` does not get smaller yet.

New: `ai-functions/schema` with `schema()` and `SimpleSchema`, for code that needs only those.

A test that mocks `ai-functions` to replace the model of `autonomous-agents` must mock `ai-functions/generate` now.
