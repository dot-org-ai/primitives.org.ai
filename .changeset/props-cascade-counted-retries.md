---
'ai-props': minor
---

**If a tier of `DurableCascadeExecutor` should be tried again after a failure, set
`tierConfig.<tier>.retries`.** To keep about the old number of calls, use:

```ts
tierConfig: {
  generative: { retries: { limit: 5, delay: 10_000, backoff: 'exponential' } },
}
```

Without it, a tier that fails or times out is now called once, and the cascade goes to the next tier,
or fails if there is none. Until now Workflows added its own default of 5 retries to each attempt. A
failing tier was called 6 times, and one with `retries: { limit: 2 }` 18 times, while the result
reported 1 and 3 attempts. Each of those calls could be a paid model call. `createDurableCascadeStep()`
changes in the same way. No bindings, migrations or variables change.

`attempts` in the result and in the events is now the number of calls. One exception remains: if
Workflows itself is interrupted during a call, it can repeat that call without counting it.
