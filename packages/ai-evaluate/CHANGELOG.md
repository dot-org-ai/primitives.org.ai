# ai-evaluate

## 2.7.0

This is the first version on npm after 2.4.0. It has the changes of 3.0.0 and 3.1.0 below, which were never published.

### Minor Changes

- Programs for version 2.4 need fewer changes:

  - The bindings `LOADER` and `TEST` work again when `loader` or `test` is absent. They are deprecated.
  - A `worker_loaders` binding that only has `get()` works with `isolation: 'fresh'`.
  - A script whose last line is one expression, such as `1 + 1`, gives its value without `return`, also on Workers.
  - A number or a boolean in `env` becomes text, and `undefined` is left out.
  - Without `tests`, the script sees what `module` declares without `export`.
  - `buildWorkerTemplate()` and `buildWorkerBundle()` throw for a `fetch` that is not `true`, because they no longer have this option. Load the worker with a `globalOutbound`.

- 7b7138e: Warnings about packages hide two more forms of an address that can have a password in it: `file://` and `virtual://` with a user, and an address with a colon after the host and no port, such as `https://user:password`. They show `(address)`. An address of esm.sh or registry.npmjs.org with a line and column, such as `:10:5:`, is no longer hidden.
- a7419a7: An error on the console no longer has all its fields. An HTTP client puts the headers of the request there.

  - `human-in-the-loop` prints the name, message, stack, code, status and cause of what a channel, a handler or `onRequest` threw.
  - The tracking backends of `ai-experiments`, and `createRegistry()` of `ai-providers` with `DEBUG`, print only the name and message, and the code and message of the cause.
  - The sandbox of `ai-evaluate` passes an error that your code logs to the console of the host as its stack only, with the code and message of its cause. The `logs` of the result stay as they are.

  The usual logins of addresses, such as `https://user:password@host`, are left out of these texts.

  The console of the static templates of `ai-evaluate`, also of the files `ai-evaluate/static/*.mjs`, now works as that of `evaluate()`: an error in `logs` has its text and not `{}`, and a circular object does not throw.

- 76829b8: **Security:** `outboundRpc` is also asked for the requests of a `facet`. They followed only `fetch`, and could go to the network without it.

  - The requests of the facet fail between evaluations, and when the facet runs in another isolate than `evaluate()`.
  - A facet restarts when `outboundRpc` is another function, and only its SQLite storage is kept. Pass the same function each time, in the same isolate, to keep it running.
  - Evaluations of one `sandboxId` that run at the same time need the same `outboundRpc` function, as they need the same `fetch` policy. Otherwise calls of the facet fail. The error now also names `outboundRpc`, `limits` and the compatibility settings.

- 2bf251b: Security: a very long run of blanks no longer keeps the processor busy for many seconds in a script given to `evaluate()`, in a label in a chart given to `fromMermaid()`, or before the sign or type in a field of a digital object, as in `The age (number)`. A description with a dozen `|`, several blanks between them, and then a comma could take minutes. The results do not change.
- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

- c0667d9: An address in quotes or `<>` keeps its host in logs and in `thrownMessage()`. With an `@` later in the text, `{"url":"https://example.com","mail":"a@b.co"}` became `{"url":"https://b.co"}`, because all up to the `@` was taken for a login. The same holds for `git+ssh://git@host:org/repo.git`. If a password has the closing quote and then a comma, a bracket or the like in it, what follows can now be shown: encode it in the address. An address without a host in a list, as in `["https://","me@x.com"]`, does not become `https://x.com` either.
- c5865a7: The sandbox passes an error inside an object or list, such as `console.error({ error })`, to the console of the host like an error on its own: as its stack, with the code and message of its cause. In a value that has such an error, what is more than 10 levels deep is left out.

  If a handler of `on` or `every`, or a promise that nobody handles, throws an object that is not an `Error`, the console of the host gets only its message, code and status. The `logs` of the result stay as they are. An object without an error that your code logs itself still goes to the host whole.

- 0239b6b: **Security, Breaking:** the clients of the SDK in the sandbox refuse a redirect to another host. The other host got the token of the gateway, and what the script sent.

  - **`ai` and `db.search({ semantic: true })`:** set the final address as `aiGatewayUrl` if your gateway redirects to another host or port. If you do not trust that host, replace the `aiGatewayToken`.
  - **With `context: 'remote'`:** the same holds for `rpcUrl`. Its `token` went along only with a `compatibilityDate` before `2025-09-01`.

  Such a call now fails with an error that names both hosts. Redirects on the same host, and from http to https there, still work.

- 6e15272: **Security, Breaking:** the code in the sandbox can no longer read the tokens in `sdk`. `aiGatewayToken` and `token` were in the code of the worker, next to the script. Now they stay on the host, which adds them to the requests of `ai` and of the RPC client.

  What you must do:

  - **Replace these tokens** if you ran code of others, or of a model, with one of them.
  - **Export `OutboundGateway` from your Worker** if you call `evaluate()` there with a token, as for an allowlist: `export { OutboundGateway } from 'ai-evaluate/worker'`, with a compatibility date of `2025-11-17` or later. Without it, the evaluation fails with an error that says so. `ai-evaluate/node` needs no change.

  What is different:

  - A request that the script itself sends to the gateway with `fetch()` has no token.
  - If a server repeats the token in its answer, the script gets `(token)` there.
  - With a token, each request of the SDK can have up to 64 MB, and each answer up to 32 MB.
  - `ai` refuses more names of models: with `?`, `#`, a control character, `//`, or a `/` at the start.
  - `rpcUrl` must be an http(s) URL, and neither it nor `aiGatewayUrl` can have a `#` part.
  - The script can still use `ai` and the RPC client, so it can spend money. Give it a token of its own with a limit.
  - The builders of `ai-evaluate/static` have no host. A token that you give them is in the code, as before.

### Patch Changes

- 3f53039: `ai-evaluate/node` says which versions of Node it needs when `miniflare` is installed but cannot load on this one, such as 22.12 or 23.0. The error was `Cannot read properties of undefined (reading 'bind')`.

  `ai-evaluate/node` refuses a `fetch` that is a function or a symbol, with the same error as for a string. It was lost on the way to the sandbox, and the script could reach the network.

  The README and the types now say plainly that a script can reach the network, `localhost` too, unless you set `fetch: false` or a list. The README said that there was no network by default. The behavior is the same.

