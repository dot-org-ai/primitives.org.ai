---
'ai-functions': minor
---

**Breaking:** `read()` and `browse()` now fail with a clear "not supported yet" error. `read()` asked a model for the content of a URL that the model could not open, and `browse()` returned an object with empty methods, so both gave you made-up data. Fetch the page yourself and pass its text to another function.
