---
'ai-evaluate': minor
---

`evaluate()` says why it could not install a package. Before, an npm answer of 404 or 503 gave only `No such module "lodash"`, with empty `logs`.

- **`error`:** has the reason below the name of the missing module, such as `Failed to install lodash: Registry returned 503`.
- **`logs`:** has the warnings about packages also when the evaluation fails, so a failed evaluation can now have entries there.
- **Addresses in these warnings:** come without query and fragment. If there is an `@` in an address or after it, there can be a password up to there, so the warning shows `(address)` for all of that. Only addresses at `https://registry.npmjs.org/` and `https://esm.sh/` are shown with an `@` in the path. Local addresses, which start with `file:` or `virtual:`, are shown as they are. A secret in the path of an address without an `@` stays, because nothing marks it. Line breaks and control characters become spaces.
- **Length:** each of these warnings has at most about 2,000 characters.