- fd965fb: `evaluate()` and `createLocalRuntime()` read each option once, at the call, and no longer lose one that is inherited, comes from a getter of a class, or is not enumerable. Before, such a `fetch: false` was lost and the script could reach the network; `limits`, `outboundRpc`, `timeout` and the other options were lost in the same way. A list of hosts now counts as it was at the call, also when it has a `toJSON()`, is a Proxy, or changes afterwards. The `evaluate` options of `createExecutor()` in `ai-evaluate/codemode` are read in the same way.

  `ai-evaluate/node` checks all options before it sends them to the sandbox. A function as `limits` is now an error there too; it was dropped, and there were no limits.

  An entry of `dependencies` or `modules` that is `undefined`, as in `{ lodash: useIt ? '4' : undefined }`, is left out. In a Worker, it was an error.

  `buildWorkerCode()` and `outboundPolicy()` refuse a `fetch` that is not `true`, `false`, `null` or a list of hosts. It left the network open.

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- fdbba62: `createReplSession()` and `quickEval()` refuse an `allowNetwork` that is not a boolean. From plain JavaScript, `0`, `null` or `'false'` left the network open.

  `createExecutor()` of `ai-evaluate/codemode` throws when its `evaluate` option is not an object. Each execution failed with `options must be an object`.

- 641791a: `$.error()` and `$.warn()` of the sandbox SDK now reach `logs`. They only wrote to the console of the runtime.

  When the AI Gateway does not answer, the error says which address was asked. It said only `Network connection lost`. A login in `sdk.aiGatewayUrl` is now an error: it was left out of the request without a word.

## 3.1.0

Version 3.1.0 was never published to npm. Its changes first appear in version 2.7.0.

### Minor Changes

- **Security, Breaking:** the name of a model can no longer change the address of a request. `ai` in the sandbox asks
  Bedrock, which has the name in the address. It refuses a name with `.` or `..` as a part, a control character, or one
  of `\`, `?`, `#` and `%`, before any request. It also encodes the name, so the ARN of an inference profile works. An
  ARN that you encoded yourself still works.

  Before, the token of the gateway could go to another address. Update if others can choose the model, or the code that
  you evaluate. If they could before, also replace this token.

- **Security:** the `fetch` policy now holds for all code of a sandbox with a `facet`, and a sandbox can no longer affect
  another `sandboxId`. This includes REPL sessions with `allowNetwork: false`, which use a facet. The code in the sandbox
  now reaches only the facet of its own evaluation, and only the host decides what is loaded.

  - `sandboxId` must not start with `ai-evaluate:door:`.
  - Evaluations of one `sandboxId` that run at the same time need the same `module`, imports, `env`, `bindings` and
    `fetch` policy. When one of them changes the facet, the calls of the others now fail with an error that says so.
  - A facet restarts when `env` or a value in `bindings` changes. It kept the old ones. Its SQLite storage stays.
  - Each call of a facet is two Durable Object requests, not one.
  - `outboundRpc` is still not asked for the requests of a facet. The README now says what that means.

- The README no longer promises more than the sandbox does. The network is open without `fetch: false` or an allowlist, and
  the code in the sandbox can read what you pass to `evaluate()`, also `aiGatewayToken` and `token` in `sdk`. Leave these
  out for code of others.

- `ai-evaluate/node` uses exactly `miniflare@5.20261217.1`, the version that it is tested with. The range `^5.20260907.0-alpha` of 3.0 also allowed the stable versions of Miniflare 5, and these refuse the options of that alpha, so every local evaluation failed with `Unrecognized key: "type"`.

  - **Your own `miniflare`:** if your `package.json` names it, use the same version. The alpha no longer works with `ai-evaluate/node`.
  - **Node.js:** this version of Miniflare needs 22.19 or newer. On an older one, package managers can leave it out, and `evaluate()` says so.
  - The local runtime stays out of the registry in which Miniflare now lists the workers of all local dev servers, so these cannot reach it.

- 6c7b586: `openai`, `ai`, `@anthropic-ai/sdk`, `ethers` and similar packages now fit in the install cache, so a new script over them does not install them again. The cache leaves out source maps, Markdown and type declarations. A script that imports such a file gets a new install, which keeps it. An install that is still over 32 MiB is not cached. That is so for `three`, `typescript` 5 and some versions of `effect`; `effect` 3.12.0 is cached.

  An import that a package does not export now uses the esm.sh fallback, because the bundler installs one version of each package and it can be the wrong one.

- 3448d0e: `workerCodeId()` and `dependenciesHash()` return a SHA-256 instead of a 53-bit hash that someone could make collide. Two different programs can no longer share an isolate under `isolation: 'cached'`. All ids change once with this release, so every cached isolate starts anew. A large binary module no longer fails in `workerCodeId()`.
- d5a5f3b: The esm.sh fallback for `dependencies` fetches from esm.sh and its subdomains only. A package could make the host fetch any other URL, through a redirect or a re-export.

  - **Versions:** a version in `dependencies` or `imports` may be a version, a range or a tag. One with `/`, `?`, `#` or similar characters is refused, because it selected another file.
  - **Syntax errors:** a mistake in your own `script`, `module` or `tests` is reported as a `SyntaxError` when they use packages. The packages are no longer fetched from esm.sh first.

- 9520904: `evaluate()` says why it could not install a package. Before, an npm answer of 404 or 503 gave only `No such module "lodash"`, with empty `logs`.

  - **`error`:** has the reason below the name of the missing module, such as `Failed to install lodash: Registry returned 503`.
  - **`logs`:** has the warnings about packages also when the evaluation fails, so a failed evaluation can now have entries there.
  - **Addresses in these warnings:** come without query and fragment. If there is an `@` in an address or after it, there can be a password up to there, so the warning shows `(address)` for all of that. Only addresses at `https://registry.npmjs.org/` and `https://esm.sh/` are shown with an `@` in the path. Local addresses, which start with `file:` or `virtual:`, are shown as they are. A secret in the path of an address without an `@` stays, because nothing marks it. Line breaks and control characters become spaces.
  - **Length:** each of these warnings has at most about 2,000 characters.

- 397abde: Stop one evaluation from changing the npm packages of the next. On one host, `modules` named `node_modules/<package>/...` were kept as the installed copy of that package, so later evaluations with the same `dependencies` ran them, including those of other callers. Such files now apply only to the evaluation that passes them. A package install that had a warning, such as a failed download, is no longer cached, so one failure does not repeat for later evaluations. The package caches use a SHA-256 of the whole input instead of a short hash, and hold at most 48 MiB together, so a set of packages over 32 MiB is installed anew each time.
- 12d3158: `ai-evaluate/node` no longer counts the time before the script starts as time of the script. A download of packages that took longer than `timeout` ended the evaluation with `Timeout: Script execution exceeded …` and replaced the local runtime, which also failed the other evaluations on it.

  - **New limits:** the start of the local runtime may take 60 seconds, and so may what the runtime does before each script. After that, the downloads end, the script does not start, and `evaluate()` says so. A runtime that does not say so within a few seconds is replaced. The script may then have run, and the error says that. Before, a runtime that did not start made `evaluate()` wait for ever.
  - **`timeout`:** has the same limit for the script itself. An evaluation can now take longer than `timeout` in total.

