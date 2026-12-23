---
'ai-props': minor
---

**Breaking:** the frontmatter of MDX can have block texts, with `|` or `>`, then `-` or `+` and an indent, as in YAML. Blank lines and lines with `#` belong to the text. `intro: |` gave the text `|`, and its lines were skipped or read as keys.

An error now names the line if a block text cannot be read: if a line after it has a smaller indent than the text, but a larger one than the key; if a text such as `>2x` has lines below it; and for a list item with a key, such as `- note: |`.
