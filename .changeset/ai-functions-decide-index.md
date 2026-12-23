---
'ai-functions': minor
---

**Breaking:** `decide` throws when the model does not give the number of one of the options. It returned `undefined`. Its stream now also ends with the option, not with the raw answer of the model.

A field of a field of a promise, such as `` ai`a book`.author.name ``, and a field of the option that `decide` chose no longer resolve to `undefined`.
