---
'ai-database': minor
---

`DatabaseDO` no longer keeps the embedding of the old text when a record is restored with `/events/rebuild` or filled in with a default of a new schema. The record was still found by its old text. A restored record that still has an embedding is embedded again at once, as after an update. A deleted one has none after the restore, and the next search makes it. After a schema change, the next search or list embeds the changed records, which are calls to the model. An unchanged text keeps its embedding.

Embeddings that are wrong already are not found by this. `POST /embeddings/generate` makes all of a type again.
