---
'digital-tools': minor
---

New: `toolInputSchema(tool)` gives the input of a tool as JSON Schema, with the type of each parameter. `toMCP()` and `listMCPTools()` use it, so they keep what a parameter declares without `type`, such as `enum`, `anyOf` or a Zod schema.
