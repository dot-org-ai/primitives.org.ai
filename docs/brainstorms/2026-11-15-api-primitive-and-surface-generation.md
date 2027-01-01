> SKETCH — exploration, not a decision.

# An API primitive, and API / CLI / MCP / SDK from one declaration

Date: 2026-11-15. Question from the owner: "we probably need something for APIs? And maybe
generation of APIs/CLI/MCP/SDK from a common abstraction?"

Short answer: yes, but the estate does not lack this idea. It has it **seven times**, in six repos,
with one ruling already naming where the generator lives (sb). What primitives lacks is narrower:
a pure operation table that its own Nouns and Tools lower into, and projectors over it. Build that
as a subpath, shaped to match sb's `project()` contract, and stop authoring API / MCP / SDK
separately in `digital-products`.

## 1. Inventory

Paths are under `/Users/nathanclevenger/projects/`. "Abstraction" is the one declaration;
"projectors" is what is derived from it. State is what I read on disk on 2026-11-15.

| # | Where | Abstraction | Projectors | State |
|---|---|---|---|---|
| 1 | `sb/docs/adr/0005-defined-through-itself.md` §3-5, `sb/spec/epics/E13-interfaces-engine-mcp-sdk-and-cli.md` | Compiled registry of Noun / Verb rows; one name per operation, `Noun.verb` (ADR-0004 §1) | `project(input, hooks) → { routes, openapi, schemas, mcp, sdk, cli, docs, llmsTxt, agentsJson, pricing, events }` | **Spec only.** The repo holds `spec/`, `docs/`, `plan/` and no code. Most recent work in the estate (last commit 2026-11-12). §4 is a **ruling**: "One Interfaces engine, authored in sb. apis.dev pins it." |
| 2 | `apis.dev/packages/base/` (`check.ts`, `plan.ts`, `canonical.ts`, `samples/pipeline.mdx`) | One file of five blocks: Noun, Verb, Source, Trigger, Offer (`$type: Software`, MDXLD) | Docs, `/openapi.json`, agents.json, `/pricing`, docs MCP (`search`, `fetch`, `check`, `plan`); sample hosts answer printed exchanges | Site + checker are real. `scope/owed.md` lists the generated CLI (line 44), SDKs (45) and per-Verb MCP (90) as owed, source "none". |
| 3 | `ax/packages/agent-experience/src/definition.js`, `mount.js`, `tools.js`, `mcp.js` | `AX.Definition`: nouns in a field grammar, verbs, pricing, digest | Mounted HTTP with agents.json / openapi / llms.txt / pricing; MCP trio `search`/`fetch`/`do` from one tool registry | Implemented (8.5k lines, v0.2.0 in repo). `ax.emit()` for SDK / CLI / MCP packages is ruled in `ax/docs/adr/0020-*.md` §4 and **not implemented** (no `emit` function on main or in the worktrees I grepped). Main last moved 2026-07-26. |
| 4 | `axp.org.ai/packages/axp-faces/` | `defineSiteManifest` (routes + capability manifest) | agents.json card, OpenAPI 3.1, `/pricing`, typed envelopes, conneg, llms.txt | Implemented, v0.3.2, consumed by byte-identical vendoring. Introduces `operationId` as "route = MCP tool = SDK method = rate key". No CLI, no SDK. |
| 5 | `api/` (`@dotdo/api`) `src/api.ts`, `src/conventions/` | `API({ database: { schema } })`, plus functions / proxy conventions | REST CRUD, MCP tools, events, analytics; `conventions/mcp-wrap/sdk.ts` `generateSdkSource` (MCP server in, typed TS SDK out) | Implemented, Hono on Workers. Last commit 2026-08-24. The only working SDK generator in the estate, and it runs the opposite direction (MCP → SDK). |
| 6 | `ax-apis-cli-wt/packages/apis.ax/src/operations.js` (branch `draft/apis-ax-cli-v1`) | A hand-written operations module | CLI subcommands and MCP tools over the same functions | Unmerged draft. Proves "two doors, one operation set" for one product, by hand. |
| 7 | This repo, see below | Noun, Tool, and three unrelated records | `toMCP()`, a `/worker` RPC per package | Partial and split across four packages. |

Related, not a projector: `api.qa` (`autonomous-qa`, also vendored here as `packages/autonomous-qa`)
is the external verifier that grades the output of all of the above. `apis/` is the apis.do platform
glossary and a provider prototype (`apis-proto-wt`); it defers every shared term to sb's
`CONTEXT.md`. `apis.do/` is two commits from January. `apis.directory/` is a vision plus a prototype.
The other `ax-*-wt` worktrees are host, payments, content and site work; `ax-e6b.2-generator-wt` is a
content/site generator (apis.json, sector pages), not an SDK/CLI generator.
`ax-projection-substrate-wt` vendors axp-faces behind a hostname → config resolver.

