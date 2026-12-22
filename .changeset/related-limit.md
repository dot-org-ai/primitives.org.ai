---
'digital-objects': minor
---

`related(id, verb, direction, { limit })` returns up to `limit` things, at most 1,000. Before, it
followed only the first 100 edges, so it never returned more than 100.

`NSClient.related()` and `NSClient.edges()` take the same options and send the limit to NS. The HTTP
routes `/related/:id` and `/edges/:id` read it from `limit`. Update the NS Worker together with the
client: an older one ignores the limit and returns up to 100. `DigitalObjectsService.related()`
takes the options too.
