---
'digital-workers': minor
---

The errors of `ask()`, `approve()`, `$.ask` and `$.approve` name every channel in `via` that could not be used, each with its reason. When only a transport is missing, `ask()` and `approve()` give the same reasons in the new field `pending.reason`.
