---
'digital-objects': minor
---

Hosts change nothing: no bindings, migrations or variables.

- `restoreSnapshot()`, `replayWAL()` and `importJSONL()` report the real cause, with the record, also
  if the provider fails with a timeout or another `DOMException`, or with a frozen error. The error
  has the same type, and the original is its `cause`.
- `importJSONL()` names the line that is not valid JSON, and no longer quotes its content. It skips
  empty lines, and counts them.
- `appendWAL()` and `NSClient` throw a `ValidationError` for data that is nested too deeply to be
  written as JSON, instead of a `RangeError`. As before, nothing is stored or sent.
