---
'ai-workflows': minor
---

A `StateMachineDurableObject` on a Durable Object needs no change.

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
120,000 small events moved in about a second. Code that
reads storage itself no longer finds `sm:<id>:events` and `sm:<id>:timers`, and `sm:<id>:snapshot` has
another form: call `getEvents()`, `getTimers()` and `getSnapshot()` instead.

**Do not go back to version 2.5.0 of the repository once a machine has started with this one.** That version, which was never on npm, cannot read the new form. It replaces the stored state by an error, and the machine loses its state. Version 2.4.0 has no state machines.
