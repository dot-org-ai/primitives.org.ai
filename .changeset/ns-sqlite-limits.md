---
'digital-objects': minor
---

Update the Worker that hosts `NS`. Until then the failures below stay. No bindings, migrations or
variables change.

**One thing with more than 1,000 nested levels no longer breaks the queries of its noun.** SQLite
cannot read such JSON, so `list()`, `search()`, `find()` and `exportPage()` with a `where`, and
`list()` with an `orderBy`, failed for every thing of the noun. `NS` now checks and sorts such things
itself and gives the same answer as the memory provider. This includes things that are stored
already. A sorted `list()` with an `offset` reads its rows twice, to look for such things.

**Data can have as many levels as fit into a record.** From about 6,000 levels on, `NS` stored a
record, but failed with status 500 for every answer over HTTP that held it, so it could not be backed
up either. Such records can be read again. The exception is data that JavaScript cannot write as JSON
without a stack overflow, such as thousands of levels in an object with a key like `'1'`. `NS`
refuses it with a `ValidationError`, over HTTP with status 400, and stores nothing.

`restoreSnapshot()`, `replayWAL()` and `importJSONL()` name the record in the error if the provider
refuses it. A snapshot from one kind of storage can hold a record that is too large for another. The
restore stops there, as before. Snapshots are stored without indentation, which makes them smaller.

- A `where` can have any number of fields. More than 48 text or number fields failed until now.
- A `where` or an `orderBy` can name a field of any length. A name of tens of thousands of
  characters failed.
- `listActions()` accepts a list of more than 100 statuses, which can only be repeats.
- Data that is too large for one record throws a `ValidationError` that says so, over HTTP with
  status 400 instead of 500. As before, nothing is stored, and a batch stores nothing at all. A
  Durable Object documents 8 MB for a row, and local development stops at about 2 MB.
