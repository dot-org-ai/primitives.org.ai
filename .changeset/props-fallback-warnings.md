---
'ai-props': minor
---

- When props could not be made and the `fallback` is used, a warning with the reason goes to the console. The fallback looked like generated props before, also when a required prop was missing.
- `EventBridge` warns once for each type of event that has no handler. Such an event is acknowledged and dropped, which only `debug` showed.
