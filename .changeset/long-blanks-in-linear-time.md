---
'ai-evaluate': minor
'ai-workflows': minor
'digital-objects': minor
---

Security: a text with a very long run of blanks no longer keeps the processor busy for many seconds. This was so for a script given to `evaluate()`, a label in a chart given to `fromMermaid()`, and the description of a field of a digital object. A description with a dozen `|` and then a comma, such as `a | b | c, or none`, could take minutes. The results do not change.
