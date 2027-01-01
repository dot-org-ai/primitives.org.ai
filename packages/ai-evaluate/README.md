# ai-evaluate

![Stability: Experimental](https://img.shields.io/badge/stability-experimental-red)

Runtime sandboxed execution of AI-generated (or otherwise untrusted) code in V8 isolates, backed by Cloudflare Workers `worker_loaders` in production and Miniflare locally.

> **Upgrading from 2.x?** 3.0 runs the same `evaluate()` locally and in
> production, requires Node >= 22 (>= 22.19 and Miniflare 5 for
> `ai-evaluate/node`), drops the `LOADER` / `TEST`
> env aliases and the miniflare-pool API, and enforces fetch allowlists with a
> host-side gateway. See [MIGRATION.md](./MIGRATION.md) for every breaking
> change and what to do about it.

## Lifecycle

**Runtime (production).** `ai-evaluate` is for executing untrusted code while your application is serving real requests — agent-generated scripts, user-supplied snippets, dynamic tool implementations. Reach for it when you need to run code you didn't write at request time without exposing your host environment.

## Not for

- **Replacing your test runner.** Unit and integration tests should use [`ai-tests`](../ai-tests) plus `vitest`. `ai-evaluate` runs _inside_ production; it isn't a vitest substitute.
- **A/B testing variants under traffic.** Use [`ai-experiments`](../ai-experiments) for production traffic splitting and outcome measurement.
- **Trusted, statically-known code.** If you wrote and shipped the code yourself, just call it directly — sandboxing has overhead.

---

**You need to run user code. But untrusted code is terrifying.**

One malicious snippet could crash your server, access your file system, or make unauthorized network requests. You've seen the horror stories. You know the risks.

What if you could run any code with confidence?

## The Solution

`ai-evaluate` runs untrusted code in V8 isolates. It has no file system, no `process.env` of yours, and no network if you say `fetch: false`. It can read and use [what you give it](#what-the-code-can-read).

```typescript
// Before: Dangerous eval
const result = eval(userCode) // Could do ANYTHING

// After: Sandboxed execution
import { evaluate } from 'ai-evaluate'

const result = await evaluate({ script: userCode, fetch: false }, env)
// Runs in an isolated V8 context, without network and without secrets
```

## Quick Start

### REST API (eval.workers.do)

Try it now with curl:

```bash
# Simple script execution
curl -X POST https://eval.workers.do \
  -H "Content-Type: application/json" \
  -d '{"script": "return 1 + 1"}'
# {"success":true,"value":2,"logs":[],"duration":2}

# With module exports
curl -X POST https://eval.workers.do \
  -H "Content-Type: application/json" \
  -d '{"module": "export const add = (a, b) => a + b", "script": "return add(2, 3)"}'
# {"success":true,"value":5,"logs":[],"duration":2}

# With console output
curl -X POST https://eval.workers.do \
  -H "Content-Type: application/json" \
  -d '{"script": "console.log(42); return 42"}'
# {"success":true,"value":42,"logs":[{"level":"log","message":"42",...}],"duration":2}

# With npm dependencies (real import syntax)
curl -X POST https://eval.workers.do \
  -H "Content-Type: application/json" \
  -d '{"script": "import { chunk } from \"lodash\"; return chunk([1, 2, 3, 4, 5, 6], 2)", "dependencies": {"lodash": "4.17.21"}}'
# {"success":true,"value":[[1,2],[3,4],[5,6]],"logs":[],"duration":42}

# A module that imports, a script that uses its exports
curl -X POST https://eval.workers.do \
  -H "Content-Type: application/json" \
  -d '{"module": "import dayjs from \"dayjs\"; export const today = () => dayjs().format(\"YYYY-MM-DD\")", "script": "return today()", "dependencies": {"dayjs": "1.11.10"}}'
# {"success":true,"value":"2026-01-25","logs":[],"duration":35}
```

This API does not identify its callers, so scripts there have no network access,
and options such as `isolation`, `facet` and `fetch` are refused. They work in a
Worker of your own; read the notes at the top of
[`example/src/index.ts`](https://github.com/dot-org-ai/primitives.org.ai/blob/main/packages/ai-evaluate/example/src/index.ts) before you offer them to others.

### Deploy Your Own

The example is in the repository, not in the npm package:

```bash
git clone https://github.com/dot-org-ai/primitives.org.ai.git
cd primitives.org.ai
pnpm install
pnpm --filter ai-evaluate build
cd packages/ai-evaluate/example
```

In `wrangler.jsonc`, set `account_id` to your account and remove `routes`. Then deploy:

```bash
npx wrangler@4 deploy
```

See [`example/`](https://github.com/dot-org-ai/primitives.org.ai/tree/main/packages/ai-evaluate/example) for a complete working Worker.

### Cloudflare Workers (Production)

**1. Install**

```bash
pnpm add ai-evaluate
```

**2. Configure wrangler.jsonc**

> **Important**: Requires wrangler v4+ (`pnpm add -D wrangler@4`)

```jsonc
{
  "name": "my-worker",
  "main": "src/index.ts",
  "compatibility_date": "2026-01-01",
  "worker_loaders": [{ "binding": "loader" }]
}
```

**3. Use in your Worker**

```typescript
import { evaluate } from 'ai-evaluate'

// Needed for `fetch: [...]` allowlists and `outboundRpc`: evaluate() binds a
// loopback stub of this entrypoint as the sandbox's outbound (see
// "Network Access Control" below). SandboxHost is needed for `facet` (see
// "Persistent state: facets"), and must also be declared in wrangler.jsonc:
//   "durable_objects": { "bindings": [{ "name": "SANDBOX_HOST", "class_name": "SandboxHost" }] },
//   "migrations": [{ "tag": "v1", "new_sqlite_classes": ["SandboxHost"] }]
export { OutboundGateway, SandboxHost } from 'ai-evaluate/worker'

export default {
  async fetch(request: Request, env: Env) {
    const result = await evaluate({ script: 'return 1 + 1' }, env)
    return Response.json(result)
    // { success: true, value: 2, logs: [], duration: 5 }
  },
}

interface Env {
  loader: unknown
}
```

### Node.js / Local Development

For local development, import from the `/node` subpath. It runs the **same
`evaluate()` that ships to Cloudflare** inside a Miniflare 5 host worker whose
`env.loader` is a real `worker_loaders` binding, so local behaviour is Dynamic
Workers behaviour rather than a separate dev template.

```bash
pnpm add ai-evaluate   # Miniflare 5 requires Node >= 22.19
```

`miniflare` is an optional dependency of ai-evaluate, pinned to the exact
version that ai-evaluate is tested with, `5.20261217.1`. Miniflare changes how a
worker is described between releases of 5.x, and each release brings another
`workerd`, so a range could break local evaluation without a change here. If you
name `miniflare` in your own package.json, use the same version. Miniflare 5
declares `engines.node >= 22.19.0` (on Node 23, it needs 23.8), so on older Node
your package manager can skip the optional dependency at install time, and the
first `evaluate()` fails with
`MINIFLARE_UNAVAILABLE_ERROR` (exported from `ai-evaluate/node`) saying so.
The `.` export runs inside Workers and is unaffected.

```typescript
import { evaluate, dispose } from 'ai-evaluate/node'

const result = await evaluate({ script: 'return 1 + 1' })
// { success: true, value: 2, logs: [], duration: 50 }

await dispose() // optional: release the process-wide host worker early (test teardown)
```

One host worker is created lazily per process and reused for every call; each
`evaluate()` still runs in its own dynamically-loaded isolate. While no
evaluation is in flight the host's handles (workerd child, loopback server) are
unref'd, so a script or CLI that never calls `dispose()` still exits on its own
as soon as its work is done; workerd is reaped on exit. `dispose()` only
matters when you want the host gone before the process ends.

The host is constructed with native Miniflare 5 options - one
`workers[].config` carrying a `manifest` of modules and the loader as
`env.loader: { type: 'worker-loader' }` - not the Miniflare 4 shape
(`modules: true`, `script`, `workerLoaders`), which Miniflare 5 accepts only
through its `convertV4MiniflareOptions()` shim. ai-evaluate no longer uses that
shim anywhere.

The host worker's modules are embedded in the published package at build time
(`dist/host-worker-modules.js`), so `ai-evaluate/node` can be bundled into your
own artifact - a single-file CLI, a Next.js server bundle - and still work:
nothing is read from disk beside the package at runtime. Only `miniflare` has
to stay resolvable (keep it external when you bundle).

For an isolated runtime (e.g. per test file) use `createLocalRuntime()`:

```typescript
import { createLocalRuntime } from 'ai-evaluate/node'

const runtime = createLocalRuntime()
const result = await runtime.evaluate({ script: 'return 1 + 1' })
await runtime.dispose()
```

#### Timeouts and CPU-bound scripts

`timeout` is enforced in two layers, and which one fires depends on what the
script is doing:

| Script                                      | Cloudflare                                                                                                     | Local (`ai-evaluate/node`)                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Slow but yielding (`await setTimeout(...)`) | `AbortSignal.timeout` in `evaluate()` → `Timeout: Script execution exceeded {timeout}ms`                       | same                                                                          |
| Promise that never settles                  | workerd hang detection, or the timeout                                                                         | same                                                                          |
| CPU-bound loop (`while (true) {}`)          | the loaded worker's `limits.cpuMs`, bound to `timeout`, throws out of the loop (the runtime's CPU-limit error) | Node backstop: `Timeout: ...` at `timeout + 250ms`, then the host is replaced |

A loop that never yields is never interrupted by `AbortSignal.timeout` - the
signal is only observed when the script returns to the event loop. On
Cloudflare `evaluate()` therefore also passes `limits: { cpuMs: limits.cpuMs ??
timeout }` to the loaded worker's entrypoint (per-entrypoint limits do not
change the content-addressed isolate id, so cached isolates are unaffected; an
explicit `limits.cpuMs` is used as given). **Open-source
workerd accepts `limits.cpuMs` but does not enforce it**, and runs every loaded
worker on the host worker's single thread, so locally a CPU-bound loop also
stalls the host's own timers. The Node side is the local contract for that case:

- The evaluation that looped returns `Timeout: Script execution exceeded
{timeout}ms` about 250ms after its timeout; the wedged host is then
  SIGKILLed and the next `evaluate()` starts a fresh one (~1s cold start).
- Any other evaluation in flight on that host fails with `WEDGED_HOST_ERROR`
  (exported from `ai-evaluate/node`) rather than a transport error, and can be
  retried.
- `dispose()` while evaluations are in flight fails them with
  `DISPOSED_HOST_ERROR`; the runtime is reusable afterwards.
- The time before the script starts never counts against `timeout`. The start
  of the host has its own limit of 60 seconds, and so has what the host does
  before each script, such as the download of packages. After that limit the
  downloads end and the script never starts, so you can safely try again. If
  the host does not say so within a few seconds, it is replaced, and `error`
  says that the script may have run.

The backstop only exists on the Node side. When `evaluate()` from `ai-evaluate`
is called directly inside a local workerd with a loader binding (e.g. under
`@cloudflare/vitest-pool-workers`), a CPU-bound loop wedges that workerd until
the process is restarted - there is nothing outside it to abort the request.

When the environment has no `test` (ai-tests) binding, tests run on the worker's
embedded vitest-compatible runner (`generateWorkerCode({ testRunner: 'embedded' })`);
with the binding they proxy to ai-tests over RPC (`testRunner: 'rpc'`).

### Host env: `loader` and `test`

`evaluate(options, env)` reads exactly two bindings from the host env (the
`OutboundGateway` and `SandboxHost` exports are reached as loopback bindings,
`ctx.exports`, not through env):

```typescript
interface SandboxEnv {
  loader?: WorkerLoader // worker_loaders binding - required
  test?: TestServiceBinding // ai-tests service binding - optional
}
```

**3.0 breaking change:** the uppercase aliases `LOADER` and `TEST` accepted by
2.x are gone. A wrangler config with `"worker_loaders": [{ "binding": "LOADER" }]`
now fails with "Sandbox requires worker_loaders binding `loader`" - rename the
binding to `loader` (and an ai-tests service binding to `test`).

## API Reference

### evaluate(options, env?)

```typescript
interface EvaluateOptions {
  module?: string // Module code with exports
  tests?: string // Vitest-style test code
  script?: string // Script to execute
  timeout?: number // Default: 5000ms, max: 60000ms (wall clock)
  limits?: { cpuMs?: number; subRequests?: number } // Runtime-enforced limits (see below)
  tails?: unknown[] // Tail workers receiving trace events (see below)
  compatibilityFlags?: string[] // e.g. ['nodejs_compat'] (default: none)
  compatibilityDate?: string // YYYY-MM-DD (default: the package's COMPATIBILITY_DATE)
  env?: Record<string, string> // String environment variables (see below)
  bindings?: Record<string, unknown> // RPC stubs and structured-cloneable values (see below)
  sdk?: SDKConfig | boolean // Enable $, db, ai globals
  dependencies?: Record<string, string> // npm packages to import (see External Imports)
  bundler?: boolean // Resolve them with @cloudflare/worker-bundler (default: true)
  modules?: Record<string, string> // Extra ES modules of the worker, importable as ./name.js
  imports?: string[] // Deprecated: packages as globals (see External Imports)
  isolation?: 'fresh' | 'cached' // Isolate reuse policy (default: 'fresh', see below)
}
```

With `sdk: true`, the script has its own `db`, `on`, `send`, `queue`, `actions`, `artifacts`,
`events` and `track`. They work in memory, and end with the script.

`every('5m', handler)` runs while the script does. The duration is a number with `ms`, `s`, `m`,
`h`, `d` or `w`. All other forms are only registered and never run: a cron expression,
`every.hour(handler)`, `every.Monday.at9am(handler)`, `every.minutes(5)(handler)` and
`every('5 minutes', handler)`. `stop()` removes a job of either kind.

`ai` and `db` never make up an answer:

- `ai` and `db.search({ semantic: true })` need `sdk: { aiGatewayUrl }`, the address of a Cloudflare
  AI Gateway, and throw without it. They also throw when the gateway fails or gives no usable answer.
  A login in the address (`https://user:password@…`) is refused, because it would not be sent: use
  `aiGatewayToken`. A redirect to another host is refused too, so set the final address.
- With `aiGatewayToken` or `token`, your Worker must export `OutboundGateway`, which adds it: see
  [What the code can read](#what-the-code-can-read). Without the export, the evaluation fails.
- `ai.classify()` throws when the model names none of the labels, or more than one.
- `ai.extract()` throws when the answer is not JSON. It does not check the JSON against the schema.
- `db.generate()` and `actor().send()` throw, because the local SDK does not have them.

Every option is validated at the top of `evaluate()` (`validateOptions`):
sizes, `timeout`, `limits`, `compatibilityFlags`, `compatibilityDate`, `tails`,
`dependencies`, `imports`, `fetch`, `isolation`, `outboundRpc` and `jsx` are checked before anything is transformed or loaded, and a
`ValidationError` comes back as an error result (`success: false`, `error`
naming the option). What the loaded worker answers is checked too
(`assertEvaluateResult`): a response that is not a well-formed `EvaluateResult`
is reported as `Invalid EvaluateResult: ...` rather than returned as one.

### Limits, tails and compatibility

These map directly onto the Dynamic Workers spec the loader receives:

| Option               | Where it lands                                                 | Content-addressed?                                      |
| -------------------- | -------------------------------------------------------------- | ------------------------------------------------------- |
| `limits.cpuMs`       | `WorkerCode.limits` (as given) and the entrypoint's CPU budget | yes (the spec's `limits`; the entrypoint budget is not) |
| `limits.subRequests` | `WorkerCode.limits`                                            | yes                                                     |
| `compatibilityFlags` | `WorkerCode.compatibilityFlags` (default `[]`)                 | yes                                                     |
| `compatibilityDate`  | `WorkerCode.compatibilityDate` (default `COMPATIBILITY_DATE`)  | yes                                                     |
| `tails`              | `WorkerCode.tails` (the same array)                            | no - a runtime binding                                  |

```typescript
await evaluate(
  {
    script: 'console.log("hi"); return Buffer.from("hi").toString("base64")',
    limits: { cpuMs: 50, subRequests: 2 }, // CPU and outbound-request caps, enforced by the runtime
    compatibilityFlags: ['nodejs_compat'], // Buffer, process, node: builtins
    tails: [env.TAIL], // a tail worker: gets console output, exceptions, outcome
  },
  env
)
```

`limits.cpuMs` defaults to `timeout`: CPU time never exceeds wall time, so the
default cannot cut off a script the timeout would have let finish, and it is
what ends a CPU-bound loop (see [Timeouts and CPU-bound
scripts](#timeouts-and-cpu-bound-scripts)). The effective CPU budget
(`limits.cpuMs ?? timeout`) is applied on the entrypoint, where it does not
change the isolate id, so the same code with different timeouts is still one
cached isolate; an explicit `limits` object is part of the spec and does.

Cloudflare enforces `limits`; **open-source workerd (local) accepts and ignores
them** - `compatibilityFlags`, `compatibilityDate` and `tails` are honoured
locally. `tails` need a live loader: like `bindings`, they cannot cross the
`ai-evaluate/node` JSON boundary, so the local Node host rejects them; a
`WorkerEntrypoint` with a `tail(events)` handler bound as a service is the
usual tail worker.

### Sandbox env: `env` and `bindings`

The loaded worker's `env` is an explicit allowlist, so a host binding can never
leak into the isolate by accident. `tests` and `script` see it as a frozen
`env` object; `module` code runs at module scope, before any request, and
does not see `env` (a `ReferenceError`) - pass values in from `script` /
`tests` as arguments:

```typescript
await evaluate(
  {
    script: 'return { who: env.WHO, pong: await env.svc.ping() }',
    env: { WHO: 'sandbox' }, // strings only
    bindings: { svc: env.PING }, // RPC stubs and structured-cloneable values
  },
  env
)
```

| Option     | Accepts                                                                                                                                                                                          | Rejected with `ValidationError`                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `env`      | strings                                                                                                                                                                                          | anything that is not a string                                                |
| `bindings` | RPC stubs (a service binding, a `WorkerEntrypoint` stub, `ctx.exports.X` - anything with a `fetch` method, see `isRpcStubLike`) and structured-cloneable values (`structuredClone` accepts them) | raw KV / D1 / R2 / Durable Object namespace bindings, functions and closures |

To give the sandbox access to a raw binding, wrap it in a `WorkerEntrypoint`
service and pass that stub: the isolate then holds a capability you wrote, not
the binding itself. The key `TEST` is reserved for the ai-tests service binding,
and a key may not appear in both `env` and `bindings`. The validator runs in
`buildWorkerCode()` before any loader call; `evaluate()` reports its
`ValidationError` as an error result (`success: false`, `error` matching
`not structured-cloneable and not an RPC stub`).

`bindings` need a live loader: `ai-evaluate/node` without a host env reaches
its Miniflare host over an HTTP/JSON boundary that cannot carry a stub, so it
rejects `bindings` instead of forwarding a silently narrowed value. `env`
(strings) works on every path.

### Persistent state: `facet` and `sandboxId`

A sandbox can keep state across evaluations - in its own SQLite-backed
Durable Object, not in a re-serialized context. Name a class of `module` as
the sandbox's **facet**, and the class runs as a Durable Object facet owned by
the host worker's `SandboxHost` Durable Object for `sandboxId`. The script
calls it as `env.<BINDING>` (the class name in CONSTANT_CASE, or
`facet.binding`):

```typescript
const options = {
  module: `
    export class State {
      constructor(ctx) {
        this.sql = ctx.storage.sql
        this.sql.exec('CREATE TABLE IF NOT EXISTS counter (n INTEGER NOT NULL)')
      }
      incr() {
        const n = (this.sql.exec('SELECT n FROM counter').toArray()[0]?.n ?? 0) + 1
        this.sql.exec('DELETE FROM counter')
        this.sql.exec('INSERT INTO counter (n) VALUES (?)', n)
        return n
      }
    }`,
  script: 'return await env.STATE.incr()',
  facet: { class: 'State' },
  sandboxId: 'user-42',
}

await evaluate(options, env) // { success: true, value: 1 }
await evaluate(options, env) // { success: true, value: 2 } - same sandboxId, same SQLite
await evaluate({ ...options, sandboxId: 'user-43' }, env) // value: 1 - isolated
```

| Option          | Meaning                                                                                                                                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `facet.class`   | The export of `module` to run as the facet. A plain class receives `(ctx, env)` and is wrapped in a `DurableObject` subclass (workerd only routes RPC to those); a class that `extends DurableObject` from `cloudflare:workers` runs as it is. |
| `facet.id`      | The facet's Durable Object id; default derived by the runtime from the sandbox and the class name.                                                                                                                                             |
| `facet.binding` | The env key of the facet in the script (default `State` -> `STATE`). May not collide with `env`, `bindings` or `TEST`.                                                                                                                         |
| `sandboxId`     | Which `SandboxHost` owns the facet: evaluations with the same id share storage. Required with `facet`.                                                                                                                                         |

Whoever chooses `sandboxId` can read and change that sandbox's state. Set it from
an identity that you verified, never from the request itself.

How it is wired (see `src/facets.ts`): `evaluate()` builds a second,
content-addressed **facet worker** from `module` and its imports (no script,
no capnweb; the module plus the sandbox identity) and attaches it to `ctx.exports.SandboxHost.getByName(sandboxId)`;
the Durable Object loads it through its own `loader` binding and starts the
facet on the first call (`ctx.facets.get`). The facet stub never leaves the
Durable Object - workerd does not serialize facet stubs, nor a dynamic
worker's `DurableObjectClass` - so the script worker receives a stub of the
`SandboxHost` under a reserved env key, and `env.STATE` is a proxy whose
method calls are `invoke` RPCs and whose `fetch()` reaches the class's
`fetch` handler. The script can get that stub, because `cloudflare:workers`
exports the whole env of the loaded worker. So it leads to a door: another
`SandboxHost` object, which only passes calls on to this one facet of this one
sandbox. It loads no code, deletes nothing, and reaches no other facet or
sandbox. Only `evaluate()` on the host attaches a facet, with the outbound
policy of the evaluation. Each call of a facet is therefore two Durable Object
requests. The facet keeps running across evaluations
(in-memory state included) as long as they have the same `module`, imports
(also those of `script`), `env`, `bindings`, limits, compatibility settings,
`fetch` policy and `outboundRpc` function. With other ones it restarts, and only its SQLite storage is kept.
An RPC stub in `bindings` is not compared: the facet keeps the stub that it
started with.

**Evaluations of one `sandboxId` that run at the same time need the same ones
too.** When one of them changes the facet, the calls of the others fail with
`another evaluation of this sandboxId changed the facet`. Otherwise a script
with `fetch: false` could use the network of another evaluation. Run them one
after the other, or give each its own `sandboxId`.

Outbound policy applies to facet code too (`fetch: false`, an allowlist,
`outboundRpc`). `outboundRpc` answers a facet only while an evaluation that has
it runs: between evaluations, the requests of the facet fail. They also fail if
the facet runs in another isolate than `evaluate()`, because the function cannot
go there. Pass the same function each time, in the same isolate, if the facet
should keep running: a new function restarts it, and so does the same code in
another isolate, because it is another function there. Both workers
carry the sandbox identity in their content-addressed spec (the
`sandbox.json` module: `sandboxId` and the facet class). For the script
worker that keeps a `'cached'` isolate - whose env holds one sandbox's
`SandboxHost` stub - from being handed another sandbox's script, so `user-43`
above gets `value: 1` under `'cached'` as well. For the facet worker, which is
always `loader.get` so the class stays hot, it means one facet isolate per
sandbox: the `env` and `bindings` a facet class sees are its own sandbox's,
never those of whichever sandbox first attached the module.

`ai-evaluate/node` has the `SandboxHost` on its Miniflare host, with
in-memory storage that lives as long as that host. In your own Worker,
export `SandboxHost` from the main module and declare it in wrangler (see
"Cloudflare Workers" above); without it an evaluation with `facet` fails
closed with an error naming the export.

### Isolate reuse: `isolation`

Every evaluation is one `WorkerCode` spec (modules, compatibility date and
flags, limits). `isolation` decides how the Dynamic Workers loader turns that
spec into an isolate:

| `isolation`         | Loader call                               | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `'fresh'` (default) | `loader.load(spec)`                       | A new, uncached isolate every call: nothing at module scope survives between evaluations, so identical calls return identical results.                                                                                                                                                                                                                                                                                                                                   |
| `'cached'`          | `loader.get(workerCodeId(spec), factory)` | Identical specs share one isolate, and its module-scope state. Dynamic Workers are billed per unique worker per day, so this is the opt-in cost control for code that is safe to re-enter. The isolate keeps the `env`, `bindings` and `tails` of the call that loaded it (none is part of the id): a later call with the same spec but other values is served by that isolate, and its own values are ignored. Do not pass per-caller secrets or stubs with `'cached'`. |

`workerCodeId(spec)` content-addresses the spec - `mainModule`, `modules`,
`compatibilityDate`, `compatibilityFlags`, `allowExperimental`, `limits`,
whether outbound fetch is blocked, and the token of `sdk` - with SHA-256. Bindings (`env`, `tails`, a `globalOutbound`
service) never change the id, so the same code with different bindings is still
one unique worker. What must not be shared across callers goes into `modules`
instead, where it is hashed: the fetch allowlist as `outbound.json`, and with a
`facet` the sandbox identity (`sandboxId` and the facet class) as
`sandbox.json` - so a `'cached'` isolate is one per sandbox, reused across
evaluations of the same `sandboxId` and never across sandboxes.

`outboundRpc` cannot be combined with `'cached'`: the interceptor is a host
function registered per evaluation under an id that is part of `outbound.json`
(so a gateway can never serve a released interceptor), which means no two
evaluations could ever share an isolate - `'cached'` would be one unique worker
per call. `evaluate()` reports `OUTBOUND_RPC_CACHED_ERROR` for the combination
instead of doing that silently; the `ai-evaluate/codemode` executor, whose tool
calls go through `outboundRpc`, does not accept `isolation` at all.

What persists on a reused (`'cached'`) isolate: your `module` runs once, at
module scope of the generated worker, so **everything it declares** persists
across evaluations of the same spec - `let`/`const` bindings, exported arrays
and objects, the `exports` record, and anything on `globalThis`. Only `script`
locals and captured logs are per-request. A `let n = 0; export const inc = () =>
++n` module returns `1`, then `2`, then `3` under `'cached'`; under `'fresh'`
(the default, and the 2.x behaviour) every call returns `1`.

```typescript
import { evaluate, buildWorkerCode, workerCodeId } from 'ai-evaluate'

await evaluate({ script: 'return 1' }, env) // fresh (default): new isolate
await evaluate({ script: 'return 1', isolation: 'cached' }, env) // one isolate per unique spec

// Inspect the id an evaluation will be cached under
const id = workerCodeId(await buildWorkerCode({ script: 'return 1' }))
```

### External Imports

Sandboxed code can `import` npm packages. Declare them in `dependencies`
(package.json style) and import them with ordinary ES module syntax in
`module` or `script`:

```typescript
const result = await evaluate(
  {
    module: `
    import { chunk } from 'lodash'
    import dayjs from 'dayjs'
    export const chunks = chunk([1, 2, 3, 4, 5, 6], 2)
    export const today = () => dayjs().format('YYYY-MM-DD')
  `,
    script: 'return { chunks, today: today() }',
    dependencies: { lodash: '4.17.21', dayjs: '^1.11.0' },
  },
  env
)
```

Versions are versions, ranges without spaces, or tags (`4.17.21`, `^4`, `latest`), not URLs or paths; subpaths
(`import { cors } from 'hono/cors'`) and scoped packages work. A package the
code imports but does not declare is resolved at `latest` and reported in
`logs` as a warning - pin it. `dependencies` are part of the content-addressed
spec (a `package.json` module in the loaded worker), so `lodash@4.17.21` and
`lodash@4.17.20` are two workers.

**How they are resolved.** Inside the worker that runs `evaluate()`,
[`@cloudflare/worker-bundler`](https://www.npmjs.com/package/@cloudflare/worker-bundler)
installs the packages from the npm registry and bundles them with the
generated entry (esbuild-wasm) into one module - real packages, CommonJS
interop, no CDN in the loop. The bundler runs only inside workerd with package
resolution (a wrangler-bundled deployment, `@cloudflare/vitest-pool-workers`);
its warnings (an install failure, a package it could not fully resolve)
appear in `result.logs` at `warn` level, also when the evaluation fails. If npm
does not deliver a package (404, 503, no such version), `error` names the
missing module and gives the reason; esm.sh is not asked then. Resolved bundles are cached per
isolate by their input, and installed `node_modules` per set of dependencies,
so repeated evaluations over the same packages do not touch the registry. The
caches hold at most 48 MiB, and nothing that came with a warning. An install
over 32 MiB is not cached, so each new script over it installs again. Source
maps, Markdown and type declarations do not count: they are left out, and
installed again only for a script that imports one.

**esm.sh is the fallback, not the path.** Where the bundler cannot load -
the local Miniflare host of `ai-evaluate/node`, which runs `evaluate()` as a
plain module graph - or when it cannot bundle a package, or with `bundler: false`, each
dependency is fetched from `https://esm.sh/<name>@<version>` as a single
bundled module and registered under its bare name, so the same `import`
syntax keeps working. A syntax error in your own code is reported at once
instead, but an import that a package does not export uses the fallback,
because the bundler can have installed another version. The fallback is announced with a `warn` log entry
(except under an explicit `bundler: false`). Its limits: no subpath imports
(`hono/cors`), and packages whose esm.sh bundle pulls Node polyfills
(`/node/buffer.mjs`) will not load; on the bundler path these work.

Known bundler limits (0.2.x, experimental): a flat `node_modules` (one
version per package across the tree), text-only tarball extraction (no
`.wasm` / `.node` files), and no PAX tar headers (paths over 100 characters
are dropped).

**`imports` (deprecated).** The 2.x option still works: bare specifiers
(`lodash`, `dayjs@1.11.10`, `@faker-js/faker`) are treated as `dependencies`
and resolved the same way; http(s) URLs are fetched as-is on both paths. Each
package is additionally aliased onto `globalThis` under its name (`lodash` →
`_` and `lodash`, `dayjs` → `dayjs`, `@faker-js/faker` → `faker_js_faker`;
the last one also as `pkg`). This aliasing prints a one-time deprecation
warning; prefer `dependencies` and `import`.

```typescript
// 2.x style, still supported
await evaluate({ imports: ['lodash'], script: 'return _.chunk([1, 2], 1)' }, env)

// Full URLs (custom CDNs) are fetched as-is and exposed the same way
await evaluate(
  { imports: ['https://esm.sh/lodash@4.17.21'], script: 'return _.chunk([1, 2], 1)' },
  env
)
```

### EvaluateResult

```typescript
interface EvaluateResult {
  success: boolean // Execution succeeded
  value?: unknown // Script return value
  logs: LogEntry[] // Console output
  testResults?: TestResults // Test results if tests provided
  error?: string // Error message if failed
  duration: number // Execution time in ms
}
```

### createEvaluator(env)

Bind to a Cloudflare Workers environment for cleaner syntax:

```typescript
import { createEvaluator } from 'ai-evaluate'

export default {
  async fetch(request, env) {
    const sandbox = createEvaluator(env)
    const result = await sandbox({ script: 'return 1 + 1' })
    return Response.json(result)
  },
}
```

### createExecutor(options) - Code Mode (`ai-evaluate/codemode`)

[`@cloudflare/codemode`](https://www.npmjs.com/package/@cloudflare/codemode)
(0.5+) lets an agent write code that calls its tools instead of making one
tool call at a time, and runs that code through a pluggable `Executor`.
`ai-evaluate/codemode` is an `Executor` on top of `evaluate()`: the agent's
code gets this sandbox - the outbound gateway, content-addressed isolates,
`timeout` as the CPU budget, `limits`, `tails`, npm `dependencies` - in place
of the stock `DynamicWorkerExecutor`.

```typescript
import { createCodeTool, createCodemodeRuntime } from '@cloudflare/codemode'
import { createExecutor } from 'ai-evaluate/codemode'
export { OutboundGateway } from 'ai-evaluate/worker' // tool calls come back through it

// As the executor of createCodeTool (an AI SDK tool the model writes code for)
const executor = createExecutor({ loader: env.loader })
const codemode = createCodeTool({ tools, executor })

// Or of a durable codemode runtime (approvals, replay, snippets)
const runtime = createCodemodeRuntime({ ctx, connectors, executor })
```

`createExecutor` takes codemode's own `DynamicWorkerExecutorOptions` and maps
them onto an evaluation:

| Option           | Default  | Maps to                                                                                                               |
| ---------------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `loader`         | required | the `worker_loaders` binding `evaluate()` loads into (passed explicitly, so any binding name works here)              |
| `timeout`        | `60000`  | `timeout` (wall clock) and the loaded worker's CPU budget (`limits.cpuMs`)                                            |
| `globalOutbound` | `null`   | `null`: `fetch: false` - the sandbox has no network; a `Fetcher`: every non-tool request goes through it, on the host |
| `modules`        | `{}`     | `EvaluateOptions.modules` - `await import('./name.js')` in the code                                                   |
| `bindings`       | `{}`     | `EvaluateOptions.bindings` - RPC stubs and cloneable values, as `env.NAME`                                            |
| `evaluate`       | -        | the remaining `EvaluateOptions` (`limits`, `tails`, `compatibilityFlags`, `dependencies`, ...); not `isolation`       |

Every call loads a fresh isolate, as codemode's own `DynamicWorkerExecutor`
does: a tool call goes through `outboundRpc`, whose interceptor is registered
per call, so there is no spec two calls could share. `createExecutor` throws
`CODEMODE_CACHED_ERROR` for `evaluate.isolation: 'cached'` rather than
accepting an option it cannot honour.

The result is codemode's `ExecuteResult`: `{ result, logs }` on success,
`{ result: undefined, error, logs }` with the sandbox's own error string
otherwise - never a `success: false` object, and never a throw (codemode's
`runCode` raises `error` as `Error('Code execution failed: ...')` for the
model). `logs` are the sandbox's console lines, `[warn]`/`[error]`-prefixed
by level.

```typescript
const executor = createExecutor({ loader: env.loader, timeout: 10000 })

await executor.execute('return await codemode.add(1, 2)', { add: async (a, b) => a + b })
// { result: 3, logs: [] }

await executor.execute('async () => { console.log("hi"); throw new Error("boom") }', {})
// { result: undefined, error: 'boom', logs: ['hi'] }
```

Tool functions never enter the isolate. Each provider namespace
(`codemode.*`, or `name.*` for a `ResolvedProvider`; `list-issues` is called as
`list_issues`, as in codemode) is a proxy in the sandbox whose calls are
`POST https://codemode.invalid/<namespace>/<tool>` with the JSON arguments;
the host's `OutboundGateway` answers them by calling the function
(`outboundRpc`), and blocks or routes everything else per `globalOutbound`.
Connectors (`options.connectors`) are dispatched the same way to their
`callTool` on the host. So a Worker that calls the executor exports the
gateway from its main module, exactly as for a fetch allowlist; a tool call
without it is reported as `error` naming the missing export. Arguments and
results cross as JSON. `@cloudflare/codemode` is an optional peer dependency:
only its types are imported.

## Usage Examples

### Simple Script

```typescript
const result = await evaluate(
  {
    script: `
    const x = 10
    const y = 20
    return x + y
  `,
  },
  env
)
// result.value === 30
```

### Module with Exports

```typescript
const result = await evaluate(
  {
    module: `
    export const greet = (name) => \`Hello, \${name}!\`
    export const sum = (...nums) => nums.reduce((a, b) => a + b, 0)
  `,
    script: `
    console.log(greet('World'))
    return sum(1, 2, 3, 4, 5)
  `,
  },
  env
)
// result.value === 15
// result.logs[0].message === 'Hello, World!'
```

### Testing User Code

```typescript
const result = await evaluate(
  {
    module: `
    export const isPrime = (n) => {
      if (n < 2) return false
      for (let i = 2; i <= Math.sqrt(n); i++) {
        if (n % i === 0) return false
      }
      return true
    }
  `,
    tests: `
    describe('isPrime', () => {
      it('returns false for numbers less than 2', () => {
        expect(isPrime(0)).toBe(false)
        expect(isPrime(1)).toBe(false)
      })

      it('returns true for prime numbers', () => {
        expect(isPrime(2)).toBe(true)
        expect(isPrime(17)).toBe(true)
      })

      it('returns false for composite numbers', () => {
        expect(isPrime(4)).toBe(false)
        expect(isPrime(100)).toBe(false)
      })
    })
  `,
    fetch: false, // Users' code gets no network
  },
  env
)

// result.testResults = { total: 3, passed: 3, failed: 0, ... }
```

## Test Framework

Full vitest-compatible API with async support.

### Test Structure

```typescript
describe('group', () => {
  it('test name', () => {
    /* ... */
  })
  test('another test', () => {
    /* ... */
  })
  it.skip('skipped', () => {
    /* ... */
  })
  it.only('focused', () => {
    /* ... */
  })
})
```

### Async Tests

```typescript
it('async/await', async () => {
  const result = await someAsyncFunction()
  expect(result).toBe('expected')
})
```

### Hooks

```typescript
describe('with setup', () => {
  let data

  beforeEach(() => {
    data = { count: 0 }
  })
  afterEach(() => {
    data = null
  })

  it('uses setup', () => {
    data.count++
    expect(data.count).toBe(1)
  })
})
```

### Matchers

```typescript
// Equality
expect(value).toBe(expected)
expect(value).toEqual(expected)
expect(value).toStrictEqual(expected)

// Truthiness
expect(value).toBeTruthy()
expect(value).toBeFalsy()
expect(value).toBeNull()
expect(value).toBeUndefined()
expect(value).toBeDefined()

// Numbers
expect(value).toBeGreaterThan(n)
expect(value).toBeLessThan(n)
expect(value).toBeCloseTo(n, digits)

// Strings & Arrays
expect(value).toMatch(/pattern/)
expect(value).toContain(item)
expect(value).toHaveLength(n)

// Objects
expect(value).toHaveProperty('path')
expect(value).toMatchObject(partial)

// Errors
expect(fn).toThrow()
expect(fn).toThrow('message')

// Negation
expect(value).not.toBe(expected)

// Promises
await expect(promise).resolves.toBe(value)
await expect(promise).rejects.toThrow('error')
```

## REPL Sessions

For interactive or multi-step evaluations, use the `/repl` export:

```typescript
import { createReplSession } from 'ai-evaluate/repl'

// Create a persistent session
const session = await createReplSession({ local: true })

// Evaluate multiple expressions with shared context
await session.eval('const sum = (a, b) => a + b')
const result = await session.eval('sum(1, 2)')
console.log(result.value) // 3

// Context persists across evaluations
await session.eval('const x = 10')
const result2 = await session.eval('sum(x, 5)')
console.log(result2.value) // 15

// Objects are stored in the sandbox, not re-serialized into source
await session.eval('const counter = { n: 1 }')
const result3 = await session.eval('counter.n += 1; counter.n')
console.log(result3.value) // 2

// Clean up
await session.close()
```

A session is a thin client over `evaluate()`: every `eval` is one evaluation
against the session's `sandboxId`, with a `ReplState` facet (see "Persistent
state: `facet` and `sandboxId`") holding the variables in the sandbox's own
SQLite-backed storage. Each evaluation hydrates the variables the client
knows about from the facet, runs the code, and stores the declared variables
back - every structured-cloneable value (objects, arrays, `Map`, `Date`,
...). Functions, class instances and symbols cannot be stored; the code that
declared them is replayed, as written, at the start of every later `eval`
(so `sum` above keeps working), with its side effects. The value of an
`eval` is its last expression statement (or a trailing `return`).

Pass `sandboxId` to resume a sandbox: a new session on the same id finds the
stored variables in scope again. A session without one gets a random id and
deletes its storage on `close()`.

`getContext()` is deprecated (the context lives in the sandbox, not in the
client); it warns once and returns a snapshot of the stored values as of the
last `eval`. `setContext(key, value)` and `clearContext()` apply at the next
evaluation.

### REPL Configuration

```typescript
interface ReplSessionConfig {
  local?: boolean // Use the local Miniflare host (default without an env)
  auth?: string // Auth token for remote execution
  sdk?: SDKConfig | boolean // Enable platform primitives ($, db, ai)
  prelude?: string // Module code every eval runs with (its exports are in scope)
  timeout?: number // Eval timeout in ms (default: 5000)
  allowNetwork?: boolean // Allow fetch, locally also to localhost (default: true)
  sandboxId?: string // Sandbox holding the session's variables (default: random, dropped on close)
}
```

### Quick Eval

For one-off evaluations without session management:

```typescript
import { quickEval } from 'ai-evaluate/repl'

const result = await quickEval('1 + 2 * 3')
console.log(result.value) // 7
```

## Requirements

| Environment                  | Requirement                                                   |
| ---------------------------- | ------------------------------------------------------------- |
| Cloudflare Workers           | wrangler v4+, `worker_loaders` binding                        |
| Node.js (`ai-evaluate/node`) | Node >= 22.19, `miniflare@5.20261217.1` (optional dependency) |

## Security Model

| Protection        | Description                                                                                                                                                                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| V8 Isolate        | Code runs in isolated V8 context                                                                                                                                                                                                                                         |
| Persistent state  | Only through a declared `facet`: a SQLite-backed Durable Object per `sandboxId`, reached by RPC through the host's `SandboxHost`; the stub that the sandbox holds leads only to the facet of its evaluation, and cannot load code, or reach another facet or `sandboxId` |
| Network Control   | Configurable: allow, block, or allowlist - enforced as the loaded worker's `globalOutbound` (see [Network Access Control](#network-access-control)), never by code in the isolate                                                                                        |
| No File System    | Zero filesystem access                                                                                                                                                                                                                                                   |
| Memory Limits     | Standard Worker limits apply                                                                                                                                                                                                                                             |
| CPU Limits        | `limits.cpuMs` (default: `timeout`) - the runtime throws out of a CPU-bound loop on Cloudflare; Node-side backstop locally (see [Timeouts and CPU-bound scripts](#timeouts-and-cpu-bound-scripts))                                                                       |
| Subrequest Limits | `limits.subRequests` caps outbound requests (fetch and binding calls) per evaluation on Cloudflare (see [Limits, tails and compatibility](#limits-tails-and-compatibility))                                                                                              |
| Input Validation  | `validateOptions` rejects oversized sources, malformed `timeout` / `limits` / compatibility settings / `tails` / `dependencies` / `imports` before anything runs; `assertEvaluateResult` checks the worker's response shape                                              |
| Dependencies      | `dependencies` come from the npm registry via `@cloudflare/worker-bundler` (esm.sh only as fallback); `imports` accept bare package names and http(s) URLs only (`file:` and other schemes are rejected)                                                                 |

### What the code can read

The code in the sandbox runs next to the clients of `sdk`, in the same scope. **Whatever you pass to
`evaluate()`, it can read, and send away if it has network access:**

- **The addresses in `sdk`: `aiGatewayUrl` and `rpcUrl`.** Not the tokens: see below.
- **All values in `env` and `bindings`.** An RPC stub does not show its code, but the script can call
  each of its methods.
- **The text of `module`, `tests`, `script` and `modules`**, and the hosts of a `fetch` allowlist.
- **The `test` binding of your Worker**, if there is one: it can call that service.
- **What `outboundRpc` and the tools of `ai-evaluate/codemode` answer.**

It does not get the environment variables of the Worker or the Node process that calls `evaluate()`,
or the headers of a request there. `auth` of a REPL session is not passed on.

**The tokens of `sdk`, `aiGatewayToken` and `token`, stay on the host.** The `OutboundGateway` of the
host adds them to the requests of the SDK:

- It takes only what `ai` and the RPC client send: a POST to their own addresses under `aiGatewayUrl`,
  or to `rpcUrl` + `/rpc`. Headers that the script adds are not sent.
- It follows no redirect to another host, and leaves the token out of the answer, or of an error of
  `outboundRpc`, if that repeats it.
- Each request can have up to 64 MB, and each answer up to 32 MB. The host holds both in its memory,
  and a Worker on Cloudflare has 128 MB for all that runs in it at the same time.
- `fetch()` of the script to the same address gets no token.
- The `fetch` option holds for these requests too, so with an allowlist, name the host of the gateway.
  `outboundRpc` sees them with the token, because it is your code on the host.

The code can still use the tokens: it can spend money with `ai`, and call all that `token` allows. For
code that others wrote or that a model wrote, give a token of its own, with a limit. For other secrets,
pass an RPC stub in `bindings` that does only what the code may do. The builders of
`ai-evaluate/static` have no host: a token that you give them is in the code, where it can be read.

### Network Access Control

**Without the `fetch` option, a script can reach the network.** With
`ai-evaluate/node`, that includes `localhost` and the private network of your
machine. Use `fetch: false` or an allowlist for code that you do not trust.

```typescript
// Allow all network (default)
await evaluate({ script: '...', fetch: true })

// Block all network
await evaluate({ script: '...', fetch: false })

// Allowlist specific domains (wildcards supported)
await evaluate({
  script: '...',
  fetch: ['api.example.com', '*.trusted.com'],
})

// Answer some requests from the host instead of the network
await evaluate({
  script: 'return (await fetch("https://rpc.internal/users")).json()',
  fetch: ['api.example.com'],
  outboundRpc: (url, request) =>
    new URL(url).hostname === 'rpc.internal' ? Response.json({ users: [] }) : null,
})
```

The policy is the loaded worker's `globalOutbound`, enforced by the runtime.
Nothing inside the isolate checks hosts: there is no patched `globalThis.fetch`
and no `__originalFetch__` in module scope for the sandboxed code to reach
(2.x had both, and the allowlist was bypassable through them).

| `fetch`          | `globalOutbound`                        | A blocked `fetch()` rejects with                                     |
| ---------------- | --------------------------------------- | -------------------------------------------------------------------- |
| `true` / absent  | inherited (the host's)                  | -                                                                    |
| `false` / `null` | `null`                                  | workerd's own "not permitted to access the internet"                 |
| `string[]`       | the host's `OutboundGateway` entrypoint | `Network access blocked: domain not in allowlist. Attempted: <host>` |

Patterns match the hostname only (any scheme or port); `*.example.com` admits
every subdomain and `example.com` itself. The gateway forwards with
`redirect: 'manual'`, so a redirect from an allowlisted host is followed by
the sandbox's own `fetch()` - through the gateway again - never by the
gateway: the allowlist applies to every hop.

An allowlist (and `outboundRpc`, and a token in `sdk`) is served by the **`OutboundGateway`
entrypoint of the host worker** - the Worker that calls `evaluate()`. Its main
module must export it (`export { OutboundGateway } from 'ai-evaluate/worker'`)
and run on a compatibility date of `2025-11-17` or later, so `evaluate()` can
create a loopback stub of it (`ctx.exports.OutboundGateway({ props })`) with
the policy in `props`. Without the export, an evaluation that needs it fails
closed: an error result that says so, before anything is loaded. The host of
`ai-evaluate/node` (`src/host-worker.ts`) exports it, so allowlists work
locally with no setup. Cloudflare Dynamic Workers cannot use an entrypoint of
another dynamically loaded worker as an outbound, which is why the gateway is
an entrypoint of the host itself.

`outboundRpc` is asked first, for every request the sandbox makes: a
`Response` answers it, `null` declines it to the `fetch` policy (blocked under
`fetch: false`, checked under an allowlist, forwarded under `fetch: true`).
The function runs on the host and is registered for the duration of the
evaluation; it cannot cross the `ai-evaluate/node` JSON boundary, so the local
Node host without an env rejects it. A gateway whose interceptor is not held
by the isolate serving it fails closed rather than forwarding.

The allowlist is part of the content-addressed spec (as the `outbound.json`
module), so a `'cached'` isolate is never reused under another policy. The
interceptor's per-evaluation id is part of it too, which is why `outboundRpc`
and `isolation: 'cached'` are rejected together (`OUTBOUND_RPC_CACHED_ERROR`,
see "Isolate reuse"). A request the gateway refuses (or that fails at the transport after being
forwarded) is recorded as an exception of the host worker's `OutboundGateway`
in its logs and tail events - that is how a `Fetcher` makes its caller's
`fetch()` reject.

## Troubleshooting

### "Unexpected fields found in top-level field: worker_loaders"

Upgrade wrangler to v4+:

```bash
pnpm add -D wrangler@4
```

### "Code generation from strings disallowed"

User code must be embedded at build time, not evaluated with `new Function()` or `eval()`. This is handled automatically by ai-evaluate - just pass your code as strings to `evaluate()`.

### "No loader binding"

Ensure your wrangler.jsonc has the worker_loaders config and you're passing `env` to `evaluate()`:

```jsonc
{
  "worker_loaders": [{ "binding": "loader" }]
}
```

```typescript
await evaluate({ script: code, fetch: false }, env) // Don't forget env!
```

## Exports

The runtime exports of each entry, as `test/index.test.ts` pins them. Types
(`EvaluateOptions`, `EvaluateResult`, `SandboxEnv`, `WorkerLoader`,
`WorkerCode`, ...) come from the same entries.

### `ai-evaluate` (inside a Worker)

| Group        | Exports                                                                                                                                                                                                                                                                                                  |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Evaluate     | `evaluate`, `createEvaluator`, `buildWorkerCode`, `buildWorkerCodeWithWarnings`, `loadWorker`, `planImports`, `entrypointLimits`, `DEFAULT_ISOLATION`, `DEFAULT_TIMEOUT`, `VERSION`                                                                                                                      |
| Spec and ids | `workerCodeId`, `packageJsonModule`, `COMPATIBILITY_DATE`, `PACKAGE_JSON_MODULE`, `normalizeImport`, `normalizeImports`, `parseImportSpecifier`, `partitionImports`                                                                                                                                      |
| Dependencies | `resolveImports`, `dependenciesHash`, `clearBundlerCache`, `BundlerUnavailableError`                                                                                                                                                                                                                     |
| Validation   | `validateOptions`, `ValidationError`, `buildSandboxEnv`, `isRpcStubLike`, `isStructuredCloneable`, `isEvaluateResult`, `assertEvaluateResult`, `TEST_BINDING_KEY`, `MAX_TIMEOUT`                                                                                                                         |
| Outbound     | `createOutboundGateway`, `outboundPolicy`, `blockedHostError`, `OUTBOUND_GATEWAY_EXPORT`, `OUTBOUND_JSON_MODULE`, `OUTBOUND_GATEWAY_UNAVAILABLE_ERROR`, `INTERCEPTOR_UNAVAILABLE_ERROR`, `OUTBOUND_RPC_CACHED_ERROR`                                                                                     |
| Facets       | `createFacetHost`, `facetBindingName`, `facetEnvSource`, `generateFacetWorkerCode`, `loopbackSandboxHost`, `loopbackExport`, `facetNotAttachedError`, `isIdentifier`, `SANDBOX_ENV_FUNCTION`, `SANDBOX_HOST_EXPORT`, `SANDBOX_HOST_BINDING_KEY`, `SANDBOX_JSON_MODULE`, `SANDBOX_HOST_UNAVAILABLE_ERROR` |
| Transform    | `transformSource`, `transformOptions`, `containsJSX`                                                                                                                                                                                                                                                     |

### Other entries

| Entry                  | Exports                                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai-evaluate/node`     | `evaluate`, `createEvaluator`, `createLocalRuntime`, `dispose`, `WEDGED_HOST_ERROR`, `DISPOSED_HOST_ERROR`, `MINIFLARE_UNAVAILABLE_ERROR`                                                   |
| `ai-evaluate/worker`   | `OutboundGateway`, `SandboxHost` (the entrypoints a host Worker re-exports)                                                                                                                 |
| `ai-evaluate/codemode` | `createExecutor`, `CODEMODE_CACHED_ERROR`, `CODEMODE_DISPATCH_HOST`, `DEFAULT_CODEMODE_TIMEOUT` and the helpers it is built from                                                            |
| `ai-evaluate/repl`     | `createReplSession`, `quickEval`, `REPL_FACET_CLASS`, `REPL_FACET_BINDING`, `REPL_STATE_MODULE` and the script helpers                                                                      |
| `ai-evaluate/static`   | `VERSION`, `WORKER_TEMPLATE`, `SCAFFOLD_TEMPLATE`, `CAPNWEB_BUNDLE`, `buildWorkerTemplate`, `buildWorkerBundle`, `getTestFrameworkCode`, `getTestRunnerCode`, `getSDKCode`, `getShouldCode` |

`VERSION` is the package version (kept equal to `package.json` by
`pnpm sync:version`, which the root `version-packages` script runs after
`changeset version`).

## Types

```typescript
interface LogEntry {
  level: 'log' | 'warn' | 'error' | 'info' | 'debug'
  message: string
  timestamp: number
}

interface TestResults {
  total: number
  passed: number
  failed: number
  skipped: number
  tests: TestResult[]
  duration: number
}

interface TestResult {
  name: string
  passed: boolean
  error?: string
  duration: number
}
```

---

**Run untrusted code in a sandbox. Start building.**

```bash
pnpm add ai-evaluate
```
