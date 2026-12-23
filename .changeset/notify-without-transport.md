---
'digital-workers': minor
---

**Breaking:** `notify()` no longer reports a message as sent on a channel that has no registered transport. It only wrote the message to the console and returned `sent: true`. **If you call `notify()` without transports, you now get `sent: false`**, and `delivery` has the status `failed` with the reason for each channel. The message is still logged. Register a transport, for example with `createSlackTransport(…).register()`, or pass `transports`. In a test, register a handler that returns `{ success: true, transport }`.

With `fallback: true`, such a channel no longer ends the search: `notify()` goes on to the channels that do have a transport. Before, `via: 'slack'` without a Slack transport counted as sent, and a working email transport was never used.
