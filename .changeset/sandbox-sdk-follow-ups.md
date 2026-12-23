---
'ai-evaluate': minor
---

Fixes in the sandbox:

- An `Error` in the `logs` is its name and message, also inside an object. It was `{}`, so a failed handler of `on` or `every` gave no reason.
- With `sdk`, a promise that is rejected and that nobody handles is an error in the `logs`, if that happens before the script ends. A call such as `ai('hi')` without `await` failed without a trace.
