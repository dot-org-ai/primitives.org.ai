---
'ai-database': minor
---

`DatabaseDO` deletes the embedding of the old text when the model cannot embed the new one, also if both texts have the same short hash, such as `0O` and `10`. The record was still found by its old text.
