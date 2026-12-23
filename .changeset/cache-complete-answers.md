---
'ai-functions': minor
---

`cacheMiddleware()` keeps only complete answers. A stream that broke off was kept too, so every new try got the same error from the cache for 24 hours. The same goes for an answer that was cut off at the limit of output tokens: it came back also with a higher `maxTokens`, which is no part of the key.

Not kept are answers that were cut off or ended with an error, and streams that closed before their end, had an error, or ended without a reason. If your cache has such an entry already, the model is asked again. A provider whose streams never give a reason is asked each time.
