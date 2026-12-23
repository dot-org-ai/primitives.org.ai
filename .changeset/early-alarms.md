---
'ai-workflows': minor
---

A hosted workflow keeps its delayed events and schedules when the alarm of its Durable Object goes off before they are due. The object asked for an alarm at the time that had just gone off, which local `workerd` ignores, so they waited until something else called the object after a restart. The next alarm is now later by as much as the last one was early, so a clock that is behind costs one or two extra wake-ups for each event, however far behind it is. An alarm that goes off early once can make its event late by the same time.