- c770190: Declarations now type-check for users who turn `skipLibCheck` off.

  - `getDefaultEmbeddingModel()` in `ai-functions` returns the model object of `ai` 6, whose `EmbeddingModel` type takes no type argument. `.modelId` still works on it.
  - `ai-functions` and `ai-providers` install `@types/json-schema`, which the declarations of the AI SDK need. `ai-tests` installs `@types/chai`.
  - `ai-evaluate` describes the bundler with its own types, so its main entry point no longer needs the global types of Cloudflare Workers. `CreateWorker` now names only the options that `ai-evaluate` passes and the results that it reads. A function written for the full types of `@cloudflare/worker-bundler` still fits.

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 517d65d: The `ai` of the sandbox no longer cuts answers off without a word.

  - `generate()`, `chat()`, `complete()`, `extract()`, `classify()` and `summarize()` set no limit of their own (it was 1024, 50 or 256 tokens). Without `maxTokens`, the default of the model counts. `classify()` now follows `maxTokens` too.
  - **Breaking:** they throw if the model stopped before the end of the answer, at its limit or because its context window is full.

- 78bcbc9: The tool `mdxdb_delete` of `ai.createDatabaseTools()` in the sandbox answers `{ "deleted": false }` when there was nothing to delete. It always answered `true`.
- 402e132: Fixes in the sandbox:

  - An `Error` in the `logs` is its name and message, also inside an object. It was `{}`, so a failed handler of `on` or `every` gave no reason.
  - Logging an object that contains itself, a `BigInt` in an object, or an object whose `toJSON()` throws no longer fails the script.
  - With `sdk`, a promise that is rejected and that nobody handles is an error in the `logs`, if that happens before the script ends. One in the code of `module` is not reported. A call such as `ai('hi')` without `await` failed without a trace.
  - **Breaking:** the methods of `ai` throw when the AI Gateway gives no usable answer, such as `{}` or a page of HTML. They returned an empty text or an object, or threw a `TypeError`. `ai.embed()` throws when the embedding is not a list of numbers.
  - The answer of a model that also gives its reasoning is its text. It was empty.
  - **Breaking:** `ai.classify()` takes the label that is the answer, or else a label that is in it as a whole word. In a language without spaces between words, such as Chinese or Japanese, any place in the text counts. With the labels "happy" and "unhappy", the answer "unhappy" gave "happy". It throws when more than one label fits.
  - `ai.extract()` finds the JSON in a code block with text around it, or with the language `JSON` in capitals. It throws when more than one block is JSON.
  - **Breaking:** an `sdk.aiGatewayUrl` that is not an http(s) URL is a `ValidationError`. The error does not repeat it.
  - A quote or a backslash in an option of `sdk` no longer breaks the script.
  - A semantic search compares the present content of a thing. After a change it compared the old content.
  - `unsubscribe()` of `events.subscribe()` and `off()` of `on.once()` work. They did nothing. `off()` of `on` removes only its own listener when the same function listens twice.
  - `stop()` and `cancel()` of a job of `every` remove the job. For `every.hour`, `every.Monday.at9am` and the like they did nothing. Such a job is only registered, and never runs.

- 391cd0f: **Breaking:** the SDK in the sandbox (`sdk: true`) no longer makes up answers. These now throw an error that says what is missing:

  - `ai` and all of its methods without `sdk: { aiGatewayUrl }`. They returned "Mock AI response to: …", or random numbers as an embedding.
  - `db.search({ semantic: true })` without `aiGatewayUrl`, or when the gateway fails. It searched the text for parts of words instead.
  - `ai.embed()` when the gateway returns no embedding. It returned `[]`.
  - `ai.classify()` when the model names none of the labels. It returned the first label.
  - `ai.extract()` when the answer is not JSON. It returned `{ _extracted: true, raw }`. JSON in a code block works now.
  - `db.generate()` and `db.get(id, { generate: true })`. They stored a thing without content.
  - `actor().send()`. It returned `{ delivered: true }`, although nothing received the message.

  `ai.classify()` no longer returns `confidence`, which was always 0.9. `next()` of a job with a cron expression is `null`, because such a job is only registered. It was one minute from now.

### Patch Changes

- 40c62a1: Fix the published static templates. `ai-evaluate/static/index.mjs`, `static/capnweb.mjs` and `static/scaffold.mjs` were cut off at the first escaped backtick of their source and did not parse.
- 6cfb42b: Make the ai-tests service work over RPC. The runner keeps callbacks that a caller passes over a service binding, and `describe()` waits for a suite whose callback is asynchronous. In `ai-evaluate`, sandboxed tests that run on the `test` binding keep their suite names and hooks, and an assertion fails its test even when the test does not await it.

## 3.0.0

Version 3.0.0 was never published to npm. Its changes first appear in version 2.7.0.

### Major Changes

