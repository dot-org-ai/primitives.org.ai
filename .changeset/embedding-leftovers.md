---
'ai-database': minor
---

**Breaking:** `DatabaseDO` no longer compares embeddings of different models.

- After `POST /config/embeddings` changed the model, semantic and hybrid searches by meaning leave out the embeddings of the earlier model, and the logger gets a warning. The header `X-Records-Left-Out` has their number. `GET /embeddings?entity_type=` still returns them, each with its `model`, and does not count them in the header. Before, searches compared them with those of the new model, or the search failed when their lengths differ. The embedding of a record is made again when the record is updated or its embedding is requested. `POST /embeddings/warmup` makes all of a type again. A search does not, because that can be many requests to the model.
- The model that you set stays after a restart of the object. It went back to the default. If you set another model with an older version, set it again: until then, searches leave out its embeddings.
- When the `AI` binding is gone but the records of a search have embeddings of a model, the search answers with status 500 and says so. It gave scores without a meaning. Add the binding again, or replace the embeddings with those of the word table with `POST /embeddings/generate`. Until then, `POST /embeddings/warmup` counts those records in `errors`.

In the memory provider, a record whose text was removed no longer keeps the embedding of the old text. This also deletes an embedding that you stored with `setArtifact()` if its `metadata` has a `text`.
