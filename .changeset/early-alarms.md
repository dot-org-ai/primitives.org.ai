---
'ai-workflows': minor
---

A hosted workflow keeps its delayed events and schedules when the alarm of its Durable Object goes off before they are due. The object asked for an alarm at the time that had just gone off, which local `workerd` ignores, so they waited until something else called the object after a restart.
