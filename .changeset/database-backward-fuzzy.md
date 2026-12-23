---
'ai-database': minor
---

`<~` references now work as the README describes:

- **Behavior change:** a union such as `'<~Occupation|Role'` searches its types in order and takes the first type with a match above the threshold. It took the best score of all types. A list, `['<~Occupation|Role']`, still takes every match, best first.
- **Behavior change:** with a provider that has no semantic search, `<~` links a record if its `name`, `title` or `label` is equal to the hint. If its type declares none of these as text, any text field that it declares counts. Case and space around the text do not matter, and thresholds do not apply. It always left the field empty, and still does if nothing is equal or there is no hint. So a hint with an email address or a code does not find a record of a type that has a name.
- A list with several hints, such as `skillsHint: ['cooking', 'driving']`, searches for each of them. `create()` threw a `TypeError`.

`createEntityOperations()` now resolves `<~` in the same way as `DB()`. **Behavior change:** without a hint or a prompt (or, without semantic search, without a hint) it leaves the field empty, where it searched for the text of the record's other fields. It stores the same metadata as `DB()`: `$searchedTypes` and `$textFallback` are gone, a union list has `$matchedTypes` and `$scores`, and only a union has `$matchedType` and `$score`. A search that fails on a list now rejects.
