---
'ai-functions': minor
'digital-workers': minor
'autonomous-agents': minor
---

The Workers of `digital-workers` and `autonomous-agents` no longer ship the model providers of `ai-functions`. Bundled and compressed, 19 KB instead of 1,667 KB for `digital-workers/worker`, and 5 KB instead of 1,668 KB for a Worker that uses only the service and the Durable Object of `autonomous-agents/worker`. One that uses `agentAsWorker()` still needs the providers.

New: `ai-functions/schema` with `schema()` and `SimpleSchema`, for code that needs only those.
