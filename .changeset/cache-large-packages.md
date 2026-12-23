---
"ai-evaluate": minor
---

`openai`, `ai`, `@anthropic-ai/sdk`, `ethers` and similar packages now fit in the install cache, so a new script over them does not install them again. The cache leaves out source maps, Markdown and type declarations. A script that imports such a file gets a new install, which keeps it. An install that is still over 32 MiB is not cached. That is so for `three`, `typescript` 5 and some versions of `effect`; `effect` 3.12.0 is cached.

An import that a package does not export now uses the esm.sh fallback, because the bundler installs one version of each package and it can be the wrong one.
