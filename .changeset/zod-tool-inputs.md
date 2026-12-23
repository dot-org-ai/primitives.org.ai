---
'digital-tools': minor
---

`defineTool()` with a Zod schema now describes the real input. It gave agents, MCP clients and catalogues one parameter `input` with an empty schema. A Zod object now has one parameter for each property, with its type, description, default and whether it is required.

**Breaking:** a schema of Zod 4 throws. Pass `z.toJSONSchema(schema, { io: 'input' })` instead. Code that reads the single `input` parameter of a tool with a Zod object must read the parameters by name. The handler still gets its input as before, and the schema is not used to validate it.
