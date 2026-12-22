---
'digital-objects': minor
---

`edges(id, verb, 'both')` and `related(id, verb, 'both')` on `NS` return only edges with that verb.
Before, they also returned every outgoing edge with another verb. `related()` of the ai-database
adapter uses this direction, so it could return records of another relation. Update the NS Worker.
