---
"digital-workers": patch
---

Acknowledging a message as `failed` now records it as `failed`. `AgentMessageBus.acknowledge` ignored the status and recorded every message as `acknowledged`. An acknowledgment made inside the message handler is also kept, where delivery used to overwrite it with `delivered`, and a failed message no longer turns into `expired`.

The `acknowledge()` helper accepts `failed` and an optional error message for the sender.
