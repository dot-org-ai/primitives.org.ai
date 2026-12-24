---
'ai-functions': minor
'digital-tools': minor
---

The JSON Schema of a tool no longer loses parts of what it was made from.

**Breaking:** `asTool().parameters` and `convertArgsToJSONSchema()` of `ai-functions` give another result for these `args`:

- A Zod schema, also as one of the fields, is converted. Before, the result described the Zod object itself.
- A JSON Schema without a `type`, such as `{ anyOf: [...] }`, `{ $ref: '...' }` or `{ properties, required }`, stays the same, also as one of the fields. So does a field such as `{ enum: ['a', 'b'] }` or `{ const: 1 }`. Before, each keyword became a field. So short forms are now read as a JSON Schema if they have a field `$ref` with one word, a field `anyOf`, `oneOf` or `allOf` with a list of objects, or the fields `properties` with only objects in it and `required` with a list.
- `{ type: 'The type of the order', id: 'The ID' }` has the fields `type` and `id`. Before, it was taken for a JSON Schema with an unknown type.

`asTool().parameters` always has `type: 'object'` if the schema has no type. A function that was loaded from storage has its arguments there. Before, it had none.

`ai-functions` needs `zod` 3.25.76 or later of version 3, as the AI SDK does, because older ones have no `zod/v4`. The schemas can be of Zod 3 or Zod 4, also of another copy of Zod than its own.

`toMCP()`, `listMCPTools()` and `toolInputSchema()` of `digital-tools` keep the `default` and the `examples` of a parameter. Of a Zod object they keep the description, the default and `.strict()`. `toMCP()` and `listMCPTools()` also keep `.catchall()`.

`defineTool()` of `digital-tools` no longer calls the functions in a Zod 3 schema, such as those of `refine()` or `transform()`. It called them with `undefined`, and an async one that threw then ended the process. **Breaking:** two kinds of fields change with this. `z.coerce.string()` is required now, and `z.string().optional().refine((value) => value !== undefined)` is optional. `ai-functions/zod3-json-schema` is new and exports `zod3ToJSONSchema()`, which both packages use.
