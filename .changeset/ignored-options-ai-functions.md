---
'ai-functions': minor
---

**Breaking:** these options had no effect, and the types no longer have them:

- `bypass` of `CacheOptions`, the options of `set()`. To ask again, use `bypass()` of the function that `withCache()` gives, or `get(params, { bypass: true })` of `GenerationCache`.
- `assignee`, `timeout`, `webhook` and the options of `generate()` in `HumanOptions`, which is now another name for `HumanRequestOptions`. `ask`, `approve` and `review` ask nobody. To ask a person, use `digital-workers` or `human-in-the-loop`.
- `serviceName` and `serviceVersion` of `withTelemetry()`. Set them in your telemetry provider.
