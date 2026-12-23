---
'services-as-software': minor
---

**Breaking:** `EvaluatorPanel.define()` throws for `signOffPolicy: 'weighted'`, and the type no longer has it. Personas have no weights, so the panel counted a majority instead. Use `'majority'` for the same result.
