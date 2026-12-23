---
'services-as-software': minor
---

A `cost-incurred` event has the new field `costUsd`: what the step cost in US dollars, exact also below a cent. Use it to add up costs and to compare them with a limit. The error of `invoke()` for `budget` now says so.

`cost` is as before, and its docs now say that its amount is not in cents, as that of every other `Money`. It is in millionths of a cent, so `100_000_000n` is 1 US dollar. If you read it as cents, a call of $0.018 looks like $18,000, and a limit of $1 is reached at once. Code that makes such events itself, for example in a test, must add `costUsd`.
