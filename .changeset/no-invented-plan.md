---
'autonomous-agents': minor
---

**Breaking:** `AgentServiceCore.plan()` throws when there is no model, or when the model fails or gives no valid plan, for example with a `description` that is no text or `dependencies` that are no list of texts. It returned four fixed steps, such as "Execute the main task", as if they were a plan for the goal. The agent keeps its old plan.
