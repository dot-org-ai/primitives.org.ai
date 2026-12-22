---
"ai-evaluate": minor
---

Stop one evaluation from changing the npm packages of the next. On one host, `modules` named `node_modules/<package>/...` were kept as the installed copy of that package, so later evaluations with the same `dependencies` ran them, including those of other callers. Such files now apply only to the evaluation that passes them. The package caches also compare the whole input instead of a short hash.
