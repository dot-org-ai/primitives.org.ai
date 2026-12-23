---
'@org.ai/types': minor
'digital-workers': minor
'digital-tasks': minor
'autonomous-agents': minor
---

The services on Workers AI write a warning when `WORKERS_AI_CONTEXT_WINDOW` is not a number of tokens.

- A long prompt gets a longer answer, because the services count about 3 bytes of ordinary text for each token instead of 2. Long runs without a space, such as hex and base64, still count 2.
- The error of a failed request says whether the model is the default or was chosen with `WORKERS_AI_MODEL`.
