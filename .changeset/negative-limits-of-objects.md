---
'digital-objects': minor
---

**Breaking:** a negative `limit` or `offset` throws a `ValidationError` in every provider, as in ai-database. With `NS`, a negative `limit` gave every record, also above the highest limit. The memory provider left out records at the end, and with a negative `offset` it started from there.
