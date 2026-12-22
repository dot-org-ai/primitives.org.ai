---
"ai-workflows": patch
"digital-objects": patch
---

- Workflows: storing an artifact under a key that exists replaces it on every database provider.
  Providers that reject duplicate ids made it fail.
- Digital objects: the ai-database adapter rejects `create()` for an id that exists. The memory
  provider replaced the record.
