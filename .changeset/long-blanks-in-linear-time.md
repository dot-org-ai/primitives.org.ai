---
'ai-evaluate': minor
'ai-workflows': minor
'digital-objects': minor
---

Security: a very long run of blanks no longer keeps the processor busy for many seconds in a script given to `evaluate()`, in a label in a chart given to `fromMermaid()`, or before the sign or type in a field of a digital object, as in `The age (number)`. A description with a dozen `|`, several blanks between them, and then a comma could take minutes. The results do not change.
