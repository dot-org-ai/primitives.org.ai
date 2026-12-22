---
'ai-workflows': minor
---

A refused call to a hosted workflow changes nothing. Before, a failed `restart()` or `import()`
could leave part of its change behind, and a delay past the year 2189 stayed pending and made
later calls to other workflows fail. Such a delay is now refused.

`import()` accepts a history of any length, and refuses one with an entry that has no known type,
name or timestamp. It also refuses these in `WorkflowServiceCore`.

If the due events of one hosted workflow cannot be stored, those of the others are still sent.
