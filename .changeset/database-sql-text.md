---
"ai-database": minor
---

**Security fix.** Some text from callers became part of the SQL instead of being sent as a value.

- Postgres `queryActions()` put the names of the `role` filter into the query. Someone who could
  choose a role name could change the query and read the actions of other namespaces.
- `ClickHouseDurableProvider` did the same with its namespace, and with the `status` and `limit` of
  `listActions()`.
- The `schema`, `database` and vector size options of the Postgres, ClickHouse and docs-rels helpers
  went into SQL unchecked, as did `embeddingModel` in `createMigrationSql()`.

**Action required** if you let callers choose any of these: upgrade.

**Behavior change:** these now throw instead of sending a query: a `schema` or `database` that is not
one identifier (use double quotes for a name such as `"my-schema"`), a vector size that is not a
positive whole number, and an unknown status, priority, limit or date in `ClickHouseDurableProvider`.
On ClickHouse, `queryActions()` finds nothing for a role whose value is not text. It ignored that
filter before.
