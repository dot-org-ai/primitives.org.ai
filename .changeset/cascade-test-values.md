---
'ai-workflows': minor
---

The scenarios of `TestWorkflow` report what happened: the timeout scenarios run a tier that really
takes too long, and the tier metadata has the measured times and attempts. The scenarios
`ai-gateway-cache-test` and `ai-gateway-caching-test` are gone, because a cascade does not know
whether AI Gateway answered from its cache. An instance with such an ID now gets the default result.
