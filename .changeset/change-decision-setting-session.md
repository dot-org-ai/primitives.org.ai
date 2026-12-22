---
"business-as-code": minor
"autonomous-agents": minor
---

Add Change, Decision and Setting to `business-as-code`, and AgentSession to `autonomous-agents`.

`business-as-code/changes` opens a Change against base Versions, then merges or refuses it with an immutable Decision. The existing Decision Noun gains the fields this needs. `business-as-code/settings` resolves a value that a namespace sets, inherits or has locked. `autonomous-agents/session` records one run of an agent.
