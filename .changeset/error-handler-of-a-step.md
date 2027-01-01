---
'ai-workflows': minor
---

The error handler of a step in `workflow()` does what it says:

- `ctx.retry()` works after `parallel()`, `loop()`, `forEach()` and a condition: all of it runs again, also what succeeded. There was nothing to call, so the workflow went on without a result. It also keeps to the `timeout()` of the step.
- **Breaking:** `ctx.abort()` ends the workflow with its error, and so does an error that the handler throws. An error handler of the workflow gets it first. The handler was called 100 times, and then the workflow went on with the next step as if nothing had failed.
- **Breaking:** if `ctx.retry()` still fails after the handler was called 100 times, the workflow ends with the last error. It went on with the next step.
- A value that the handler returns after a failed `ctx.retry()`, which it caught itself, becomes the result.

The error handler of the workflow is no longer called with an error that it threw itself. The workflow ends with that error.

**Breaking:** After `ctx.abort()`, another error of the handler of a step, or the `timeout()` of the workflow, the error handler of the workflow knows the step in `ctx.currentStep`. An object that it returns is added to the results of the earlier steps, as after any other error, and without a value those results stay. After the `timeout()`, what it returned replaced them. Any other value, such as a text or a number, is the result itself.

After any other error of a step, a text or a list that the error handler of the workflow returns is now the result too. It was split up into its characters or items, such as `{ "0": "f", "1": "a" }`. A number or a boolean is still ignored there, and the results of the earlier steps stay.

In both cases, a `Map`, a `Date`, an `Error` or another object without fields of its own is the result itself. After any other error of a step, its content was lost.
