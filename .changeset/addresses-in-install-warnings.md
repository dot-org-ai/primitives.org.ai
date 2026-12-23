---
'ai-evaluate': minor
---

Warnings about packages hide two more forms of an address that can have a password in it: `file://` and `virtual://` with a user, and an address with a colon after the host and no port, such as `https://user:password`. They show `(address)`. An address of esm.sh or registry.npmjs.org with a line and column, such as `:10:5:`, is no longer hidden.
