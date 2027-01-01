# digital-products

## 2.7.0

### Minor Changes

- b816b65: You can now write a startup as one YAML or JSON file and check it. The format is experimental, and may change until it has been shown to fit real startups. `autonomous-startups/definition` has `parseDefinition`, `checkDefinition`, `checkChange`, which compares a file with the published one, and `digest`, which does not depend on the order of fields. `takenAway` names what a release takes away from buyers. The command `npx -p autonomous-startups check-startup FILE [--previous FILE]` checks files. Every check lists all problems and says what to write instead. The records of a startup come from a dataset or from its own code, whose digest the command checks.

  Each part is also available alone, without the rest of its package: types and operation signatures in `@graphdl/core/definition`, offers in `business-as-code/offer`, and the product in `digital-products/definition`.

### Patch Changes

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- Updated dependencies [69e731d]
- Updated dependencies [31eb311]
- Updated dependencies [bd67d2e]
- Updated dependencies [3aec7e4]
- Updated dependencies [03aae53]
- Updated dependencies [5b7f504]
- Updated dependencies [1a55b0f]
- Updated dependencies [afc05cc]
- Updated dependencies [fa4a4ea]
- Updated dependencies [c1e64cd]
- Updated dependencies [8d4a8de]
- Updated dependencies [fba01b7]
- Updated dependencies [3ad8bcd]
- Updated dependencies [c7b9367]
- Updated dependencies [536d4fd]
- Updated dependencies [1289fbe]
- Updated dependencies [00ba322]
- Updated dependencies [71f91d0]
- Updated dependencies [4f6bba4]
- Updated dependencies [4a10c75]
- Updated dependencies [40f577f]
- Updated dependencies [04594b4]
- Updated dependencies [d5f0e5b]
- Updated dependencies [542c096]
- Updated dependencies [8c80209]
- Updated dependencies [05a7f45]
- Updated dependencies [563c489]
- Updated dependencies [2b4e98c]
- Updated dependencies [a5687ba]
- Updated dependencies [32d94e3]
- Updated dependencies [b022c6e]
- Updated dependencies [e77c6bb]
- Updated dependencies [8bb1c60]
- Updated dependencies [f839a62]
- Updated dependencies [fc36887]
- Updated dependencies [b4d8f2b]
- Updated dependencies [8833024]
- Updated dependencies [f17743c]
- Updated dependencies [5c25cb8]
- Updated dependencies [9d7131e]
- Updated dependencies [bc17102]
- Updated dependencies [dcc6135]
- Updated dependencies [9b5141c]
- Updated dependencies [abcf6e9]
- Updated dependencies [83ccdd8]
- Updated dependencies [301e07f]
- Updated dependencies [74b937a]
- Updated dependencies [fa5116a]
- Updated dependencies [52a49f2]
- Updated dependencies [dae4bd5]
- Updated dependencies [60eea1f]
- Updated dependencies [7072592]
- Updated dependencies
- Updated dependencies [1b77478]
- Updated dependencies [7da42f1]
- Updated dependencies [56d5bf4]
- Updated dependencies [b8b8a00]
- Updated dependencies [dc62038]
- Updated dependencies [0cad164]
- Updated dependencies [05c8505]
- Updated dependencies [72fd2de]
- Updated dependencies [77bd56d]
- Updated dependencies [c393505]
- Updated dependencies [8cb97aa]
- Updated dependencies [16bb338]
- Updated dependencies [227c7ae]
- Updated dependencies [e78c1c4]
- Updated dependencies [570eaf2]
- Updated dependencies [fd965fb]
- Updated dependencies [073d428]
- Updated dependencies [51fdf3f]
- Updated dependencies [5d5fb72]
- Updated dependencies [3ff3c7d]
- Updated dependencies [f2f0ba4]
- Updated dependencies [b32e79f]
- Updated dependencies [68097d1]
- Updated dependencies [bdc75a4]
- Updated dependencies [f4ce9bc]
- Updated dependencies [073d428]
- Updated dependencies [0e02932]
- Updated dependencies [7c7d718]
- Updated dependencies [2bf251b]
- Updated dependencies [db365a1]
- Updated dependencies [18c496e]
- Updated dependencies [1e3aecf]
- Updated dependencies [85aa6ea]
- Updated dependencies [54adeb5]
- Updated dependencies [5428dc7]
- Updated dependencies [0793b08]
- Updated dependencies [5e169b0]
- Updated dependencies [7b8be8e]
- Updated dependencies [ffe2dd0]
- Updated dependencies [540708d]
- Updated dependencies [16fd3fb]
- Updated dependencies [c803ffd]
- Updated dependencies [9e74328]
- Updated dependencies [d827924]
- Updated dependencies [1ee2a05]
- Updated dependencies [9626891]
- Updated dependencies [17a53ae]
- Updated dependencies [1f33c19]
- Updated dependencies [8ae76e0]
- Updated dependencies [bbc78c4]
- Updated dependencies [a1d9639]
- Updated dependencies [c0667d9]
- Updated dependencies [de4cb0e]
- Updated dependencies [613fe96]
- Updated dependencies [c08769b]
- Updated dependencies [9014757]
- Updated dependencies [883c48d]
- Updated dependencies [5da7e13]
- Updated dependencies [1ed9f71]
- Updated dependencies [7056f42]
- Updated dependencies [e2f0fc3]
- Updated dependencies [2f41a24]
- Updated dependencies [efe8c41]
- Updated dependencies [87f9c73]
- Updated dependencies [42ec601]
- Updated dependencies [df65609]
- Updated dependencies [ac33182]
- Updated dependencies [da1ac88]
- Updated dependencies [d4eb768]
- Updated dependencies [021755c]
- Updated dependencies [141a6bb]
- Updated dependencies [516ac01]
- Updated dependencies [f2a9d3d]
- Updated dependencies [e6ca9d8]
- Updated dependencies [fcd2b11]
- Updated dependencies [a0e3cbd]
- Updated dependencies [ab74d38]
- Updated dependencies [56d805d]
- Updated dependencies [8a7e1f6]
- Updated dependencies [177c6df]
- Updated dependencies [6d1b4d3]
- Updated dependencies [b9291b8]
- Updated dependencies [2b2f098]
- Updated dependencies [9061b02]
- Updated dependencies [0cbc01e]
- Updated dependencies [c91b49c]
- Updated dependencies [eb479ad]
- Updated dependencies [a5dc17a]
- Updated dependencies [983d8e3]
- Updated dependencies [19128e2]
- Updated dependencies [e8d2db4]
- Updated dependencies [b816b65]
  - ai-functions@2.7.0
  - ai-database@2.7.0
  - digital-objects@1.3.0
  - @org.ai/types@2.7.0
  - @graphdl/core@0.6.0

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

