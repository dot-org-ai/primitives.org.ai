---
'ai-functions': minor
---

- **Options of `decide`** follow the same rule as the values in a template: an `Error` is its name and message instead of `{}`, a `Map` or a `Set` has its content instead of `{}`, and an instance of a class without `toString()` or `toJSON()` is `[object Object]`, because its fields can hold a secret. Use `{ ...user }` or single fields to compare those.
- **Breaking:** an option of `decide` that is a function, or that has one in it, now throws. It was `undefined`, or was left out.
- **`is` and `list` in a batch:** in `.map()` with flex or batch processing, they give a boolean and an array, as without it. They gave the text of the model, such as `"true"`. An answer that is empty or neither is a failed item, also when `.map()` asks immediately: `.map()` throws, with the `results` of the others.
- **Fields in `.map()`:** a function in the callback asks the model for the fields that the callback reads. It asked for one field `result`.
- **Breaking:** `.map()` gives what the callback returns, with the answers in it, as documented: `` list`ideas`.map((idea) => ({ idea, viable: is`${idea} is feasible` })) `` gives objects with `idea` and `viable`. It gave `{ op_0, op_1 }`, or for one function only its answer. Arrays, fields of an answer, other promises and a map in a map work too. A callback that returns nothing still gives the old form. The `results` of an error have the same objects, without the answers that failed.
- A result that cannot be used no longer sends a flex batch a second time.
- **`undefined` in a template** is no text in every function, as in `parseTemplate`. In `ai`, `write`, `is`, `list` and others it was the word "undefined". `null` stays "null", and a field that another answer does not have still throws.
