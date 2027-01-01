---
'services-as-software': minor
---

A `cost-incurred` event has `estimated: true` when the provider reported neither the tokens nor the cost of a model call of the step. The amount is then a guess: a call without any usage counts as $0.001, as before. Until now nothing told such an amount from a real one.
