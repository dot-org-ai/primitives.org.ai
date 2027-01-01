---
'@graphdl/core': minor
'business-as-code': minor
'digital-products': minor
'autonomous-startups': minor
---

You can now write a startup as one YAML or JSON file and check it. The format is experimental, and may change until it has been shown to fit real startups. `autonomous-startups/definition` has `parseDefinition`, `checkDefinition`, `checkChange`, which compares a file with the published one, and `digest`, which does not depend on the order of fields. `takenAway` names what a release takes away from buyers. The command `npx -p autonomous-startups check-startup FILE [--previous FILE]` checks files. Every check lists all problems and says what to write instead. The records of a startup come from a dataset or from its own code, whose digest the command checks.

Each part is also available alone, without the rest of its package: types and operation signatures in `@graphdl/core/definition`, offers in `business-as-code/offer`, and the product in `digital-products/definition`.
