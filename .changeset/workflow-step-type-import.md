---
"ai-workflows": patch
---

Fix `ai-workflows/worker` failing to load in Workers. It imported the `WorkflowStep` type as a value, which `cloudflare:workers` does not export.
