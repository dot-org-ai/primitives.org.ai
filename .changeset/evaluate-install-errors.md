---
'ai-evaluate': minor
---

`evaluate()` says why it could not install a package. Before, an npm answer of 404 or 503 gave only `No such module "lodash"`, with empty `logs`.

- **`error`:** has the reason below the name of the missing module, such as `Failed to install lodash: Registry returned 503`.
- **`logs`:** has the warnings about packages also when the evaluation fails, so a failed evaluation can now have entries there.
- **Addresses in these warnings:** come without user name, password, query and fragment. Line breaks and control characters become spaces.
