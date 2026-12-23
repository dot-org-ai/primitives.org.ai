---
'ai-props': minor
---

**Breaking:** the frontmatter of MDX reads lists and objects in brackets, comments behind a value, and the escapes in quotes, as YAML does.

- `tags: [a, b]` is `['a', 'b']`, and `{a: 1}` is `{ a: 1 }`, in one line or several. They were texts. `{tags}` in the page was `[a, b]` and is now `a,b`. To keep the text, put it in quotes: `tags: '[a, b]'`.
- `title: Hello # draft` is `Hello`. The comment was a part of the value. A `#` in quotes, or without a blank before it as in `a#b`, still is.
- `"a\nb"` has a line break, and `'it''s'` is `it's`. The values had the backslash and both quotes.
- A text in quotes can go on in the next lines. It was cut at the end of its first line.
- An object is JSON in the page, also one in a list: with `author: {name: Ann}`, `{author}` was `{name: Ann}` and is now `{"name":"Ann"}`. An object by indent was `[object Object]`. A list of plain values is `a,b`.
- The lines below a value with an anchor or a tag, such as `a: &b`, are left out. Their keys were fields of the page.

A list or object without its end throws an error, as before. One with an anchor, an alias or a tag in it stays a text. The README of ai-props says what else is not read.
