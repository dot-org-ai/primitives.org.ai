---
'digital-objects': minor
---

`unrelate()` of `DigitalObjectsService` and of the ai-database adapter removes only relations whose
subject, verb and object are exactly the ones given. Before, an empty or missing value meant "any",
so `unrelate('', 'likes', 'b1')` could remove the likes of everybody. An empty string now means the
empty id. `undefined`, `null` and other values that are not strings are refused with a
`ValidationError`, and nothing is deleted. `hasRelation()` of the adapter follows the same rule.
