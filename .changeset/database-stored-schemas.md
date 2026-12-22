---
"ai-database": minor
---

`DatabaseDO` stores schemas and migrations. `POST /schema` sets the schema,
fills defaults into existing records, and takes the next version.
`GET /schema`, `/schema/version`, `/schema/history` and `/schema/migrations`
read them back. `POST /schema/diff` and `/schema/validate` check without
changing anything. `POST /schema/migrate` runs a SQL migration.

Once a schema is set, inserts and updates of its types are validated. A record
that breaks the schema gets HTTP 400, and a repeated `@unique` value gets 409.
A failed schema change or migration leaves nothing behind. Objects without a
stored schema accept the same records as before.
