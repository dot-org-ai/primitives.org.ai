---
'ai-functions': minor
---

The disk store of `cacheMiddleware()` skips a malformed entry and keeps the others. Before, it lost every entry after it, also from the file. The bytes of a `Buffer` come back unchanged, as a `Uint8Array`.
