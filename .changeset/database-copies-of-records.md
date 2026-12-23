---
'ai-database': minor
---

`update()`, `upsert()`, `set()`, `create()` and `draft()` now accept a changed copy of a record that was read, such as `db.Job.update(id, { ...job, title: 'New' })`. Until now this replaced the ids of its references with `{}`, also of those that did not change, so that reading them failed. The ids were lost.

- A reference, or a whole record such as `await job.team`, is stored as its id. Fields of that other record are not saved. To change it, update it itself.
- Relations that are only loaded, such as `['<-Job.team']`, are left out.
- **Behavior change:** an empty object in place of a reference is refused, because it has no id. `{ ...job.team }` gives one. Pass `job.team`, or `{ ...(await job.team) }`.

This does not repair stored records. To find damaged ones, look for relation fields that hold an object in place of an id, or a list with such objects. In this version, such a field reads as `null`, and awaiting such a list throws a `ValidationError`. The ids of `~>` fields, and of `->` lists, can still be in their relations: `related(type, id, field)` of the provider gives them as they were when the record was created. With the Durable Object, the `previousData` of the update event that damaged the record has all of them. To repair a record, update the field with the id: `db.Job.update(id, { team: teamId })`.
