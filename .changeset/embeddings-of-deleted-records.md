---
'ai-database': minor
---

A deleted record no longer leaves its embedding behind, and a later record with the same ID does not get it. This was so after a delete in Postgres and ClickHouse, after a cascade delete in `DatabaseDO`, and after a migration that deletes records. In memory, a record that a `deleted` handler created again lost its embedding.

`POST /schema/migrate` of `DatabaseDO` now also deletes the embeddings of the texts that the SQL changed. The next search or list makes them again, with calls to the model. If the SQL also writes a new embedding, set its `updated_at`, or it is deleted. A migration reads every record that has an embedding twice.

Embeddings that older versions left behind stay until you delete them:

- `DatabaseDO`: the next migration deletes them all, also one that only runs `SELECT 1`. A new record with the ID deletes that one.
- Postgres: `DELETE FROM aidb.embeddings e WHERE NOT EXISTS (SELECT 1 FROM aidb.things t WHERE t.ns = e.ns AND t.id = e.thing_id)`
- ClickHouse: `DELETE FROM aidb.embeddings WHERE (ns, type, thing_id) NOT IN (SELECT ns, type, id FROM aidb.things)`

**Breaking:** in Postgres and ClickHouse, a delete now needs rights on the table `embeddings`, if there is one: `SELECT` and `DELETE` in Postgres, `ALTER DELETE` and `ALTER UPDATE` in ClickHouse. Without them it throws, and the record stays.

Vectors in a Vectorize index are still yours to delete: the adapter only reads them.
