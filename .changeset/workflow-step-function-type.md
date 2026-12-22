---
'ai-workflows': patch
'digital-workers': patch
---

Type the step functions that `registerWorkflow` takes as `(...args: never[]) => unknown`. They were `Function`. Ordinary functions still fit, but a value typed as bare `Function` no longer compiles: give it a signature.

`CascadeContext` in `ai-workflows` and `OrgRole` in `digital-workers` are now type aliases. You can still extend them, but declaration merging no longer works. Nothing changes at runtime.
