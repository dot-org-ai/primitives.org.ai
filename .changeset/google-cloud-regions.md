---
'ai-functions': minor
---

`findModelPricing()` knows the path of a Claude model on Google Cloud, such as `projects/p/locations/us/publishers/anthropic/models/claude-opus-4-5@20251101`. From Claude 4.5 on it counts the 10% that the regional and multi-region endpoints cost more than the global one. A bare model ID does not show its region and has the list price.
