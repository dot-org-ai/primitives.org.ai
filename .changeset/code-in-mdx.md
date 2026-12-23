---
'ai-props': minor
---

**Breaking:** as in MDX, code in a page is only text. A tag or a `{name}` in a code span, a fence, or a string, template literal or comment in braces stays as it is written.

- `` `<Hero />` `` in a page is no longer rendered, and `` `{title}` `` is no longer filled in. The readers of components, props and schemas do not see them.
- `\<Hero />` and `\{title}` stay as they are written too.
- A page with a tag without an end in its code, such as `` `<Hero>` ``, is rendered. It threw an error.
- A `>` or a tag in a string of a tag does not end it: `<Card title="a > b" />` has the prop `a > b`.
- `<Card title="hello big world" />` has the one prop `title`. The words in it were props too, such as `big: true`.
- A value of the frontmatter in a string of a tag, such as `<Link title="{title}">`, has `&quot;` for each `"`, or `&#39;` for each `'` in single quotes, and does not end the tag.
- A prop whose text has a `"` is put into a tag without a renderer as `title={"say \"hi\""}`. It was `title="say "hi""`.
