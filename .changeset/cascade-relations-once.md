---
'ai-database': minor
---

`generateCascade()` no longer records its relations again when a cascade runs a second time in Postgres, ClickHouse or Durable Objects. Their actions got a random ID, and now get one made from the verb and both entities. The roles are not part of it, so the first `initiator` stays.

Relations that an older version stored are found and not stored again. For this, one more query runs for each parent and kind of child, but only if both have a short ID of an older version. Repeats that are already stored stay, so delete them yourself if you count relations.

`commitBatch()` of ClickHouse skips an action that is stored with the same `id`, verb and subject, and does not count it in `actionsInserted`. That of Postgres looks at the `id` alone. **Breaking:** so a second `commitBatch()` in ClickHouse with the same action and a new `status` is ignored. It added a row. This is one read for up to 200 actions with an `id`, or fewer if their texts are long. Two calls at the same time can still store an action twice. An action whose `id`, verb and subject together are longer than about 200,000 bytes is stored without this check, so a repeat of it is stored again. If you write an adapter with `recordAction()` but no `commitBatch()`, it now gets the `id` of a relation: store it, and throw an error with "already exists" if you have it.
