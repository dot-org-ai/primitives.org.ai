---
'ai-functions': minor
---

- **Options of `decide`** follow the same rule as the values in a template: an `Error` is its name and message instead of `{}`, a `Map` or a `Set` has its content instead of `{}`, and an instance of a class without `toString()` or `toJSON()` is `[object Object]`, because its fields can hold a secret. Use `{ ...user }` or single fields to compare those.
- **Breaking:** an option of `decide` that is a function, or that has one in it, now throws. It was `undefined`, or was left out.
- **`is` and `list` in a batch:** in `.map()` with flex or batch processing, they give a boolean and an array, as without it. They gave the text of the model, such as `"true"`. The result is `undefined`, with a warning in the log, if the model gave no such answer.
- **Fields in `.map()`:** a function in the callback asks the model for the fields that the callback reads. It asked for one field `result`.
