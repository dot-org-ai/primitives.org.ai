---
'ai-props': minor
---

**Breaking:** the frontmatter of MDX reads `.inf` as YAML does, and keeps the digits of long numbers.

- `Infinity` is a text, and `.inf`, `-.inf` and `.nan` are the numbers. It was the other way around. A number that is too large, such as `1e999`, is a text too.
- A whole number with more digits than a JavaScript number can hold, such as the ID `9007199254740993`, is a text. It was a number with other digits.
- A list below `a: !!seq` at the same indent is left out, as one with a deeper indent. Its keys were fields of the page.
