---
'digital-tools': minor
---

`toMCP()` and `listMCPTools()` keep what a JSON Schema for the input of a tool says beside its `properties` and `required`, such as `anyOf`, `additionalProperties` or `$defs`. They dropped it, so a client did not know the rule, or got a `$ref` to nothing. `fromMCP()` keeps it too. A tool has it in the new field `inputRules`. The input of a tool with a Zod schema does not change.

`toolInputSchema()`, which is for a model, now has these too, except a choice at the top, such as `anyOf`: some model providers refuse a tool with that. If you give the tools of `toMCP()` to such a provider yourself, use `toolInputSchema()` instead, and say the rule in the description of the tool.
