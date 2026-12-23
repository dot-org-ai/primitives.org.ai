---
'digital-objects': minor
---

**Breaking:** `bind()` of a `DO()` definition returns a copy that keeps its records in that storage only. It returned the definition itself, which used the storage that was bound last. Several Durable Objects of one isolate share a definition in a module, so this could go wrong:

- With `ctx.storage` of a Durable Object, the first object failed with "Cannot perform I/O on behalf of a different Durable Object" as soon as a second one had started.
- With a storage that keeps records in memory, one object read and changed the records of the other.

Use what `bind()` returns:

```ts
this.startups = Startup.bind(storage)
this.startups.create('acme', { name: 'Acme' })
```

Code that uses the definition itself after `bind()` still works while there is only one storage, also after that object restarts. After it is bound to a second storage, `create()`, `get()`, `put()`, `delete()`, `instances()` and `ready()` of the definition itself throw, also if you bind it again before each use.

To recognise an object after a restart, `bind()` stores a random ID under the key `$bound`. Do not copy that entry to another object. The `$` of an event handler or a migration also stays with its own storage. Records that you made before `bind()` stay in memory, and the definition does not show them after it. This is as before.
