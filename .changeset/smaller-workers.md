---
'ai-functions': minor
'digital-workers': minor
'autonomous-agents': minor
---

The Workers of `digital-workers` and `autonomous-agents` are much smaller, because they no longer reach the code sandbox of `ai-functions`, which has a large WebAssembly file. The compressed upload of `wrangler deploy --minify` with `nodejs_compat`:

- `digital-workers/worker`: 24 KB instead of 5,417 KB
- `autonomous-agents/worker`, only the service and the Durable Object: 9 KB instead of 5,416 KB
- `autonomous-agents/worker` with everything, also as the `main` of a Worker: 408 KB instead of 5,419 KB. `agentAsWorker()` needs the model providers.
- `agentAsWorker()` with `Agent` from `autonomous-agents`: 439 KB instead of 5,462 KB

All of them now also build without `nodejs_compat`. Calls to a model through the model providers, such as those of `agentAsWorker()`, still need that flag.

New: `ai-functions/schema` with `schema()` and `SimpleSchema`, for code that needs only those.

**Breaking:** a test that mocks `ai-functions` to replace the model of `digital-workers` or `autonomous-agents` must mock `ai-functions/generate` now. Change this before you run such a test: the old mock has no effect any more, so if the key of a provider is set, the test calls a real model, which costs money.
