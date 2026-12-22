---
"ai-database": minor
---

**Behavior change:** a failed model call no longer stores placeholder text. `create()`, `resolve()`,
cascades and natural language queries now reject with `AIGenerationError`, and `cause` holds the
original error. The message says whether no model is configured or the call failed.

Code that ran without model credentials and relied on the placeholders now rejects. To keep
placeholders, turn generation off with `configureAIGeneration({ enabled: false })` or
`DB(schema, { aiGeneration: { enabled: false } })`. Each record then lists the affected fields in
`$placeholderFields`.

- A rejected `create()` removes every record it stored, and the message names any it could not
  remove.
- `stopOnError` now defaults to `true`, even with `onError` set. With `stopOnError: false` the
  cascade goes on, and the returned entity lists what failed in `$errors`.
- `create()` now calls the model for the records behind required `->Type` and unmatched `~>Type`
  references. Some of these always got placeholder text before, even with a model configured.
- Children made by a cascade no longer store `_pending_*` fields or generate a required reference
  twice.
