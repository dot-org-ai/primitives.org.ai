---
'human-in-the-loop': minor
---

`evaluateEscalation()` and `batchEvaluate()` never escalate a notification (`kind: 'notify'`), because nobody has to answer it. One that could not be delivered stays `pending`, and was escalated like a request without an answer.
