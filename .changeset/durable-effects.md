---
'digital-objects': minor
---

Add `digital-objects/durable-effects`, which recovers the gap between an outside effect and its receipt. `createEffectRunner` records the intent and a budget reservation before a provider call and one outcome after it. A retry with the same key gives the same Action across processes, releases and routes. An unanswered call is repeated only while the provider deduplicates it. Otherwise the effect stays `active` with the reason `awaiting-evidence` until `reconcile` ends it.

`carryEffects` moves keys and budgets to a new owner and fences the old one. `auditEffects` replays the journal against the provider's statement and rejects a completion without outcome evidence.
