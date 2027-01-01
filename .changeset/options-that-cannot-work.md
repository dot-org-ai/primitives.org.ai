---
'digital-objects': minor
---

**Breaking:** the memory provider, `NS` and `NSClient` refuse the same options of a list with a `ValidationError`. An `orderBy` that is not a plain name, such as `a.b`, threw in `NS` but had no effect in memory. A `limit` or `offset` that is no whole number, such as `2.5` or `NaN`, gave `SQLITE_MISMATCH` or a wrong part of the list. `null`, and a number as text such as `'10'` from a query string, worked and are refused now: leave the option out, or convert it with `Number()`. `limit: Infinity` still stands for the highest limit, now also through `NSClient`. Over HTTP, a `limit` such as `10abc` gets status 400 and is no longer read as 10.
