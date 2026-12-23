---
'ai-workflows': minor
---

**If a tier of `DurableStep.cascade()` should be tried again after a failure, set
`tierConfig.<tier>.retries`.** Without it, a tier that fails or times out is now called once, and
the cascade goes to the next tier, or fails if there is none. Until now Workflows added its own
default of 5 retries, with growing waits, to each attempt. A failing tier was called 6 times, and one
with `retries: { limit: 2 }` 18 times, while the result reported 1 and 3 attempts. Each of those
calls could be a paid model call. No bindings, migrations or variables change.

To keep about the same number of calls, use:

```ts
tierConfig: {
  generative: { retries: { limit: 5, delay: 10_000, backoff: 'exponential' } },
}
```

`attempts` in the result and in the events is now the number of calls. One exception remains: if
Workflows itself is interrupted during a call, it can repeat that call without counting it.

In `TestWorkflow`, `model-cascade-test` calls two models and measures them, and
`ai-gateway-binding-test` returns `modelsCalled` instead of `usedAiGateway`, because a cascade does
not know whether a gateway is behind its AI binding.
