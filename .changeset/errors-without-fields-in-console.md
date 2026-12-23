---
'ai-evaluate': minor
'ai-experiments': minor
'ai-providers': minor
'human-in-the-loop': minor
---

An error on the console no longer has all its fields. An HTTP client puts the headers of the request there.

- `human-in-the-loop` prints the name, message, stack, code, status and cause of what a channel, a handler or `onRequest` threw.
- The tracking backends of `ai-experiments`, and `createRegistry()` of `ai-providers` with `DEBUG`, print only the name and message, and the code and message of the cause.
- The sandbox of `ai-evaluate` passes an error that your code logs to the console of the host as its stack only, with the code and message of its cause. An error inside an object, such as `console.error({ error })`, still goes there whole. The `logs` of the result stay as they are.

The usual logins of addresses, such as `https://user:password@host`, are left out of these texts.

If `send` of `createBatchBackend()` fails with more than about 100,000 events, they are kept for the next time. They were lost.

The console of the static templates of `ai-evaluate`, also of the files `ai-evaluate/static/*.mjs`, now works as that of `evaluate()`: an error in `logs` has its text and not `{}`, and a circular object does not throw.
