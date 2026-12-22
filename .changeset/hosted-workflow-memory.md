---
'ai-workflows': minor
---

Hosted workflows use less memory. The history of each keeps its latest 10,000 entries, or about
10 MB if that is less. **Entries beyond that are deleted at the next change.** The Durable Object
releases workflows that were not used lately, and no longer reads history for `listByName()`,
`listByStatus()`, `getAggregateMetrics()`, `destroy()` and `clear()`.

To run `WorkflowStateDO` locally, use Wrangler 4.35 or later, which has `ctx.storage.kv`.
