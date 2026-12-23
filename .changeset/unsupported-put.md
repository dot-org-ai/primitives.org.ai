---
'digital-objects': minor
---

`NSClient` throws the new `UnsupportedError` (`code: 'UNSUPPORTED'`) from `put()` and `exportPage()` if the NS Worker is too old for them. It was a `ServerError` with the code `SERVER_ERROR`, like any other failure. `UnsupportedError` extends `ServerError` and has the same message and status. It tells that nothing has changed, so that a caller can safely store the thing in another way.

For `put()`, only the answer that NS gives for an unknown route counts. For `exportPage()`, any answer with the status 404 counts, also one because `baseUrl` is wrong.

**Breaking:** `NSClient` refuses the ids and names `.` and `..` with a `ValidationError`, before it sends anything, because an address cannot have them. `create()` stored such a thing, but nothing could read, change or delete it by its ID. `put()` said that the NS Worker is too old.
