---
'digital-objects': minor
---

`NSClient` throws the new `UnsupportedError` (`code: 'UNSUPPORTED'`) from `put()` and `exportPage()` if the NS Worker is too old for them. It was a `ServerError` with the code `SERVER_ERROR`, like any other failure. `UnsupportedError` extends `ServerError` and has the same message and status. It tells that nothing has changed, so that a caller can safely store the thing in another way.
