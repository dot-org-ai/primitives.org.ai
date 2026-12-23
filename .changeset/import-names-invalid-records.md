---
'digital-objects': minor
---

Hosts change nothing: no bindings, migrations or variables.

`importJSONL()` throws a `ValidationError` with the number of the line, such as `Line 2 is not a
record`, for a line that is valid JSON but holds no record, such as `null`. Until now that was a `TypeError`
without a line number, and lines such as `1` or `[]` were skipped. What came before that line is
imported, as before. A line of an unknown type is still skipped.

An array or a stream of lines can again hold `Buffer`s, whose content is then read as text.
