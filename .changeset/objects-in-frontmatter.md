---
'ai-props': minor
---

**Breaking:** the frontmatter of MDX can have objects in lists, lists in lists, and any key that YAML allows, such as `my-key:`, `og:title:` or `"a: b":`.

- `- q: What?` with `a: This` below it is `{ q: 'What?', a: 'This' }`. The item was the text `q: What?`, and `a` a field of the page. To keep such a text, put it in quotes: `- "Note: this is a text"`.
- A list item with a block text, such as `- note: |`, is an object too.
- `my-key: 1` is a field of the frontmatter. It was ignored.
- More than 100 lists and objects in one another throw an error.
