---
'ai-functions': minor
---

**Breaking:** `generate('lists', …)` throws when the model gives no lists in JSON. It returned an empty list for each category, or whatever else the JSON had.

A job of the batch adapter in memory names the `provider` that you chose. It always said `openai`.
