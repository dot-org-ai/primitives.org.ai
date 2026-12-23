---
'ai-evaluate': patch
---

`ai-evaluate/node` says that it needs Node 22.19 or newer when an older one runs it and `miniflare` is installed. The error was `Cannot read properties of undefined (reading 'bind')`.

The README and the types now say plainly that a script can reach the network, `localhost` too, unless you set `fetch: false` or a list. The README said that there was no network by default. The behavior is the same.
