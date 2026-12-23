---
'ai-database': minor
---

**Breaking:** when the `AI` binding of `DatabaseDO` fails or returns no embedding, vectors of the built-in word table no longer stand in for the model. A semantic or hybrid search answers with status 500 if the model cannot embed the query. If it cannot embed a record, the record is stored without an embedding, and the logger gets a warning. A semantic search does not find that record until the model can embed it. A hybrid search finds it only by its words.

A search or list stops asking the model after three records in a row that it cannot embed, and leaves out such a text for five minutes, unless it changes. The next one goes on with other records. `/embeddings/generate` and `/embeddings/batch` always try all. They and `/embeddings/warmup` return how many records have no embedding in `errors`.

Older versions stored the vectors of the word table under the name of the model. With an `AI` binding, `DatabaseDO` deletes them the first time that you search, list or read the embeddings of a type, together with those of an older text. **The first search or list of a type makes them again, with one model request for every 50 records, one after another. With many records this can take minutes.** Call `/embeddings/warmup` for each type after the update, before users search. If it stops half-way, call it again: it goes on where it stopped. `GET /embeddings` without a type leaves such records out until then.

`/embeddings` returns the origin of each vector in the new field `source`: `ai`, or `mock` for the word table. Without an `AI` binding, the word table is used as before.

Embeddings are made with fewer requests: up to 50 records with each, and once if two searches need the same ones.

When two changes of a record overlap, its embedding is of the newer text, in `DatabaseDO` and in the memory provider. The older change could overwrite or delete it when it ended last, or store one for a record that was deleted meanwhile. `DatabaseDO` also deletes the embedding of a record that has no text any more.
