---
'services-as-software': minor
---

A question of a v3 service stays open until it is answered. Whoever starts to read `handle.events` later, or again after a lost connection, gets the open `clarification-needed` event first. Until now that reader never saw it. If two readers answer, the first answer counts.

**Breaking:** the invocation fails if nobody reads `handle.events` within five seconds after a question, whatever `clarificationTimeout` is. An iterator counts only after its first `next()`. A human step waited for the whole `clarificationTimeout` before, and with `0` for ever. Start to read the events right after `invoke()`. Once somebody has the question, only `clarificationTimeout` limits the wait: with `0`, call `handle.cancel()` to end it.
