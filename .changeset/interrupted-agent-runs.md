---
'autonomous-agents': minor
---

The agent service ends a run whose Worker stopped during a model call. Before, the agent stayed `acting`, its step `in_progress` and its plan `executing`. Now the agent becomes `idle`, and the step and the plan become `failed`, 60 s after the last sign of life of that Worker. The `result` of the step gives the reason. Nothing is repeated, and a run that goes on has no limit of time.

- `AgentStateDO` now uses its alarm. **Breaking:** a subclass with an `alarm()` of its own must also call `super.alarm()`.
- An agent that two calls use at the same time stays `acting` until both have ended.
- Agents that were already stuck stay so until their next `execute()`.
