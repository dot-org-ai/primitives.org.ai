---
'ai-evaluate': minor
'ai-experiments': minor
'ai-providers': minor
'human-in-the-loop': minor
---

An error on the console no longer has all its fields. An HTTP client puts the headers of the request there.

- `human-in-the-loop` prints the name, message, stack, code, status and cause of what a channel, a handler or `onRequest` threw.
- The tracking backends of `ai-experiments`, and `createRegistry()` of `ai-providers` with `DEBUG`, print one line with the name and message.
- The sandbox of `ai-evaluate` passes an error that your code logs to the console of the host as its stack only. The `logs` of the result stay as they are.

The console of the static templates of `ai-evaluate` now works as that of `evaluate()`: an error in `logs` has its text and not `{}`, and a circular object does not throw.
