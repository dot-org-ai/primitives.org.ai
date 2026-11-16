---
'ai-database': minor
'ai-providers': minor
'ai-functions': minor
---

Find-or-create with a judge, ready for a real workload (the APIs.Directory reconcile of 3,700 products).

- **ai-database, stores.** A type's `$key` is a unique (type, key) index in every SQL store and `$index` fields are expression indexes; `findByKey()` is one probe and `list({ where })` filters in SQL. Relationships are indexed from both ends. New SQLite store shared by D1 (`createD1Provider`), Durable Objects (`createDurableObjectSqliteProvider`) and local SQLite, on DatabaseDO's tables. `migratePostgresSchema` / `migrateSqliteSchema` key existing databases and report keys minted twice. Postgres `list(where)` no longer applies the filter after `LIMIT`.
- **ai-database, the gate.** Closed choice per type; `runOrdered` over a growing pool, resumable; decision ids are the proposal's identity (records written by resolve-1 are recomputed once), reused while inputs, step and judge are unchanged, with `staleBecause`, runner-up and per-option probabilities; exact keys compare definitions (`keyMatch`), names fold case and plural, `nameMatch` per type; review overrides (`overridesFrom`); `mergeRecords` / `undoMerge` re-point relationships atomically with a reversible log; `recordReview`, `reliabilityTable`, `floorFor`; `subjectText` / `describeRecord` carry definition, usage context and aliases. Steps with `dependsOn` and version, and a resumable generation log.
- **ai-providers.** Judges take `question: { kind: 'choice' }`; `DecisionTransport.maxOptions`. One spend ledger and response cache (`ai-providers/ledger`) charged by judges and embedders; offline embedder and judge (`ai-providers/offline`). `JudgeBudget` is deprecated in favour of the ledger.
- **ai-functions.** `generateObject` charges the ledger and caches by content when given one; `normalizeUsage`.
