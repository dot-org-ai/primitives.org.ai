---
'ai-database': minor
---

A migration refuses steps that lose data or do nothing, before it changes a record. The result has the reason in `errors`.

- `renameField` with the same old and new name. It deleted the field from every record.
- `renameField` to `$id`, `$type`, `createdAt` or `updatedAt`, which the provider sets itself. The value was lost. With the RDB adapter, also to `id`, `type`, `_created_at` or `_updated_at`, which are columns of its own.
- `renameField` or `removeField` of `$id`, `$type`, `createdAt` or `updatedAt`, and `changeType` of `$id` or `$type`.
- A `transform` that returns a promise. `changeType` stored `{}` for every value, and `transformData` changed nothing. Load what the transform needs before you run the migration.

Migrations that already ran are not checked, so they do not stop later ones.
