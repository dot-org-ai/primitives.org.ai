---
"business-as-code": minor
---

Reconcile supplier bills, sponsor credits and authorized draws with `replaySettlement`. A bill is collected once despite retries or a competing invoice, and one order settles under one sale. A collector can collect only from proceeds it holds. The seller cannot be an observer, and no party confirms, cancels or returns its own movement. A supplier cannot cancel or return a payment of its own bill. Credits keep assigned, pending and funded amounts apart, and only an authorized advance permits a draw on gross revenue. `settlementBookEvents` projects confirmed movements into postings for `replayBooks`.
