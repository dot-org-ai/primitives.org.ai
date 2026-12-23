---
'ai-workflows': minor
---

No bindings, migrations or variables change. A `StateMachineDurableObject` on a Durable Object needs
no change. If you pass your own object as `DurableObjectStorageLike`, it now needs `transaction()`
and `get()` with a list of keys; without them, starting or changing a machine throws.

**A state machine in a Durable Object no longer stops when its event log is full.** The whole log
was kept in one stored value. Once that value reached the storage limit, every later event and timer
failed. Each event now has its own entry, and `getEvents()` still returns all of them.

An existing machine moves its log the first time that it starts, in one transaction, and keeps its
state and timer deadlines. This also frees a machine whose log is already full. Code that reads
`sm:<id>:snapshot` from storage no longer finds `events` there: call `getEvents()` instead.

If you deploy the previous version again, machines keep their state and timers, but that version sees
an empty event log and numbers new events from 0. Nothing is lost: when this version runs again, it
adds those events to the end of the log and renumbers them.