Inside primitives.org.ai:

- `packages/digital-objects/src/noun.ts`: `Noun('Contact', { name: 'string!', qualify: 'Qualified' })`
  gives typed CRUD plus custom verbs. Same field grammar family as rows 2, 3 and 5.
  `http-schemas.ts` and `ns.ts` serve a generic REST shape from a Durable Object. No OpenAPI.
- `packages/digital-tools/src/types.ts:461` `Tool` (id, parameters, `verb?`, auth, pricing) and
  `registry.ts:120` `toMCP(tool)`. That is the one real projector on main.
- `wip/observation-meter-qa:docs/design/2026-06-01-digital-tools-tool-interface.md` already designs
  `defineTool({ verb, on, input, output, auth, price, handler })`, `tool.toMCP()` and
  `toFetch()` ("one fetch handler for ALL registered tools, routes by verb"). Designed, not landed.
- `packages/digital-products/src/api.ts`, `mcp.ts`, `sdk.ts`: `API({ endpoints: [...] })`,
  `MCP({ tools })`, `SDK({ exports })`. Three hand-authored descriptive records with no link between
  them and no runtime. Published as `digital-products@2.5.0`.
- `packages/services-as-software/src/endpoint.ts`: `Endpoint()`, `GET()`, `POST()` helpers, a fourth
  hand-authored route vocabulary.
- `/worker` subpaths (`WorkerEntrypoint` over `rpc.do`) in about ten packages; `capnweb` only in
  `ai-evaluate`, which also has `codemode.ts` (an executor for `@cloudflare/codemode`) and a
  sandbox `sdk-generator.ts`.
- `CONTEXT.md:79` defines **Tool** as "a callable Verb" and `:96` rules the App as "a composition of
  Nouns + Tools + workflows + roster + plans, never a parallel vocabulary". There is no entry for
  API, Interface or Projection.

## 2. The gap

1. **Seven declarations, one idea.** The Noun field grammar exists in digital-objects, AX.Definition,
   `@dotdo/api`, apis.dev and sb, each slightly different (`'string!'` vs `string`, `'-> User!'` vs
   `->Company.deals`). None imports another.
2. **The generated CLI and SDK exist nowhere.** Every repo generates OpenAPI and some MCP. Nobody
   generates a per-product CLI or a typed SDK from the declaration. sb specifies it, ax rules it,
   apis.dev owes it.
3. **Primitives authors what everyone else derives.** `digital-products` asks for the endpoints, the
   MCP tools and the SDK exports as three separate lists. That is the drift the owner's question is
   trying to remove, shipped in our own umbrella.
4. **No operation identity in primitives.** `Tool.verb` is optional and `Tool.id` is a free string
   (`'communication.email.send'`). Without a required `Noun.verb`, there is nothing stable for a
   route, a CLI command, an SDK method and a rate key to share.
5. **Stranded pieces.** The Tool redesign that fixes (4) sits on a wip branch. The AXP wire
   vocabulary (typed `OK | EMPTY | BLOCKED | OFFER`, 402 offers) lives in ax and axp.org.ai, while
   primitives' Tool pricing (`PaymentRequired`, `business-as-code/finance`) cannot reach the wire.
