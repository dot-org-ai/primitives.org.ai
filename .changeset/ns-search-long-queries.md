---
'digital-objects': minor
---

Update the Worker that hosts `NS`. Until then the errors below stay. No bindings, migrations or
variables change.

`search()` and `exportPage()` with a `query` now accept a query of any length on `NS`. A Durable
Object refuses a `LIKE` pattern of more than 50 bytes, so a query of more than 48 bytes failed, over
HTTP with status 500, as soon as there was a record. Letters with marks count as two bytes, and
Chinese, Japanese and Korean characters as three.

`NS` now finds what the memory provider finds. It ignored case only for the letters A to Z, so
`ÉCOLE` did not find `École`. **Such searches can return more than before.** `%`, `_` and `\` still
have no special meaning.

`NS` reads no more rows than before. A search in many records with other characters than ASCII that
finds few of them takes longer, because `NS` compares those itself and not in SQL.
