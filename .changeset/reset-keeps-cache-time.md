---
'ai-props': minor
---

`resetConfig()` keeps the time of a `configureCache()` that ran after `configureAIProps({ cacheTTL })`. It replaced it with the default. Without a `cacheTTL`, `configureAIProps({ cacheTTL: undefined })` no longer makes it do so either.
