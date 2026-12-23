---
'ai-database': minor
---

`create()` refuses required `->` references that form a cycle, such as `A: { b: '->B' }` with `B: { a: '->A' }`, if it would have to generate them. It throws a `ValidationError` that names the cycle, before it generates or stores anything. If only a list or a search leads to the cycle, it throws when it gets there and takes back what it stored.

**Behavior change:** with generation off, this failed with "Maximum call stack size exceeded". With generation on, it stored about ten records, the last of them without fields. To create such a record, pass an existing one for the reference, or make one of the references optional.

A chain of more than ten required references is now generated to its end. It stopped there, with a record without fields.
