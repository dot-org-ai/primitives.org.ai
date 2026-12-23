---
'digital-tools': minor
---

Breaking: `defineTool()` takes more schemas as an object, so the handler gets the object itself and no longer `{ input }`. These are schemas with `properties` but no `type`, a `$ref` to an object, an `allOf` of objects, a choice (`anyOf`, `oneOf`, a Zod union) between objects, and an object that allows no properties. If a handler of such a tool reads `input.input`, read `input`. The parameters of a choice are the fields of all its objects, and only those that each of them requires are required.

Any other input, such as a list or a dictionary, is still the parameter `input`. References in it such as `#` and `#/items` now point to that parameter. `$recursiveRef` there throws; use `$ref`.
