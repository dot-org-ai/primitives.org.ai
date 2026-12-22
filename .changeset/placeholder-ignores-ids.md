---
"ai-database": minor
---

The placeholder generator no longer looks for keywords in UUIDs, which the memory provider gives
to records. One that happened to contain `b2b` gave a record the description of a business product.
Ids that you choose yourself are still searched. No action is needed.
