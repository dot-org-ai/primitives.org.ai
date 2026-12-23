---
'ai-database': minor
---

`/traverse` of `DatabaseDO` follows the `direction` that it gets, whichever of `from_id`, `to_id` and `id` names the start, and with or without a `relation`.

**Behavior change:** these requests return other records than before:

- `from_id` with `direction=in` returns the incoming records. It returned the outgoing ones, or none with a `relation`.
- `from_id` or `to_id` with `direction=both` returns both. It returned one side.
- `to_id` with `direction=out` returns the outgoing records. It returned the incoming ones.
- `to_id` without a `relation`, and `id` with `direction=in` or `direction=out`, returned nothing.

Requests without a `direction` that have `from_id`, or `to_id` and a `relation`, return what they did.