### Minor Changes

- 02b9c1c: Use `<package>/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `<package>/transports/rpc`. Existing `<package>/client` imports retain their default client and URL-first factory.
- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 3df3bef: **Breaking: hosts of the product worker must change their configuration.** Until they do,
  `ProductService` refuses every connection. Before deploying:

  1. Set the `PRODUCT_SCOPE` variable to
     `{ "tenant": "...", "env": "...", "ns": "...", "branch": "...", "variant": "..." }`.
  2. Bind `PRODUCT_CATALOG` to the new `ProductCatalogDO` class, and export that class from
     your Worker if you have your own entry file.
  3. Add a migration with `"new_sqlite_classes": ["ProductCatalogDO"]`.
  4. If you construct `ProductServiceCore` yourself, pass a grant as its second argument:
     `new ProductServiceCore(env, { scope, authorize })`. Take the scope from configuration or
     a verified session, never from a request. A deployment with several tenants must do this
     for each caller, because `ProductService` serves one scope.

  **Security fix:** all callers of one deployment shared the products, features, versions and
  bundles in its memory, so each could list, read, change and delete those of the others. Each
  scope now has its own Durable Object. An optional `authorize` check runs before every operation.

  Data now survives a restart. Earlier data existed only in memory, so there is nothing to
  migrate, and it is gone after the deployment, as after any restart before.

- 3c74438: Add nouns, products, tools, providers and verifiers to one `$` instead of the whole process: `$.extend(nouns([...]))`, `products([...])`, `tools([...])`, `providers([...])` and `verifiers([...])`. Each adds a read-only set of the same name to the new `$`. The existing `register*` functions and shared registries work as before.

  `createToolExecutor`, `executeTool` and `listMCPTools` accept a set of tools such as `$.tools`, and `service.verify()` accepts `verifiers`. Given a set, they use nothing else.

  Also new: `defineNoun` builds a noun schema without registering it, `builtinProviders` and the category arrays list the built-in providers, and `digital-products` exports `createRegistry`.

### Patch Changes

- Updated dependencies [ae7d428]
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [cc04d88]
- Updated dependencies [e5cb12d]
- Updated dependencies [e3d7b90]
- Updated dependencies [43fe789]
- Updated dependencies [7e2f778]
- Updated dependencies [97d8ad8]
- Updated dependencies [b786a06]
- Updated dependencies [38a1ab5]
- Updated dependencies [efcabe5]
- Updated dependencies [cfd423f]
- Updated dependencies [3067949]
- Updated dependencies [8038359]
- Updated dependencies [6324841]
- Updated dependencies [93c6b60]
- Updated dependencies [f1402ec]
- Updated dependencies [50d96b6]
- Updated dependencies [d86cddb]
- Updated dependencies [9d2843c]
- Updated dependencies [56f27f6]
- Updated dependencies [c468648]
- Updated dependencies [2d9b631]
- Updated dependencies [122909e]
- Updated dependencies [b60f4ce]
- Updated dependencies [a55f388]
- Updated dependencies [7eefb5c]
- Updated dependencies [2371dbb]
- Updated dependencies [9f17f52]
- Updated dependencies [4855345]
- Updated dependencies [4b52821]
- Updated dependencies [396463e]
- Updated dependencies [a22376f]
- Updated dependencies [1fc2f11]
- Updated dependencies [09ff18a]
- Updated dependencies [0a595ce]
- Updated dependencies [8dc5bf7]
- Updated dependencies [93efbfd]
- Updated dependencies [d0d8f38]
- Updated dependencies [69a223f]
- Updated dependencies [e160316]
- Updated dependencies [bd7cdcc]
- Updated dependencies [eef4ee5]
- Updated dependencies [9ad0290]
- Updated dependencies [5eb3335]
- Updated dependencies [2d75655]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [e73d76a]
- Updated dependencies [32380d5]
- Updated dependencies [62b6d20]
- Updated dependencies [62b7fd8]
- Updated dependencies [a1f74bb]
- Updated dependencies [863b625]
- Updated dependencies [8c0eec4]
- Updated dependencies [48226db]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [c770190]
- Updated dependencies [6865a56]
- Updated dependencies [aeb7af9]
- Updated dependencies [229613c]
- Updated dependencies [34dfc81]
- Updated dependencies [9c24bfc]
- Updated dependencies [ce597e1]
- Updated dependencies [dd7db83]
- Updated dependencies [2ff0609]
- Updated dependencies [57e1923]
- Updated dependencies [5625e7f]
- Updated dependencies [51a7103]
- Updated dependencies [044f464]
- Updated dependencies [4002b59]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [a22e2fc]
- Updated dependencies [d4fb951]
- Updated dependencies [42f1346]
- Updated dependencies [0668de3]
- Updated dependencies [a327795]
- Updated dependencies [4c44614]
- Updated dependencies [c8f9fc1]
- Updated dependencies [a1febeb]
- Updated dependencies [59fcb3b]
- Updated dependencies [8a9fd9c]
- Updated dependencies [5107379]
- Updated dependencies [e9da03f]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [ccb9d2f]
- Updated dependencies [a752638]
- Updated dependencies [98bfc10]
- Updated dependencies [7cd5b8d]
- Updated dependencies [6484890]
- Updated dependencies [044ec6a]
- Updated dependencies [9da2177]
- Updated dependencies [45cd3a0]
- Updated dependencies [07f4749]
- Updated dependencies [48ac640]
- Updated dependencies [73342ed]
- Updated dependencies [6b84503]
- Updated dependencies [ba3156f]
- Updated dependencies [60c88dc]
- Updated dependencies [c965add]
- Updated dependencies [1db5b80]
- Updated dependencies [ba4d60e]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
  - digital-objects@1.2.0
  - ai-functions@2.6.0
  - @org.ai/types@2.6.0
  - ai-database@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - ai-database@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - ai-database@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
- Updated dependencies [b7c7c57]
  - ai-functions@2.3.0
  - ai-database@2.3.0

## 2.1.3

### Patch Changes

- Updated dependencies
  - ai-functions@2.1.3
  - ai-database@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - ai-database@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-database@2.0.3
  - ai-functions@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - ai-database@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-database@2.0.1
  - ai-functions@2.0.1
