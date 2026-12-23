---
'ai-props': minor
---

Breaking: MDX rendering and parsing read the whole name of a component. `<Ab/>` was rendered as `<A>` if only `A` had a renderer, also as an opening tag. A name can now have letters of any language, digits and `_ $ . - :` after its first letter, as in `<Card.Title>` and `<Card-2>`. Before, such a name was cut off at the first other character.

- `components` and `componentProps` of `parseMDX()`, and the schemas of `extractComponentSchemas()`, have `Card.Title` with its own props. They were under `Card`.
- To render `<Card.Title>`, give a renderer with that name: `{ components: { 'Card.Title': … } }`. The one for `Card` no longer gets it, and without its own the tag stays as it is.
- `<Card.Title>` needs its own end tag. `</Card>` does not close it.

A frontmatter field with `$` in its name, such as `{$type}`, is now filled in, and a value with `$&` or `$1` in it stays as it is.
