---
'ai-evaluate': minor
---

The sandbox passes an error inside an object or list, such as `console.error({ error })`, to the console of the host like an error on its own: as its stack, with the code and message of its cause. In a value that has such an error, what is more than 10 levels deep is left out.

If a handler of `on` or `every`, or a promise that nobody handles, throws an object that is not an `Error`, the console of the host gets only its message, code and status. The `logs` of the result stay as they are. An object without an error that your code logs itself still goes to the host whole.
