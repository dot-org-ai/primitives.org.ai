---
'ai-database': minor
---

**Breaking:** when the `AI` binding of `DatabaseDO` fails or returns no embedding, vectors of the built-in word table no longer stand in for the model. A semantic or hybrid search answers with status 500 if the model cannot embed the query. A record is stored without an embedding, so such a search does not find it until the model works again, and the logger gets a warning. `/embeddings/warmup`, `/embeddings/generate` and `/embeddings/batch` count such records in `errors`.

Older versions stored the vectors of the word table under the name of the model. `DatabaseDO` now recognizes them, deletes them when there is an `AI` binding, and makes real ones at the next search. This happens once for each type and needs nothing from you, but the model is asked for these records again. `/embeddings` returns the origin of each vector in the new field `source`: `ai`, or `mock` for the word table. Without an `AI` binding, the word table is used as before.

When two changes of a record overlap, its embedding is of the newer text, in `DatabaseDO` and in the memory provider. The older change could overwrite or delete it when it ended last, or store one for a record that was deleted meanwhile. `DatabaseDO` also deletes the embedding of a record that has no text any more.
