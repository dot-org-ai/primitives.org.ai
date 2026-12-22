---
'digital-objects': minor
---

A thing cannot be stored with an empty id. `create()` and `put()` of the memory provider, `NS` and
`DigitalObjectsService`, `POST /things`, and the import helpers throw a `ValidationError` (400 over
HTTP). Before, only `PUT /things/:id` and the batch routes did.

Leave out the id of `create()` to get a new one. A thing that is already stored under an empty id
can still be read, updated and deleted. An old snapshot, JSONL file or WAL that holds one stops with
this error when it is imported, so give that thing an id first.
