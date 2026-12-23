---
'digital-objects': minor
---

Update the Worker that hosts `NS`. Until then the failures below stay. No bindings, migrations or
variables change.

**`NS` now refuses data with more than 1,000 nested levels.** `create()`, `put()`, `update()`,
`createMany()` and `updateMany()` throw a `ValidationError`, over HTTP with status 400. SQLite cannot
read such JSON, so one such thing made `list()`, `search()`, `find()` and `exportPage()` with a
`where`, and `list()` with an `orderBy`, fail for every thing of its noun. A thing that is stored
already still does. Find it with `exportPage('things')` without a filter, and delete or replace it.
Restoring a snapshot or replaying a WAL that contains one now stops at it.

- A `where` can have any number of fields. More than 48 text or number fields failed until now.
- A `where` or an `orderBy` can name a field of any length. A name of tens of thousands of
  characters failed.
- `listActions()` accepts a list of more than 100 statuses, which can only be repeats.
- Data that is too large for one record throws a `ValidationError` that says so, over HTTP with
  status 400 instead of 500. As before, nothing is stored, and a batch stores nothing at all. A
  Durable Object documents 8 MB for a row, and local development stops at about 2 MB.
