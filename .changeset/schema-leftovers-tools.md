---
'digital-tools': minor
---

`toMCP()` and `listMCPTools()` give a schema that is valid in JSON Schema 2020-12, which MCP expects. A tuple, such as `z.tuple([z.string(), z.number()])` of Zod 3, has its schemas in `prefixItems` and no longer in `items`. A JSON Schema that names an older draft in `$schema` stays the same. A property with the schema `false` becomes `{ not: {} }`, and no longer allows anything. `toolInputSchema()`, which is for a model, does not change.

**Breaking:** the lists of the Shopify provider throw if `limit` is not a whole number above 0. With a vendor, `-1` or `2.5` gave a wrong list. `0` and no limit still mean 50, and more than 250 still means 250.
