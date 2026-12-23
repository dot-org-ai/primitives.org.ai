---
'digital-tools': minor
---

Provider factories such as `createStripeProvider(config)` use their config: `initialize({})` takes every setting that it does not get from there. They ignored it before. A setting that you pass to `initialize()` comes first.
