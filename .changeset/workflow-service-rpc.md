---
"ai-workflows": minor
---

Complete the RPC surface of `WorkflowServiceCore`: create workflows from data with `createFromDefinition`, copy them with `clone`, `export` and `import`, and control them with `pause`, `resume`, `restart` and `getStatus`. Adds batch and delayed events, event subscriptions and history, state helpers, queries, introspection, error records with `retry`, and metrics. Stopping or destroying a workflow cancels its delayed events. Workflow history can now contain `lifecycle` entries.
