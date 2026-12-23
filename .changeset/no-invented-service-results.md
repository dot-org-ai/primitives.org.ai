---
'services-as-software': minor
---

A service invocation no longer reports what did not happen.

- **Breaking:** a `Code` step whose `handler` is the name of an action fails the invocation. It passed its input on, which was then delivered as the result.
- **Breaking:** an invocation of a service with `evaluators` emits no `evaluator-signoff` events for them. It emitted an approval by each persona, though none was asked. **To have the output reviewed, run the panel yourself.**
- **Breaking:** a human step in `autonomous` mode asks nobody, so it emits no `evaluator-signoff` event any more. Its `cascade-progress` event has `skipped: true`.
