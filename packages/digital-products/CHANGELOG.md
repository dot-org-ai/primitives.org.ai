# digital-products

## 2.6.0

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
