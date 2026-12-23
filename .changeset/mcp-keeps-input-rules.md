---
'digital-tools': minor
---

`toMCP()` and `listMCPTools()` keep what a JSON Schema for the input of a tool says beside its `properties` and `required`, such as `anyOf`, `additionalProperties` or `$defs`. They dropped it, so a client did not know the rule, or got a `$ref` to nothing. `fromMCP()` keeps it too. A tool has it in the new field `inputRules`. The input of a tool with a Zod schema does not change. Nothing checks these rules when a tool runs: check them in its handler.

`toolInputSchema()`, which is for a model, now has these too, except two kinds. A choice at the top, such as `anyOf`, is left out because some model providers refuse a tool with it. What allows or can require fields that are no parameter, such as `patternProperties` or a `$ref` beside the properties, is left out because these fields do not reach the tool. If you give the tools of `toMCP()` to a model yourself, use `toolInputSchema()` instead, and say the rule in the description of the tool.
