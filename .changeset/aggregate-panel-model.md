---
"services-as-software": minor
---

Require an explicit model for `aggregate-single-call` evaluator panels. One
call cannot follow several persona hints, and the panel used `sonnet` without
saying so. Set the new panel-level `modelHint`, or `model`. In
`parallel-multi-call` mode, `modelHint` applies to personas without their own.

Compatibility: `EvaluatorPanel.define` now throws for an aggregate panel with
neither field, including one that only received a model through `run()`. To
keep the previous behavior, set `modelHint: 'sonnet'`.