6. **Two MCP shapes in tension.** One tool per Verb (digital-tools `toMCP`, apis.dev owed line 90)
   versus three tools in code mode only (sb E13, proposed for law as Q13d; agent-experience's trio).
7. **A naming collision waiting.** sb bans "surface", "face" and "door" as synonyms of **Interface**;
   ax calls the same thing a **Face**; primitives has neither word.

## 3. Candidate shapes

### A. Tool-first: the registered Tool is the declaration (builds on what exists)

Land the designed `defineTool`, make `verb` + `on.object` required, and project the registry.

```ts
import { defineTool } from 'digital-tools'
import { interfaces } from 'digital-tools/interfaces' // sketch subpath

const qualify = defineTool({
  verb: 'qualify', on: { object: 'Deal' },             // operation identity: Deal.qualify
  input: z.object({ id: z.string(), reason: z.string().optional() }),
  output: Deal.schema,
  auth: { scopes: ['deals:write'] },
  price: { amount: '0.01', asset: 'USD' },              // id.org.ai PaymentRequired
  handler: ({ id, reason }, ctx) => Deal.qualify(id, { reason }),
})

const api = interfaces({ name: 'pipeline', tools: [qualify /* ... */] })
export default { fetch: api.fetch }      // POST /deals/{id}/qualify, /openapi.json, /mcp, /pricing
api.openapi()                            // OpenAPI 3.1, operationId 'Deal.qualify'
api.mcp({ shape: 'per-verb' })           // or 'code-mode': search / fetch / do
api.cli(process.argv)                    // pipeline deals qualify deal_1 --reason "..."
const $ = client<typeof api>('https://pipeline.example') // typed by inference, no codegen
await $.Deal.qualify({ id: 'deal_1' })
```

Good: smallest step, reuses a finished design, handlers stay ordinary code. Weak: the declaration
contains functions, so it cannot be POSTed, digested or diffed as data. CRUD has to be spelled as
Tools or injected from Nouns.

### B. Noun-first: a serializable Definition, handlers bound separately

The declaration is data: Nouns (with their verbs) plus Offers. This is the shape rows 1 to 3 share.

```ts
import { Noun } from 'digital-objects'
import { Offer } from 'business-as-code'
import { project, serve } from 'digital-tools/interfaces'

const Deal = Noun('Deal', {
  title: 'string!', amount: 'number', company: '-> Company.deals',
  stage: 'Open | Qualified | Won | Lost',
  qualify: 'Qualified',                                  // verb → Deal.qualify, Event Deal.qualified
  kickoff: { kind: 'agentic', returns: { plan: 'string' } },
})
const offer = Offer({ plans: { Free: { includes: { 'Deal.open': 25 } } }, rates: { 'Deal.kickoff': 0.05 } })

const p = project({ name: 'pipeline', nouns: [Deal, Company], offers: [offer] })   // pure, deterministic
p.operations   // rows: { id: 'Deal.qualify', noun, verb, kind, input, output, auth, price, http, event }
p.openapi; p.mcp; p.cli; p.sdk.dts; p.agentsJson; p.pricing                        // every Interface
export default serve(p, { handlers: { 'Deal.kickoff': kickoffTool } })             // bind Tools to Verbs
```

Good: matches sb's `Projection` field for field, so the two engines can share fixtures or later
become one. A Definition is a value: storable, diffable, digest-pinned, reviewable. CRUD is free.
Weak: needs the Verb axes (kind, audience, autonomy; `CONTEXT.md:22`) expressible in the Noun
grammar, which is PR #26 / ADR-0012 territory and not on main.

### C. Capability-object-first: the RPC class is the declaration

Lean on the existing `/worker` convention and Cap'n Web: a class is the API; reflect it.

```ts
import { RpcTarget } from 'capnweb'
import { expose, verb } from 'digital-tools/interfaces'

class Deals extends RpcTarget {
  @verb({ input: QualifyInput, output: DealSchema, price: '0.01 USD', scopes: ['deals:write'] })
  async qualify(input: QualifyInput): Promise<Deal> { /* ... */ }
  get(id: string) { return new DealRef(id) }             // capability, pipelined: deals.get(id).qualify()
}

const api = expose({ name: 'pipeline', Deal: Deals })
export default { fetch: api.fetch }      // capnweb at /rpc, REST + MCP derived from the decorators
const $ = newHttpBatchRpcSession<Deals>('https://pipeline.example/rpc')
```

Good: best TypeScript DX, promise pipelining matches AIPromise, zero new vocabulary for RPC-only
callers. Weak: schema lives in decorators or is absent, so OpenAPI, CLI and pricing are bolted on;
the declaration is code, never data; decorators are a stage-3 feature our tsup targets do not use.

### What prior art says (from memory; I did not re-read vendor docs for this pass)

- **tRPC / Hono RPC.** The client type is `typeof router`; no codegen. Take it for the TypeScript
  SDK in A and B (`client<typeof api>`). It gives nothing to non-TS callers, so it cannot be the IR.
- **Smithy.** Service → resource → operation, with lifecycle operations on resources and protocol
  bindings as separate traits. Take: Noun = resource, HTTP binding is a derived default that a trait
  may override, never authored up front.
- **TypeSpec.** One compiled program, pluggable emitters. Take: a `Projector` is an emitter over the
  operation table; the set is open (sb: "open format set").
- **Stainless / Speakeasy.** OpenAPI in, SDKs (and now MCP servers and CLIs) out, steered by a side
  config for naming, pagination and auth. Lesson: OpenAPI is too low to be the source. It has no
  verbs, prices or authority, so the side config grows into a second definition. Keep the IR above
  OpenAPI and emit OpenAPI as one output; a Stainless-style generator can then consume it for
  languages we never want to hand-write.
- **Cap'n Web.** Capabilities and pipelining with no schema. Take it as the SDK transport and the
  code-mode `$`, not as the declaration.

## 4. Home placement

| Option | What | For | Against |
|---|---|---|---|
| **P1. Subpath `digital-tools/interfaces`** | The operation-row type, `project()`, and the projectors, in the existing L4 package | No new package. `digital-tools` is the lowest package that already sees Nouns (`digital-objects`), Tools and pricing (`business-as-code/finance`, the accepted inversion). `toMCP` and the designed `toFetch` already live here. | The package root already exports ~40 names; the subpath must stay separate from the root. |
| P2. Subpath `digital-products/interfaces` | Same, at L5 beside `API()` / `MCP()` / `SDK()` | The nouns "API product", "SDK product" live here; rederiving them is local. | L4 packages (workers, tasks) could not use it. Products describe what is sold, not how a Verb is called. |
| P3. `agent-experience` in the ax repo | Implement the ruled `ax.emit()` there | Already ruled (ax ADR 0020 §4); zero-dep; owns the AXP wire vocabulary. | Plain JS with its own Definition grammar; knows nothing of Tool, Identity or finance; ax main has been still since July while sb took over the vocabulary. |
| P4. sb (`@sb/interfaces`) | Do nothing here; wait for sb's engine | It is the ruling (sb ADR-0005 §4). | Its `Holds while` is "every product that projects Interfaces runs on api.sb". An OSS user of primitives on their own Worker is outside that premise, and sb has no code yet. |
| P5. A new package | e.g. `digital-interfaces` (name candidate only; availability unchecked) | Clean import, could sit at Layer 0 and be pinned by sb, ax and apis.dev alike. | **Owner's call only** (CLAUDE.md: scope, name, placement need explicit approval). Not proposed as done. Premature until P1 proves the row shape. |

## 5. Recommendation

**Shape B's operation table as the contract, shape A as the authoring sugar, placed at P1.**
Nouns' verbs and `defineTool` Tools both lower into one `Operation[]` keyed by `Noun.verb`; every
Interface is a pure projection of that table. Copy sb's `Projection` field names and its "one name"
invariant exactly, so primitives is the off-platform engine and sb's is the platform engine over the
same rows, with shared golden fixtures. That leaves the door open for sb to pin primitives' engine
later ("primitives eventually gets only the engine") without deciding it now. `agent-experience`
stays the AXP wire runtime: `serve()` can emit its envelopes, as an optional peer, not a dependency.

First three steps:

1. **Operation identity.** Land the 2026-06-01 Tool design from `wip/observation-meter-qa` with
   `verb` and `on.object` required. Add `Operation` and `operations(nouns, tools)` under
   `packages/digital-tools/src/interfaces/` with a `./interfaces` export. Pure, no I/O. Golden fixture:
   port `apis.dev/packages/base/samples/pipeline.mdx`, whose printed exchanges are ready-made test
   vectors.
2. **Four projectors and a parity test.** `toFetch` (designed), `toOpenAPI` (3.1), `toMCP` (move the
   existing one onto rows; support `per-verb` and `code-mode`), `toCLI` (a command table plus a
   runner), and `client<typeof api>` by inference. One test calls the same `Noun.verb` through all
   four and asserts the same Action; grade the HTTP output with `packages/autonomous-qa`.
3. **Stop the drift at home.** Rederive `digital-products` `API()`, `MCP()` and `SDK()` from a
   projection (keep the exports, deprecate hand-authored `endpoints`), and take questions 1 to 3
   below to `/grill-with-docs` for an ADR.

Risks, plainly: (a) this becomes generator number eight unless the row shape is literally sb's;
(b) generating SDK *packages* touches the npm rules here and ax ADR 0015, so the projector must emit
files and never publish; (c) the Noun grammar forks are already five deep, and step 1 should adopt
one, not add a sixth.

Open questions only the owner can answer:

1. **Engine home.** Does sb's R6 ("authored in sb") cover off-platform OSS projection, or may
   primitives host the pure engine with sb pinning it? This decides whether P1 is permanent.
2. **Canonical grammar.** Which Noun / Verb syntax wins: digital-objects, AX.Definition, the apis.dev
   five blocks, or sb registry rows? Primitives should adopt, not fork.
3. **MCP default.** One tool per Verb, or three tools in code mode only (sb Q13d, proposed for law)?
4. **The word.** Interface (sb), Face (ax) or something else in this repo's `CONTEXT.md`? Each prior
   definition needs a disposition.
5. **`digital-products` API / MCP / SDK.** Rederive, or retire in a major?
6. **A new package (P5)?** Only if you want the engine below Layer 4. Name and scope are yours.
7. **`agent-experience` and `@dotdo/api`.** Keep as runtimes that consume the table, or freeze them?