- d574ed8: ai-evaluate 3.0: Cloudflare Dynamic Workers native - one code path local and production (aip-263g)

  The `evaluate()` that ships to Cloudflare is the `evaluate()` that runs
  locally: `ai-evaluate/node` loads it into a Miniflare 5 host worker with a real
  `worker_loaders` binding. The full guide, with before/after for every item
  below, is `packages/ai-evaluate/MIGRATION.md`.

  **Requirements**

  - Node >= 22 (`engines.node`); `miniflare` optional dependency `^3` ->
    `^5.20260907.0-alpha`; `esbuild` removed from `optionalDependencies` (the
    JSX/TypeScript transform is a bundled sucrase inside the worker; the host
    worker is embedded at build time).
  - A host Worker using `fetch: string[]`, `outboundRpc` or `facet` needs a
    compatibility date of `2025-11-17` or later (`ctx.exports`).

  **Breaking**

  - `SandboxEnv` has exactly `loader` and `test`; the uppercase `LOADER` / `TEST`
    aliases are gone (rename the wrangler binding to `loader`).
  - `ai-evaluate/node` exports exactly `evaluate`, `createEvaluator`,
    `createLocalRuntime`, `dispose`, `WEDGED_HOST_ERROR`, `DISPOSED_HOST_ERROR`,
    `MINIFLARE_UNAVAILABLE_ERROR`. The `miniflare-pool` API is removed; importing
    the Node entry no longer installs `process.on('exit' | 'SIGINT' | 'SIGTERM')`
    handlers. A CPU-bound loop is ended by `limits.cpuMs` on Cloudflare and by a
    Node-side backstop (`timeout + 250ms`, host replaced) locally.
  - Fetch allowlists and `outboundRpc` are enforced as the loaded worker's
    `globalOutbound` through the host's `OutboundGateway` entrypoint, which the
    host must export (`export { OutboundGateway } from 'ai-evaluate/worker'`);
    nothing inside the isolate patches `fetch` any more. A `fetch: false`
    sandbox sees workerd's own rejection message.
  - `isolation` defaults to `'fresh'` (a new isolate per call, `loader.load`);
    `'cached'` (`loader.get(workerCodeId(spec), ...)`) is the opt-in that
    carries module-scope state across calls. `outboundRpc` + `'cached'` is
    rejected (`OUTBOUND_RPC_CACHED_ERROR`).
  - `EvaluateOptions.env` now reaches the sandbox and is strings only; RPC stubs
    and structured-cloneable values go in the new `bindings`; raw host bindings
    and closures are rejected with a `ValidationError` before any loader call.
  - `evaluate()` validates every option first (`validateOptions`) and checks the
    worker's response (`assertEvaluateResult`); both are reported as error
    results.
  - `facet` requires the host to export `SandboxHost` with a Durable Object
    namespace configured; `createReplSession` is a thin client over `evaluate()`
    with a `ReplState` facet: `ReplEvalResult.exports` is gone, `ReplEvalResult`
    is an alias of `EvaluateResult`, `getContext()` is deprecated,
    `ReplSessionConfig.sandboxId` / `ReplSession.sandboxId` are new.
  - The separate dev worker template is gone: the embedded test runner is
    `generateWorkerCode({ testRunner: 'embedded' })`, selected automatically
    without `env.test`; `buildWorkerTemplate({ dev: true })` keeps meaning that.
  - `imports` is deprecated (still works, warns once) in favour of
    `dependencies` + real `import` syntax, resolved by
    `@cloudflare/worker-bundler` inside workerd with esm.sh as fallback only.

  **Removed symbols**

  - `ai-evaluate` (types): `SandboxEnv.LOADER`, `SandboxEnv.TEST`.
  - `ai-evaluate/node`: `configurePool`, `getPoolConfig`, `getPoolStats`,
    `warmPool`, `acquireInstance`, `disposePool`, `resetPool`, `PoolConfig`,
    `WorkerOptions`, `OutboundServiceHandler`; the import-time process signal
    handlers; `bundleHostWorker`, `loadHostWorker`, `HOST_MODULE`,
    `HOST_WORKER_NAME` (internal).
  - `ai-evaluate/static`: `getDomainCheckCode`, `BuildWorkerOptions.fetch`.
  - `ai-evaluate/repl`: `ReplEvalResult.exports`; `buildContextModule` (internal).
  - Internal (worker-template): `generateDevWorkerCode`,
    `generateDomainCheckCode`, `generateFetchControlCode`, `generateSandboxId`,
    the `fetch` option of `generateWorkerCode` / `buildWorkerTemplate`.
  - `package.json`: `optionalDependencies.esbuild`; `miniflare@^3`.

  **New**

  - Options: `limits`, `tails`, `compatibilityFlags`, `compatibilityDate`,
    `bindings`, `isolation`, `facet`, `sandboxId`, `jsx`, `dependencies`,
    `bundler`, `modules`; `outboundRpc` now works.
  - Subpaths: `ai-evaluate/worker` (`OutboundGateway`, `SandboxHost`) and
    `ai-evaluate/codemode` (`createExecutor` for `@cloudflare/codemode` 0.5+).
  - `VERSION` exported from `ai-evaluate` and `ai-evaluate/static`, equal to
    the package version (2.x shipped `2.1.8` from a 2.4.0 package); kept in sync
    by `pnpm sync:version`, which the root `version-packages` script runs after
    `changeset version` and `pnpm build` runs first, and witnessed by
    `test/static.test.ts`.
  - The runtime export list of `ai-evaluate` is documented under "Exports" in
    the README and pinned by `test/index.test.ts`.

  **Versioning:** `ai-evaluate` is removed from the fixed changeset group for
  this release, so only `ai-evaluate` goes to 3.0.0; packages that depend on it
  (`ai-functions`, `ai-primitives`) get the dependency-range bump and the fixed
  group moves by `ai-functions`' own minor. `ai-functions`' consumer-facing
  changes (`env.loader` only, Node >= 22 for the Node fallback) are recorded in
  its changeset and in MIGRATION.md "Versioning".

- 2d48c58: ai-evaluate: Durable Object facets for per-sandbox persistent state; the REPL is a thin client over `evaluate()` (aip-263g.10)

  New `EvaluateOptions.facet: { class, id?, binding? }` and `sandboxId`: the
  named class of `module` runs as a SQLite-backed Durable Object facet owned by
  the host worker's `SandboxHost` Durable Object for `sandboxId`, and the script
  calls it as `env.<BINDING>` (`State` -> `env.STATE`). Facet storage survives
  across evaluations and isolates, and is isolated per `sandboxId` - under
  `isolation: 'cached'` too: the sandbox identity is part of the script worker's
  content-addressed spec (the `sandbox.json` module, `SANDBOX_JSON_MODULE`), so
  a cached isolate is one per sandbox and never carries one sandbox's
  `SandboxHost` stub into another's evaluation (aip-263g.39). A plain
  class is wrapped in a `DurableObject` subclass; one that extends
  `DurableObject` runs as it is. A changed module restarts the facet on the new
  class with its storage kept; `fetch: false` / allowlists apply to facet code
  too (`outboundRpc` does not).

  **Breaking:** a Worker that calls `evaluate()` with `facet` must export
  `SandboxHost` from its main module (`export { SandboxHost } from
'ai-evaluate/worker'`) and declare it in wrangler (`durable_objects.bindings`
  with `class_name: "SandboxHost"` and a `new_sqlite_classes` migration).
  Without it the evaluation fails closed. The Miniflare host of
  `ai-evaluate/node` has it already (in-memory storage). The env key
  `__ai_evaluate_sandbox_host__` is reserved.

  **Breaking (REPL):** `createReplSession` no longer fakes persistence by
  re-serializing its context into module source (`buildContextModule` is
  gone). A session is one `sandboxId` with a `ReplState` facet: each `eval`
  hydrates the known variables from the facet, runs the code, and stores every
  structured-cloneable value back; the code that declared a function, class
  instance or symbol is replayed at the start of later evaluations instead.
  The value of an `eval` is its last expression statement (`counter.n += 1;
counter.n` -> 2). `getContext()` is deprecated (warns once, returns a snapshot
  of the stored values); `setContext` / `clearContext` apply at the next
  evaluation; `ReplSession.sandboxId` is new, and `ReplSessionConfig.sandboxId`
  resumes a sandbox (a session without one drops its storage on `close()`).
  `ReplEvalResult.exports` (never populated) is gone.

  - New `src/facets.ts`: `createFacetHost` (the logic `SandboxHost` delegates
    to), `generateFacetWorkerCode`, `facetEnvSource`, `facetBindingName`,
    `loopbackSandboxHost` and the constants, exported from `ai-evaluate`;
    `src/loopback.ts` (`loopbackExport`) now serves both loopback lookups.
  - `buildWorkerCodeWithWarnings` returns `facet` (host stub, name, spec) when
    set; `evaluate()` attaches it before running the script.
  - Workers suite: test/workers/facets.workers.test.ts; Node pool:
    test/facets.test.ts (fake loader, mocked loopback), test/repl.test.ts.

