---
'@org.ai/types': minor
'ai-evaluate': minor
'ai-experiments': minor
'ai-providers': minor
---

An address in quotes or `<>` keeps its host in logs and in `thrownMessage()`. With an `@` later in the text, `{"url":"https://example.com","mail":"a@b.co"}` became `{"url":"https://b.co"}`, because all up to the `@` was taken for a login. The same holds for `git+ssh://git@host:org/repo.git`. If a password has the closing quote and then a comma, a bracket or the like in it, what follows can now be shown: encode it in the address. An address without a host in a list, as in `["https://","me@x.com"]`, does not become `https://x.com` either.
