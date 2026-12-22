---
"business-as-code": minor
---

Add `createDollar` and `$.extend()`, so one `$` carries the money members, the workflow members and typed extensions. `createDollar({ workflow })` binds a workflow and gives handlers the extended `$`. `createDollar({ remote })` uses an injected client such as an `rpc.do` proxy. The default `$` keeps its finance members and gains `extend`. Also available at `business-as-code/dollar`.
