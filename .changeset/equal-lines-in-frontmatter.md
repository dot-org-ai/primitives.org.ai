---
'ai-props': minor
---

Fix frontmatter in which two keys without a value have the same line, such as `  items:` under two different keys. The second one was read by what follows the first, so an object could become an empty list and its fields could land on the key above. Each key is now read by the line after it.

Blank lines and comments in frontmatter no longer count. A list after one was lost: `items:`, a blank line and `  - 1` gave an empty object.
