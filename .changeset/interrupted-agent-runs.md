---
'autonomous-agents': minor
---

The agent service ends a run whose Worker stopped during a model call. Before, the agent stayed `acting`, its step `in_progress` and its plan `executing`. Now the agent becomes `idle`, and the step and the plan become `failed`, 60 s after the last sign of life of that Worker, or up to about two minutes if the object itself was away. The `result` of the step gives the reason. Nothing is repeated, and a run that goes on has no limit of time.

- `AgentStateDO` now uses its alarm. **Breaking:** a subclass with an `alarm()` of its own must also call `super.alarm()`. The object has only one alarm, and a run sets it to an earlier time. So `alarm()` of a subclass can run before its time, and must set its own alarm again if it still needs one.
- An agent that two calls use at the same time stays `acting` until both have ended.
- Agents that were already stuck stay so until their next `execute()`.
