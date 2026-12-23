---
'services-as-software': minor
---

`verify()` with `emitToCascadeEventLog: true` writes no output to the action log that a person refused or has not approved. A `clarification-needed` event is there without the `output` of its request, and a `preview-available` event has its `payload` only if the invocation delivered. If you ran `verify()` with an earlier version, look for such outputs in the `verify-step` actions, and delete those that must not be there.
