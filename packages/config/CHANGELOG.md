# @org.ai/config

## 0.1.1

### Patch Changes

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

## 0.1.0

### Minor Changes

- 7cea303: The mock of `cloudflare:workers` has `WorkflowEntrypoint`, so that a module with a Workflow class loads in Node. The ESLint base knows the most common globals of Node and Workers in plain JavaScript files.

## 0.0.2

### Patch Changes

- workspace fix
