---
"ai-workflows": minor
---

A natural language schedule that cannot be converted no longer fails with only a log line and then never runs.

- Without a converter from `setCronConverter()`, `registerWorkflow()` and `start()` throw. Set the converter before you register the workflow.
- When the converter fails or returns an invalid cron expression, the new `workflow.schedulesReady()` rejects. In `WorkflowServiceCore` the failure appears in `getErrors()`, the metrics and the error handler, and `retry()` converts the schedule again.
