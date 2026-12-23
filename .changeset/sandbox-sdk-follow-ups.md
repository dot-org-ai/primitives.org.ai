---
'ai-evaluate': minor
---

Fixes in the sandbox:

- An `Error` in the `logs` is its name and message, also inside an object. It was `{}`, so a failed handler of `on` or `every` gave no reason.
