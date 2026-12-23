---
'@graphdl/core': patch
'@org.ai/config': patch
'@org.ai/types': patch
'ai-database': patch
'ai-evaluate': patch
'ai-experiments': patch
'ai-functions': patch
'ai-primitives': patch
'ai-props': patch
'ai-providers': patch
'ai-tests': patch
'ai-workflows': patch
'autonomous-agents': patch
'autonomous-startups': patch
'business-as-code': patch
'digital-objects': patch
'digital-products': patch
'digital-tasks': patch
'digital-tools': patch
'digital-workers': patch
'human-in-the-loop': patch
'language-models': patch
'services-as-software': patch
'worklists': patch
---

The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.
