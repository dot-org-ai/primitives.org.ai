---
'ai-database': minor
---

`maxGenerated` limits how many records one `create()` may generate for references, not counting the record itself: `DB(schema, { maxGenerated: 100 })`, or in the options of one `create()`. There is still no limit unless you set it.

If the required `->` references alone need more, `create()` rejects before the first model call. Otherwise it counts searches, lists and the cascade as it goes, rejects before the call that would go over, and undoes what it stored. The calls until then are paid for. It also applies to `resolve()` of a draft.
