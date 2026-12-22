---
"@org.ai/types": minor
"ai-workflows": minor
---

Make `WorkflowContextType` the canonical workflow context and add the `DollarExtension` type. `ai-workflows` derives its `WorkflowContext` from it, and `EventHandler`, `ScheduleHandler` and `EveryProxy` accept an optional context type. In `ai-workflows/durable-execution`, the per-run context is now `DurableRunContext`. `WorkflowContext` remains there as a deprecated alias.
