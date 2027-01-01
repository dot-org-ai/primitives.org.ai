---
'ai-functions': patch
---

A function that is stored again in `DigitalObjectsFunctionRegistry` no longer keeps optional fields that its new definition leaves out, such as an old `code`, `system` or `model`. Before, they came back after a restart. In the storage, such a field is `null`. If you also run ai-functions 2.6.0 on the same storage, it gives such a field as `null` instead of leaving it out.

A function that was stored again with an older version can still have such fields. Store it once more to remove them.
