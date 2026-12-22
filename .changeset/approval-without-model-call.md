---
"autonomous-agents": patch
---

`approve()`, `executeApproval()` and `agent.approve()` no longer call a model. Each request paid for a generated approval form, discarded it and returned `pending`. They still return `pending` and never treat a model's output as a decision. To deliver a request and collect a decision, use `approve` from `digital-workers`.
