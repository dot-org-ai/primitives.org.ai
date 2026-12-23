---
"ai-functions": minor
---

`cacheMiddleware({ store: 'disk' })` gives back the response time as a `Date` and the bytes of a file as a `Uint8Array`, as the model returned them. They came back as a string and a plain object. Existing cache files keep working.
