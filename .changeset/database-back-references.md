---
'ai-database': minor
---

`await author.posts` returns the posts that point at the author when the schema says `author: 'Author.posts'`. It returned an empty array. Lists such as `tags: ['Tag.posts']` work too: `await tag.posts` returns every post with the tag. If several fields name the same back reference, such as `author: 'Author.posts'` and `editor: 'Author.posts'`, it holds the records of all of them, each once.

**Behavior change:** code that reads a back reference now gets records where it got none, and reads them from the provider. For a list, that is every record of the other type, read once and held in memory.

The read of a back reference starts when you await it, or call `then()`, `catch()` or `finally()`. It started as soon as the field was touched, so `{ ...author }` read every back reference. The value is still an instance of `Promise`, but not a native one: `util.types.isPromise()` returns false, and `structuredClone()` makes an empty object of it where it threw.
