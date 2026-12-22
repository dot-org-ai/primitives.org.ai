---
'ai-props': patch
---

**Security fix:** `compileMDX` no longer runs code from the MDX text. It used to pass the first
`export const NAME = {...}` to `new Function`, so MDX written by a model or a user could run any
code. Cloudflare Workers block `new Function`, and there the metadata was silently lost.

- Only `export const metadata` is read, as a data literal, in every runtime. Nested objects,
  comments, trailing commas and template literals without substitutions work.
- **Behavior change:** `metadata` that is not a data literal, such as `{ date: new Date() }`, now
  rejects with an error that gives the line and column. The key `__proto__` also rejects.
- A `metadata` export that spans several lines no longer leaves text in the output.
- `throw new Error` is rejected only inside an MDX expression. Prose, code samples and strings that
  contain those words now compile.
- The key `__proto__` in frontmatter, in component attributes, or in a schema or props sent over RPC
  now rejects. It used to replace the prototype of the result, so `frontmatter.admin` could read a
  value that the page never set. `constructor` and `prototype` stay ordinary keys.
- `compileMDX` removes whole `import` and `export` statements, however many lines they take. Before,
  only the first line went and the rest leaked into the output. Lines of prose and code samples that
  begin with `import` or `export` are now kept.
