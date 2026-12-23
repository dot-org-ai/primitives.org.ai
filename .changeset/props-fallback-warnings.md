---
'ai-props': minor
---

- When props could not be made and the `fallback` is used, a warning with the reason goes to the console. The fallback looked like generated props before, also when a required prop was missing.
- An `EventBridge` warns once for each type of event that has no handler, for up to 1,000 types. Such an event is dropped, and acknowledged if it came from a queue, which only `debug` showed.
- With `debug`, `EventBridge` shows only the message of an error of a handler, because its other fields can hold secrets.
