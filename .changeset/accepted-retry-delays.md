---
'ai-workflows': minor
---

No bindings, migrations or variables change.

**Steps with these settings now retry in a Cloudflare Workflow, so they can run more often than
before.** Some versions of Workflows failed such a step after its first call, or without a call:

- `retries` with `delay: 0`. Without a `delay`, the adapter of `ai-workflows/durable-execution`
  filled in 0, so `ctx.step(name, { retries: { limit: 1 } }, …)` had the same failure.
- `retries` without a `delay` in a `DurableStep`, `ctx.do()`, `DurableGraph` or
  `TopologicalExecutor`. Newer versions refuse even `{ limit: 0 }`, so the step did not run at all.
  It now gets the 10 seconds that Workflows documents. In local development with Miniflare, a retry
  without a `delay` waited 1 second until now.
- A `delay` or `timeout` in a short form, such as `'500ms'` or `'30s'`.

`attempt` in a step of a `TopologicalExecutor` or `DurableGraph` is now the number that Workflows
gives, so it does not start again at 1 after a restart of the Worker. A version of Workflows that
gives no number is counted in memory, as before.