- bd4697a: ai-evaluate: local runtime is one Miniflare 5 host worker with a real LOADER binding (same `evaluate()` bytes as prod)

  **Breaking:** `ai-evaluate/node` now requires `miniflare@^5.20260907.0-alpha` (Node >= 22).
  The Miniflare 3 per-call instance and the separate dev worker template are gone.

  - `ai-evaluate/node` loads `src/host-worker.ts` (which imports `evaluate()` from
    `src/evaluate.ts`) and its module graph into a Miniflare 5 host worker whose
    `env.LOADER` is a `worker-loader` binding. Local and production execute the same
    code path.
  - New: `createLocalRuntime()` -> `{ evaluate, dispose }` and process-wide `dispose()`.
    One host per process, lazily created, reused across calls
    (test suite: ~100s -> ~13s). The host's handles are unref'd while idle, so a
    script or CLI that never calls `dispose()` still exits on its own (as with the
    per-call Miniflare 3 instance); `dispose()` is only needed to release the host
    early. `ai-functions` exposes this as `disposeSandbox()`.
  - `generateDevWorkerCode` is merged into `generateWorkerCode` as
    `testRunner: 'rpc' | 'embedded'`; it remains as a deprecated alias. `evaluate()`
    falls back to the embedded test runner when no `TEST` binding is present, so the
    `loader && test` pre-check in `node.ts` is dropped.
  - `evaluate()` now enforces `timeout` with `AbortSignal.timeout` (host-worker side).
    Locally, a CPU-bound loop wedges single-threaded workerd, so the Node side adds a
    backstop that disposes and recreates the host.
  - Fixes in the Workers entry (`evaluate.ts`) that the dev template had masked:
    script/module evaluation without tests now declares `exports` (so
    `exports.add = ...` + `script: 'return add(2, 3)'` works), honours the `fetch`
    allowlist / block option, and captures `console.debug`. Logs no longer leak between
    requests on a reused content-addressed isolate.
  - `miniflare-pool.ts` (`configurePool`, `warmPool`, `acquireInstance`, `disposePool`,
    `resetPool`) is removed - see the "remove miniflare-pool" changeset.

