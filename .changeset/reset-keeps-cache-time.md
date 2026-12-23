---
'ai-props': minor
---

`resetConfig()` keeps the time that `configureCache()` set. It replaced it with the default if `configureAIProps({ cacheTTL })` ran before. Without a `cacheTTL`, `configureAIProps({ cacheTTL: undefined })` no longer makes it do so either.
