---
'digital-workers': minor
---

**Breaking:** `decide()` and `askAI()` of the worker service (`digital-workers/worker`) now throw when the worker has no `AI` binding, and when the AI fails or gives no usable answer. `decide()` returned the first option with the reasoning "Selected based on analysis" and a confidence of 0.7. `askAI()` returned "Simulated AI response", "I cannot provide an answer at this time.", or, for a schema with `colors`, three fixed colors. With a schema, `askAI()` now also throws when the answer is not JSON, where it could return the text. `alternatives` holds only scores that the AI gave.
