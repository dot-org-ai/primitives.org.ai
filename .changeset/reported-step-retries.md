---
'ai-workflows': minor
---

**If you set `tierConfig.<tier>.timeout` in `DurableStep.cascade()`, it now applies.** It was ignored
until now, and the tier had its default timeout. Remove it to keep the default. If `timeouts.<tier>`
is set too, that one wins, as before. No bindings, migrations or variables change.

`metadata.retries` of a `DurableStep` or a `TopologicalExecutor` step without a `retries` setting is
now 5 inside a Cloudflare Workflow. It said 0, but Workflows makes 5 retries by default. How often a
step runs has not changed. If a step must run once, such as a paid model call, set
`retries: { limit: 0 }`. The documentation of `StepConfig` and of the `ai-workflows/durable-execution`
adapters names the defaults, and says that `limit` counts retries on Cloudflare and total attempts
elsewhere.

`metadata.attempt` of a `DurableStep` that you `run()` yourself is now the number of the attempt. It
was always 1, also during a retry.

In `TestWorkflow`, `fast-slow-model-test` calls the models that it reports.
