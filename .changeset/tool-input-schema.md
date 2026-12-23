---
'digital-tools': minor
---

New: `toolInputSchema(tool)` gives the input of a tool as JSON Schema, with the type of each parameter. `toMCP()` and `listMCPTools()` use it, so they keep what a parameter declares without `type`, such as `enum`, `anyOf` or a Zod schema. Of a parameter with a schema of Zod 4 only the description is left. Declare `z.toJSONSchema(schema, { io: 'input' })` to keep its type.

`defineTool()` with an optional Zod object as its input now gives the parameters of the object, and no longer a single one named `input`.
