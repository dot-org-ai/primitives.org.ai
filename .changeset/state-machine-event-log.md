---
'ai-workflows': minor
---

No bindings, migrations or variables change. A `StateMachineDurableObject` on a Durable Object needs
no change.

**Breaking: `DurableObjectStorageLike` has more methods.** This concerns you only if you pass an object
of your own instead of the storage of a Durable Object. It now needs `get()` with a list of keys, and
`transaction()`, whose argument has `get()` with a list of keys, `put()` with an object of entries and
`delete()`. Without them, starting or changing a machine throws. It no longer needs `put()` and
`delete()` outside the transaction.

**A state machine in a Durable Object no longer stops when its event log is full.** The whole log
was kept in one stored value. Once that value reached the storage limit, every later event and timer
failed. Each event now has its own entry, and `getEvents()` still returns all of them.

An existing machine moves its log the first time that it starts, in one transaction, and keeps its
state and timer deadlines. This also frees a machine whose log is already full. In our tests a log of
120,000 small events moved in about a second. Code that reads
`sm:<id>:snapshot` from storage no longer finds `events` there: call `getEvents()` instead.

If you deploy the previous version again, machines keep their state and timers, but that version sees
an empty event log and numbers new events from 0. Nothing is lost: when this version runs again, it
adds those events to the end of the log and renumbers them.
