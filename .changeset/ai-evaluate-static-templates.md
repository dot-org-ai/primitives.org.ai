---
"ai-evaluate": patch
---

Fix the published static templates. `ai-evaluate/static/index.mjs`, `static/capnweb.mjs` and `static/scaffold.mjs` were cut off at the first escaped backtick of their source and did not parse.
