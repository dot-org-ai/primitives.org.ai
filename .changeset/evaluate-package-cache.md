---
"ai-evaluate": minor
---

Stop one evaluation from changing the npm packages of the next. On one host, `modules` named `node_modules/<package>/...` were kept as the installed copy of that package, so later evaluations with the same `dependencies` ran them, including those of other callers. Such files now apply only to the evaluation that passes them. A package install that had a warning, such as a failed download, is no longer cached, so one failure does not repeat for later evaluations. The package caches use a SHA-256 of the whole input instead of a short hash, and hold at most 48 MiB together, so a set of packages over 32 MiB is installed anew each time.
