---
'ai-evaluate': patch
---

`ai-evaluate/node` says which versions of Node it needs when `miniflare` is installed but cannot load on this one, such as 22.12 or 23.0. The error was `Cannot read properties of undefined (reading 'bind')`.

The README and the types now say plainly that a script can reach the network, `localhost` too, unless you set `fetch: false` or a list. The README said that there was no network by default. The behavior is the same.
