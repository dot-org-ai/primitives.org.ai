---
'@graphdl/core': patch
---

`Graph()` keeps the full backref in a field like `User.feed.posts`, just as it
does for `->User.feed.posts`. Code that relied on the truncated reverse field
`feed` should use `feed.posts` or declare `User.feed` explicitly.
