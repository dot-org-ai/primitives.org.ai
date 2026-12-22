# 0017. business-as-code owns one extensible `$`

**Status** Proposed, implemented for `digital-workers`. Tracks [issue 47](https://github.com/dot-org-ai/primitives.org.ai/issues/47).

## Context

`$` in `business-as-code` calculated margins and formatted money. The `$` with
`.do`, `.try`, `.send` and `.on` was `WorkflowContext`, a different object. No
package published a way to extend either, so each one invented its own.

The owner's intent (2026-08-05) is one `$`, shaped like the `rpc.do` Proxy.

## Decision

**One factory.** `createDollar({ context, workflow, remote })` in
`business-as-code` returns the money members, plus whatever is bound:

| Bound | `$.do`, `$.try` | `$.send`, `$.on`, `$.every`, state | Unknown path, `$.a.b(x)` |
|---|---|---|---|
| nothing | absent | absent | `undefined` |
| `workflow` | workflow | workflow | `$.do('a.b', x)` |
| `remote` | remote | absent | remote |
| both | workflow | workflow | remote |

The exported `$` binds nothing. Every importer shares it, so a workflow on it
would share handlers and state between tenants in one isolate.

**The transport is injected.** `remote` is any client object. Unknown members
come from it as they are, so an `rpc.do` proxy keeps its own path accumulation,
tagged templates and pipelining. Core source never imports `rpc.do` (issue 38).

**One extension point.** `$.extend(extension)` returns a new `$`. The receiver,
and so the shared `$`, never changes. An extension is a plain object:

- `name` is unique per `$`.
- `members($)` returns the members to add. Redefining a member throws.
- `install($)` registers handlers. It runs once per workflow, so two `$`s over
  one workflow do not handle an event twice.

The `DollarExtension` type lives in `@org.ai/types`. A Layer 4 package can then
publish an extension without importing `business-as-code` from Layer 5.

**Handlers receive the extended `$`.** `$.on` and `$.every` wrap each handler to
pass the `$` it was registered on. Handlers registered on the raw workflow
context still receive that raw context.

**One workflow context.** `WorkflowContextType` in `@org.ai/types` is canonical.
`WorkflowContext` in `ai-workflows` derives from it and declares only what it
narrows or adds. The third definition, in `ai-workflows/durable-execution`,
describes one replayable run with an input and steps. It is now
`DurableRunContext`, with `WorkflowContext` kept there as a deprecated alias.

## Inventory of existing extension functions

| Function | Verdict |
|---|---|
| `withWorkers`, `registerWorkerActions` | **Carried** as the `workers` extension. `withWorkers` is deprecated. |
| `registerTool`, `registerProvider`, 18 `registerXProviders` | **Unharvested.** They fill process-wide lookup tables that tools read by ID without a `$`. |
| `registerNoun` | **Unharvested.** `Noun()` calls it on definition. ADR 0002 keeps that registry separate. |
| `registerProduct` | **Unharvested.** A process-wide catalog. |
| `registerVerifier` | **Unharvested.** The predicate evaluator finds verifiers by name and has no `$`. |
| `registerEventHandler`, `registerScheduleHandler` | **Unharvested.** They back the module-level `on` and `every`. |
| `registerTimer`, `registerProcessCleanup` | **Not extensions.** Timer lifecycle, no members added to `$`. |

Nothing is killed yet. Moving an unharvested registry means giving its reader a
`$`, which changes that package's API.

## Alternatives

- **Mutate a shared prototype, like `$.fn`.** One import would change `$` for
  every other package and tenant in the process.
- **Accept a `call(path, args)` transport function.** This repeats the proxy
  `rpc.do` already has and loses its `sql` and collection helpers.
- **A frozen, callable context composed in `digital-objects`**, as prototyped on
  the `codex/dollar-context` branch. This ADR takes several of its rules: plain
  descriptors typed without a dependency on the owner, immutable extension,
  reserved promise names, and no getters run while composing. It leaves the
  finance `$` and the workflow `$` separate, which is the defect to fix.

## Consequences

- Extending copies the business context shallowly. `updateContext()` reaches the
  default `$` only, and nested objects are still shared.
- With a workflow bound, an untyped misspelling such as `$.fromat(1)` becomes a
  rejected action instead of a `TypeError`. TypeScript still reports it.
- `$.do` over a remote alone is only as durable as that remote.
- Issue 47 asks for the old functions to be deleted in the same change. Deleting
  `withWorkers` and `registerWorkerActions` is a breaking release of
  `digital-workers`, so they remain until the owner schedules it.