- 815a9ce: ai-evaluate: enforce fetch allowlists and `outboundRpc` with a `globalOutbound` gateway, not an in-isolate fetch patch (aip-263g.7)

  **Breaking:** a `fetch: string[]` allowlist (and `outboundRpc`) now needs the
  `OutboundGateway` entrypoint exported from the main module of the Worker that
  calls `evaluate()`: `export { OutboundGateway } from 'ai-evaluate/worker'`
  (new subpath; compatibility date `2025-11-17` or later for `ctx.exports`).
  Without it an evaluation that needs the gateway fails closed with an error
  result. The Miniflare host of `ai-evaluate/node` exports it already.

  - 2.x rebound `globalThis.fetch` inside the sandbox and kept the original as
    `__originalFetch__` in module scope, where the sandboxed code could reach it
    (and the prototype's `fetch` was another way past an own-property patch).
    The generated worker no longer contains any fetch control; the policy is
    the loader's `globalOutbound`: `null` for `fetch: false | null`, and for an
    allowlist or `outboundRpc` a loopback stub of `OutboundGateway` with the
    policy in its `props`. A blocked request still rejects with
    `Network access blocked: domain not in allowlist. Attempted: <host>`; a
    `fetch: false` sandbox now sees workerd's own message instead of the
    template's "fetch is disabled in this sandbox".
  - `outboundRpc` works: the gateway asks it first for every request (a
    `Response` answers, `null` declines to the `fetch` policy). It is a host
    function registered for the duration of the evaluation; `ai-evaluate/node`
    without a host env rejects it, as it does `bindings` and `tails`.
  - The allowlist joins the content-addressed spec as the `outbound.json`
    module, so a `'cached'` isolate is never reused under another policy.
  - New `src/outbound.ts`: `createOutboundGateway(allowlist, outboundRpc?,
upstream?)`, `outboundPolicy`, `blockedHostError`, and the gateway's
    constants, exported from `ai-evaluate`. `generateDomainCheckCode`,
    `generateFetchControlCode`, `getDomainCheckCode` and the `fetch` option of
    `generateWorkerCode` / `buildWorkerTemplate` are gone.
  - `buildWorkerCodeWithWarnings` returns `release()`, which forgets the
    registered interceptor once the loaded worker is done.

- fbad990: ai-evaluate: remove `miniflare-pool` and per-call Miniflare instantiation

  **Breaking:** `src/miniflare-pool.ts` is gone. `configurePool`, `getPoolConfig`,
  `getPoolStats`, `warmPool`, `acquireInstance`, `disposePool` and `resetPool` no
  longer exist; the process-wide Miniflare 5 host worker made the pool unreachable
  (nothing called `acquireInstance`) and redundant.

  - `ai-evaluate/node` exports exactly `evaluate`, `createEvaluator`,
    `createLocalRuntime` and `dispose`. `dispose()` (process-wide, or the one on a
    `createLocalRuntime()` handle) is the only lifecycle API.
  - Importing `ai-evaluate/node` no longer installs `process.on('exit' | 'SIGINT' |
'SIGTERM')` handlers - callers own shutdown. (An idle host does not keep the
    process alive, so most callers need no shutdown code at all.)
  - `loadHostWorker()` / `HOST_MODULE` / `HOST_WORKER_NAME` are internal to the
    local runtime and are no longer exported.

- db0ede1: ai-evaluate: scope the sandbox env to RPC stubs and structured-cloneable values (aip-263g.6)

  **Breaking:** `SandboxEnv` no longer accepts the uppercase `LOADER` / `TEST`
  aliases. `evaluate(options, env)` reads exactly `env.loader` (worker_loaders)
  and `env.test` (ai-tests); a wrangler config with `"binding": "LOADER"` must
  rename it to `loader`. The Miniflare host behind `ai-evaluate/node` binds its
  loader as `loader` too. `ai-functions`' `runInSandbox` follows (`env.loader`).

  **Fixed:** `EvaluateOptions.env` was documented as environment variables but
  never reached the sandbox. It now does, and it is an explicit allowlist:

  - `env?: Record<string, string>` - strings only, visible to `module`, `tests`
    and `script` as a frozen `env` object.
  - New `bindings?: Record<string, unknown>` - RPC stubs (a service binding, a
    `WorkerEntrypoint` stub, `ctx.exports.X`: anything with a `fetch` method,
    `isRpcStubLike`) and structured-cloneable values.
  - `buildWorkerCode()` merges both through the new `buildSandboxEnv()` and
    throws `ValidationError` for a non-string `env` value, a `bindings` value that
    is "not structured-cloneable and not an RPC stub" (a raw KV/D1/R2/DO binding,
    a closure), a key in both, or the reserved `TEST` key. `evaluate()` reports
    that as an error result before any loader call, so `WorkerCode.env` never
    carries a value that fails the validator and a raw host binding cannot leak.
  - The ai-tests binding is passed through as `env.TEST` only on the RPC runner
    (tests present and a `test` service bound), never for a script-only worker.
  - `ai-evaluate/node` without a host env rejects `bindings` (its HTTP/JSON
    boundary cannot carry a stub) instead of forwarding a silently narrowed value.

  New exports: `ValidationError`, `buildSandboxEnv`, `isRpcStubLike`,
  `isStructuredCloneable`, `TEST_BINDING_KEY`.

### Minor Changes

- 3111c86: ai-evaluate: reject `outboundRpc` with `isolation: 'cached'` instead of silently loading one unique worker per call (aip-263g.40)

  - The `outboundRpc` interceptor is registered per evaluation under a fresh id
    that is part of the content-addressed `outbound.json` module (so a gateway
    can never serve a released interceptor). Under `'cached'` that made every
    call a never-before-seen `loader.get` id: one unique worker per call, with
    no module-scope reuse and no warning - the cost `'cached'` exists to avoid.
    `evaluate()` now reports `OUTBOUND_RPC_CACHED_ERROR` (a `ValidationError`,
    as an error result) for the combination, before anything is registered or
    loaded. A `fetch` allowlist without `outboundRpc` is content-stable and
    caches as documented.
  - `ai-evaluate/codemode`: every call with tools, a connector or a
    `globalOutbound` goes through `outboundRpc`, so the advertised
    `evaluate.isolation: 'cached'` was inert. `isolation` is no longer part of
    `CodemodeEvaluateOptions`; `createExecutor` throws `CODEMODE_CACHED_ERROR`
    for `evaluate.isolation: 'cached'` at construction. The executor loads a
    fresh isolate per call, as codemode's own `DynamicWorkerExecutor` does.
  - New exports: `OUTBOUND_RPC_CACHED_ERROR` (`ai-evaluate`) and
    `CODEMODE_CACHED_ERROR` (`ai-evaluate/codemode`).

- b97d038: ai-evaluate: `ai-evaluate/codemode` - an `Executor` for `@cloudflare/codemode` on top of `evaluate()`; `EvaluateOptions.modules` (aip-263g.11)

  - New subpath `ai-evaluate/codemode` exporting `createExecutor(options)`: a
    `@cloudflare/codemode` (0.5+) `Executor` that runs the agent's code through
    `evaluate()` in place of the stock `DynamicWorkerExecutor`, so it gets the
    outbound gateway, content-addressed isolates, `timeout` as the CPU budget,
    `limits`, `tails` and npm `dependencies`. Options are codemode's own
    (`loader`, `timeout` default 60000, `globalOutbound` default `null`,
    `modules`, `bindings`) plus `evaluate` for the remaining `EvaluateOptions`.
    Use it as the `executor` of `createCodeTool({ tools, executor })` or
    `createCodemodeRuntime({ ctx, connectors, executor })`.
  - The contract is codemode's: `execute(code, providersOrFns, options)`
    resolves to `{ result, logs }` or `{ result: undefined, error, logs }` with
    the sandbox's error string, never a `success: false` object and never a
    throw (codemode's `runCode` raises `error` as a thrown `Error`).
  - Tool functions stay on the host: each provider namespace is a proxy in the
    sandbox whose calls are `POST https://codemode.invalid/<namespace>/<tool>`,
    answered by the host's `OutboundGateway` (`outboundRpc`) - so the host
    worker exports the gateway as it does for a fetch allowlist. Everything else
    the sandbox fetches is blocked (`globalOutbound: null`) or routed through
    the given `Fetcher`. Connectors dispatch the same way to `callTool`.
  - `@cloudflare/codemode@^0.5` is an optional peer dependency; only its types
    are imported.
  - `EvaluateOptions.modules`: extra ES modules of the loaded worker by name
    (`{ 'helper.js': '...' }`, importable as `./helper.js`), validated
    (reserved names, size) and part of the content-addressed spec.

- 0f7dd9e: ai-evaluate: JSX/TypeScript transform runs inside the worker (bundled sucrase); no esbuild

  `evaluate()` now transforms `module`, `tests` and `script` from JSX/TypeScript to
  JavaScript itself, before generating worker code, using sucrase bundled into the
  package (`src/transform-bundle.ts`). The transform therefore runs wherever
  `evaluate()` runs - Cloudflare in production, the Miniflare host worker locally -
  so JSX works identically on both paths and the content-addressed sandbox id
  hashes the source that actually runs.

  - New `jsx?: { factory?, fragment?, importSource? }` on `EvaluateOptions`
    (default `h` / `Fragment`, classic runtime; `importSource` selects the
    automatic runtime). Plain JavaScript passes through byte-identical.
  - New exports: `transformSource`, `transformOptions`, `containsJSX`, `JSXOptions`.
  - `esbuild` is gone from `optionalDependencies`. `ai-evaluate/node` no longer
    bundles the host worker at runtime: `loadHostWorker()` (replaces
    `bundleHostWorker()`) collects `host-worker` and its imports as plain ES
    modules for Miniflare - from `dist/` when installed, from `src/` (types
    stripped by the same sucrase) under vitest.

- 21a77e7: ai-evaluate: pass through `limits`, `tails`, `compatibilityFlags` and `compatibilityDate`; wire `validateOptions` and `assertEvaluateResult` into `evaluate()` (aip-263g.5)

  - `EvaluateOptions` gains `limits` (`cpuMs`, `subRequests`), `tails`,
    `compatibilityFlags` (default none) and `compatibilityDate` (default
    `COMPATIBILITY_DATE`). All four reach the Dynamic Workers spec the loader
    receives; `limits`, flags and date are content-addressed with the code,
    `tails` is a runtime binding and never changes the isolate id.
  - `limits.cpuMs` defaults to `timeout`: the effective CPU budget
    (`limits.cpuMs ?? timeout`) is applied on the entrypoint (`entrypointLimits`),
    so the same code with different timeouts still shares one cached isolate;
    the host-side `AbortSignal.timeout(timeout)` stays as the wall-clock guard.
  - `evaluate()` now calls `validateOptions` first (sizes, `timeout`, `limits`,
    compatibility settings, `tails`, `imports`) and reports a `ValidationError`
    as an error result; the worker's response is checked with
    `assertEvaluateResult` before it is returned. `validateOptions` accepts bare
    package specifiers in `imports` (`lodash`, `dayjs@1.11.10`, `@scope/pkg`),
    as the README and `evaluate()` always have.
  - `ai-evaluate/node` without a host env rejects `tails` (stubs cannot cross
    its JSON boundary), as it already did for `bindings`.
  - Workers suite: a `TailStub` tail worker (`env.TAIL`) witnesses trace
    delivery; `nodejs_compat` is witnessed via `Buffer`. Local workerd accepts
    but does not enforce `limits.cpuMs` / `limits.subRequests` (aip-263g.34), so
    those two enforcement tests probe the runtime and skip themselves until it
    does.

- f9a8899: ai-evaluate: `dependencies` resolved by `@cloudflare/worker-bundler`; real `import` syntax; esm.sh as fallback only (aip-263g.9)

  - `EvaluateOptions.dependencies` (package.json style, `{ lodash: '4.17.21' }`)
    lets `module` and `script` import npm packages with ordinary ES module
    syntax (`import { chunk } from 'lodash'`). Static imports are hoisted out of
    the user code to the worker's top level (`hoistImports`).
  - Inside workerd, `@cloudflare/worker-bundler` (0.2.3, experimental) installs
    the packages from the npm registry and bundles them with the generated
    entry (new `src/bundler.ts`, `resolveImports`). Bundler warnings are
    surfaced in `result.logs` at `warn` level. Resolved module maps are cached
    by input and installed `node_modules` by dependencies hash, per isolate.
    A package the code imports but does not declare resolves at `latest` with
    a warning.
  - `package.json` (a json module carrying the dependencies) joins the
    loaded worker's modules, so `workerCodeId` differs by dependency version.
  - esm.sh is now the fallback only: where the bundler cannot load (the
    Miniflare host of `ai-evaluate/node`), when it fails, or with
    `bundler: false`, each dependency is fetched from esm.sh as one bundled
    module and registered under its bare name; the fallback is reported as a
    `warn` log (not under an explicit `bundler: false`).
  - `imports` is deprecated: bare specifiers become `dependencies` (and are
    still aliased onto `globalThis` - `lodash` -> `_` - with a one-time
    deprecation warning); URLs are fetched as-is on both paths. `validateOptions`
    accepts bare names (`lodash`, `@scope/pkg@1.0.0`) and http(s) URLs, rejects
    `file:` and malformed names, and validates `dependencies` / `bundler`.
  - `ai-evaluate/node` no longer rewrites bare `imports` to esm.sh URLs on the
    Node side; the host worker decides how to resolve them.
  - Tests: workers suite imports real lodash through the bundler inside workerd;
    Node suite drives `resolveImports` against a stand-in bundler and the real
    installer against a mocked registry, and witnesses the esm.sh fallback with
    a fetch spy.

- 93803c4: ai-evaluate: content-address the full `WorkerCode` spec; `isolation: 'cached' | 'fresh'`

  - `generateSandboxId(code)` is replaced by `workerCodeId(spec: WorkerCode)`, which
    hashes a stable (sorted-key) serialization of the whole spec - `mainModule`,
    `modules`, `compatibilityDate`, `compatibilityFlags`, `allowExperimental`,
    `limits`, and whether `globalOutbound` is blocked - so callers with different
    compatibility flags, limits or extra modules no longer collide on one cached
    isolate. `env`, `tails` and a `globalOutbound` service do not change the id.
  - New `EvaluateOptions.isolation`: `'fresh'` (default) uses `LOADER.load(spec)` for a
    new, uncached isolate every call, so identical evaluations stay independent - the
    same per-call module scope 2.4.0 had; `'cached'` uses `LOADER.get(id, factory)` and
    shares one isolate per unique spec (the opt-in per-unique-worker/day cost control).
    Under `'cached'` the user module body runs once per isolate, so all of its
    module-scope state (`let`/`const` bindings, exported arrays and objects, the
    `exports` record, `globalThis`) persists across calls; only script locals and
    logs are per-request. Opt in only for code that is safe to re-enter.
  - `WorkerLoader` / `WorkerCode` / `WorkerStub` types track the current Dynamic
    Workers API (`load`, `compatibilityFlags`, `allowExperimental`, `limits`, `tails`,
    `getEntrypoint(name?, { props?, limits? })`, `getDurableObjectClass`).
  - `buildWorkerCode(options, testService?)`, `loadWorker(loader, code, isolation?)`,
    `workerCodeId` and `DEFAULT_ISOLATION` are exported; the two duplicated
    loader-factory closures in `evaluate.ts` are gone.

### Patch Changes

- 9ba30c2: ai-evaluate: CPU-bound loops - `limits.cpuMs` bound to `timeout`, hardened local host recovery (aip-263g.14)

  - `evaluate()` now passes `limits: { cpuMs: timeout }` to the loaded worker's
    entrypoint. `AbortSignal.timeout` is never observed by a loop that does not
    yield; on Cloudflare the CPU limit ends it instead. Per-entrypoint limits do
    not change the content-addressed isolate id, so cached isolates are unaffected.
  - `ai-evaluate/node`: evaluations caught in flight when a CPU-bound loop wedges
    the local host now fail with the exported `WEDGED_HOST_ERROR` (retryable)
    instead of a bare transport error; evaluations in flight during `dispose()`
    fail with `DISPOSED_HOST_ERROR`. Only the host that wedged is retired, even
    when several loops hit the backstop together; host startup never counts
    against `timeout`.
  - Documented the limitation: open-source workerd accepts `limits.cpuMs` but does
    not enforce it and is single-threaded, so locally the Node backstop
    (`timeout + 250ms`, then SIGKILL and a fresh host on the next call) is the
    contract. Calling `evaluate()` directly inside a local workerd (vitest-pool-
    workers) has no backstop.
  - The three "infinite loop" security tests are un-skipped against that contract.

- eb9ec75: ai-evaluate: `ai-evaluate/node` embeds the host worker at build time, so it survives being bundled

  `loadHostWorker()` located `dist/host-worker.js` and its imports beside
  `dist/node.js` via `import.meta.url`. A consumer that bundled `ai-evaluate/node`
  into its own artifact (a single-file CLI, a Next server bundle) had no such
  sibling and failed on the first `evaluate()`.

  - `scripts/build-host-worker.ts` (part of `npm run build`, after `tsc`) walks
    the emitted `dist/host-worker.js` graph once and writes the module map into
    `dist/host-worker-modules.js`; `loadHostWorker()` uses that embedded map and
    only falls back to the disk walk (`walkHostWorker()`) where the embed is the
    `src/` placeholder (vitest, `tsc --watch`).
  - New test builds a scratch `dist/`, bundles `dist/node.js` into a lone file
    with Vite the way a consumer would, and runs it from an unrelated cwd.
  - Fix: `dispose()` on an idle host re-attaches the host's handles for the
    duration of teardown. Previously an `await dispose()` at the tail of a script
    exited with Node's "unsettled top-level await" (code 13) because the idle
    host's unref'd handles let the loop drain before Miniflare had finished.

- b907460: ai-evaluate: fixes from the 3.0 integration review (aip-263g)

  - `limits.subRequests` replaces `limits.subrequests`: workerd's field is camel
    case, so the old spelling was accepted by the loader and silently ignored
    locally and in production. `validateOptions` now rejects `subrequests`
    (aip-263g.35).
  - Facets: the facet worker's spec carries `sandbox.json` too, so it is one
    isolate per sandbox. Before, the facet worker (always `loader.get`, env not
    hashed) loaded for the first sandbox served every later `sandboxId` with the
    same module, with the first sandbox's `env` and `bindings` (aip-lrjh.5).
  - `validateOptions` checks `fetch` (a string or malformed list no longer fails
    open to "allow all"), `isolation` (aip-263g.38), `outboundRpc` and `jsx`;
    `sandbox.json` is a reserved module name.
  - The outbound gateway forwards with `redirect: 'manual'`, so a redirect from
    an allowlisted host is followed by the sandbox through the gateway again,
    never by the gateway.
  - The bundler's shared install cache keeps `node_modules` only: one build's
    entry, `package.json` and `files` are no longer readable by a later build
    over the same dependencies.
  - `ai-evaluate/codemode`: tool lookup uses own properties only (`constructor`
    is not a tool); `__proto__` is reserved and never a sanitized tool name.
  - REPL `setContext(key)` requires an identifier key (it is interpolated into
    every later chunk).
  - An `outboundRpc` registration is released if building the facet spec throws.
  - Docs: `env` is visible to `script` and `tests`, not to `module` code
    (aip-263g.37, aip-lrjh.12); a `'cached'` isolate keeps the `env`, `bindings`
    and `tails` of the call that loaded it (aip-263g.36); allowlist patterns
    match the hostname only. Each has a workerd witness.

- 5c4c588: ai-evaluate: reconcile the Miniflare 5 pin, engines, and options shape (aip-263g.13)

  - `miniflare` stays pinned to `^5.20260907.0-alpha` (optional dependency): every
    Miniflare 5 release is an `-alpha` prerelease, and a bare `^5` matches none of
    them under npm semver. The range admits the first stable 5.x; re-pin to `^5`
    once one ships.
  - `ai-evaluate` now declares `engines.node >= 22`, matching Miniflare 5's own
    `engines`. On older Node, package managers skip the optional dependency at
    install time; `ai-evaluate/node` now reports the exported
    `MINIFLARE_UNAVAILABLE_ERROR` (what is missing and why, plus the resolver's
    message) instead of a bare "Cannot find package 'miniflare'". Other import
    failures pass through unchanged.
  - Documented that the local host is built with native Miniflare 5 options
    (`workers[].config` + `manifest` + `env.LOADER: { type: 'worker-loader' }`);
    the Miniflare 4 shape and `convertV4MiniflareOptions()` are no longer used
    anywhere.
  - Monorepo: CI and the root `engines.node` move to Node 22 (Node 20 is
    end-of-life and cannot install Miniflare 5).

- aef9570: ai-evaluate: `pnpm build` runs `sync:version` first, and the root `release` script orders `version-packages` -> `build` -> `publish-packages`, so `dist/version.js` and the `public/*.mjs` headers ship at the bumped version (aip-lrjh.11)

## 2.4.0

### Minor Changes

- 4d58f5f: Route ALL dynamic code execution in `ai-functions` through `ai-evaluate`'s
  V8-isolate sandbox (Cloudflare Dynamic Workers, Miniflare fallback in Node), and
  ban `new Function`/`eval`.

  - **ai-evaluate fix:** the loaded-worker binding now passes under the Dynamic
    Workers loader-factory `env:` field (was `bindings:`), so the loaded worker's
    `env.TEST` resolves and the tests/SDK eval path works. Both `loader.get`
    callbacks are annotated `Promise<WorkerCode>` so a `bindings:` typo fails
    typecheck.
  - **Path A — `type: 'code'` stays deterministic, no model:** `handler` is a
    direct call (unchanged); inline `code` now runs via `evaluate({ script })`
    instead of `new Function` (JSON-serializable args only).
  - **Path B — new `generateAndRunCode`:** the non-deterministic generate → run →
    test → return capability. A model authors code, the sandbox runs and tests it,
    and the executed result is returned. Separate from `type: 'code'` so
    determinism is never blurred; string-only `generateCode()` is retained.
  - An optional `env` (host Workers env carrying `LOADER` + `TEST`) threads through
    `DefinedFunction.call(args, env?)` and `generateAndRunCode(def, args, env?)`;
    when absent, execution falls back to the Miniflare-backed Node runtime.

  `ai-functions` now depends on `ai-evaluate` (`workspace:^`). Both packages are in
  the fixed-version group, so this minor bump cascades across the group.

## 2.3.0

### Patch Changes

- c858725: Fix worker_loaders API to use getEntrypoint().fetch() instead of worker.fetch()

## 2.1.3

### Patch Changes

- Documentation and testing improvements

  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

- Updated dependencies
  - ai-functions@2.1.3
  - ai-tests@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - ai-tests@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-functions@2.0.3
  - ai-tests@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - ai-tests@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.1
  - ai-tests@2.0.1
