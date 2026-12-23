---
'digital-tools': minor
---

Breaking: `defineTool()` takes more schemas as an object, so the handler gets the object itself and no longer `{ input }`. These are schemas with `properties` but no `type`, an object with `type: ['object']`, a `$ref` to an object, an `allOf` of objects, a choice (`anyOf`, `oneOf`, a Zod union) between objects, and an object that allows no properties. If a handler of such a tool reads `input.input`, read `input`. The parameters of a choice are the fields of all its objects, and only those that each of them requires are required.

Any other input, such as a list, is still the parameter `input`. So is a dictionary, and any of the schemas above if an object in it can have names that the schema does not list, because `additionalProperties` or `patternProperties` allows them or it has no `properties`. As before, a schema with `type: 'object'` and `properties` gives only those properties as parameters.

A schema also stays `input` if its `$ref`, `allOf` and choices are more than 200 levels deep, or if there are more than 10,000 of them to read. Levels of properties do not count.

References in the parameter `input` such as `#` and `#/items` now point to that parameter. `$recursiveRef` there throws; use `$ref`. In a schema whose `$schema` is draft 7 or older, what stands beside a `$ref` does not count.
