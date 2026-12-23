---
'ai-database': minor
---

`<~` references now work as the README describes:

- **Behavior change:** a union such as `'<~Occupation|Role'` searches its types in order and takes the first type with a match above the threshold. It took the best score of all types. A list, `['<~Occupation|Role']`, still takes every match, best first.
- **Behavior change:** with a provider that has no semantic search, `<~` uses the provider's text search. It left the field empty.
- A list with several hints, such as `skillsHint: ['cooking', 'driving']`, searches for each of them. `create()` threw a `TypeError`.

`createEntityOperations()` now resolves `<~` in the same way as `DB()`. **Behavior change:** without a hint or a prompt it leaves the field empty, where it searched for the text of the record's other fields. It stores the same metadata as `DB()`: `$searchedTypes` and `$textFallback` are gone, a union list has `$matchedTypes` and `$scores`, and only a union has `$matchedType` and `$score`. A search that fails on a list now rejects.
