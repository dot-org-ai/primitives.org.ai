---
"ai-functions": patch
"ai-providers": patch
---

`decide()` returns the chosen option again. It failed on every call with
"AIPromise properties are read-only".

`embedText()` and `embedTexts()` work with AI SDK 6, which requires a list of
warnings from the embedding model.

Reading several properties of one `AIPromise` at the same time makes one model
call. Each property used to make its own call and could see a different answer.
