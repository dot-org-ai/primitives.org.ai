---
'digital-workers': minor
---

A request processor whose `logger` is async no longer causes an unhandled rejection when that logger fails. In Node, that ends the process by default.
