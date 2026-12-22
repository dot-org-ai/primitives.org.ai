# One capability language

**Draft 0.1 · [Portable contract](https://github.com/dot-org-ai/specs/blob/1b5c2d5fac6d37b92b32c97b4c0fd17d5fb32fe6/capability-language.md)**

Start with what a caller can ask for. The smallest [reference example](examples/countries.mdx)
declares one operation. A reader can inspect the return type without knowing how
the underlying provider stores a country.

```yaml
provides:
  Country.lookup(code): Country
```

A [research desk](examples/desk.mdx) uses the same shape. Expand just the
operation where order, delegation and the outcome matter.

```yaml
provides:
  Desk.fulfill(order):
    returns: Receipt
    on: Order.accepted
    by: Operator
    steps: [Lead.qualify, Market.research, Brief.deliver]
    ensures: { deliveredToBuyer: true, duplicateDeliveries: 0 }
```

The full document declares the operator's permitted work, spending ceiling,
escalation owner and the price per brief. A description grants no authority.

## Review in layers

| Open this definition | What to look for | What must stay distinct |
| --- | --- | --- |
| [Reference](examples/countries.mdx) | A lookup from a published edition | The code and its display name |
| [Acquisition](examples/companies.mdx) | Scrape, publish, refresh and enrich | Refresh work and a read of the current edition |
| [CRM](examples/contacts.mdx) | Create, read, update, delete and enrich a Contact | A shared profile and private tenant records |
| [Workflow](examples/qualification.mdx) | Enrich, score and assign a lead | A retry and a new assignment |
| [AI service](examples/research.mdx) | A bounded analyst role and a cited brief | A generated draft and an accepted result |
| [Business](examples/desk.mdx) | One paid Offer, event-driven fulfillment, dispute review | Permission to deliver and permission to change terms |
| [Held-out Product](held-out/README.md) | Printing and physical pickup | Ready and delivered |

The held-out author committed to a brief by digest before seeing the syntax.
The original declaration used the same reader. Review then added one implicit
order check to **all** operations that declare steps. No special handling of print
jobs occurs in the compiler.

## Try the reader

Use Node 22.23.3 and pnpm 9 from the workspace root. This is an opt-in source
tool. The commands inspect definitions and compile verification plans. They
never scrape a site, contact a provider, grant access or execute a business.

```sh
pnpm install --frozen-lockfile --ignore-scripts --filter primitives --filter @graphdl/core --filter digital-specs
pnpm --filter @graphdl/core build
pnpm verify:language

node --import tsx verification/language/cli.mjs overview
node --import tsx verification/language/cli.mjs explain Desk.fulfill
node --import tsx verification/language/cli.mjs affected Country.lookup
node --import tsx verification/language/cli.mjs expand Contact.enrich
node --import tsx verification/language/cli.mjs plan Poster.fulfill verification/language/held-out
```

The desk reaches 12 operations across six modules. Its two branches share
`Company.enrich`. The 26 checks include four observed step sequences.
`affected` walks the reverse edges, including missing or unselected dependencies.
It gives a conservative list of operations to re-evaluate.

Try the CRM alone with the following command. It reports a missing provider
and exits 2. Change the root to `Contact.get` and the read resolves.

```sh
node --import tsx verification/language/cli.mjs explain Contact.enrich verification/language/examples/contacts.mdx
```

## Write a module

Use a Markdown file with an `.mdx` extension. The YAML header contains
`$context: https://schema.org.ai`, a canonical HTTPS `$id`, a PascalCase
`$type` and a nonempty `provides` mapping. Any kind uses the same grammar.
Keep human intent, examples and caveats in the body. The reader never executes prose.

| Add when needed | Rule |
| --- | --- |
| `description` | Short summary at module or operation scope |
| `types` | Local GraphDL Nouns and their field type strings |
| `provides` | `Noun.verb(input)` maps to a return type or an expanded operation with `returns` |
| `requires` | Unordered capability references at module or operation scope |
| `steps` | Ordered operations, each also required. Reversing them changes the plan. |
| `ensures` | Named observations with exact boolean, integer or string expectations. Shared checks apply to every operation and cannot be contradicted. |
| `on`, `by`, `roles` | An event must name a responsible role. Every direct dependency must fit its `may` list. A role also names its budget per invocation and escalation destination. |
| `offers` | Local operations included, amount in minor units, currency and unit sold |

[read and define](definition.mjs) share one validator for YAML frontmatter and
plain JSON objects. A short return name and a long form with only `returns`
expand to equivalent operations. Source pins preserve explicit choices.
The grammar borrows the operation shorthand from the
[implicit rules experiment](https://github.com/dot-org-ai/primitives.org.ai/tree/f8a270a64050c8a5b9f4a5fb6131df7febe6e70e/verification/implicit).
The qualified name lets one module expose operations on several Nouns.

## Selection and evidence

1. Give the [catalog](catalog.mjs) only definitions visible in one approved
   vocabulary. A name identifies a capability in that scope. The host must
   check provider compatibility and authorization separately. The resolver
   never chooses between multiple providers by file order. To bind a provider,
   add `--bind Country.lookup=https://example.org/countries/v1`.
2. A missing, ambiguous or cyclic requirement blocks the affected root.
   A successful expansion pins each selected module's parsed header and
   normalized body, the operation graph and the chosen providers. YAML comments
   do not affect the pin. An edit elsewhere in a selected module does.
3. A separate reviewer inspects the source and expected claims, keeps the
   approved revision outside the proposal and defines how to observe results.
   [Digital Specs](evidence.mjs) compiles the scenarios. The operating model
   propagates failure or missing evidence through the graph.
4. Each operation requires `returned` to be true. An observer must check the
   promised result. For ordered work it must also report `steps` in sequence.
   Omit observations that cannot be established across all relevant calls.
   The model checks one set of observations per capability per run.

With a separately reviewed revision and an observation file, use
`node --import tsx verification/language/cli.mjs replay Poster.fulfill REVISION FILE verification/language/held-out`.
The file is JSON with `revision` and an `observations` array of
`{ "id": "Poster.fulfill.replayEffectCount", "actual": 0 }` entries.
The CLI returns 0 for agreement, 1 for failure or invalid input and 2 for
missing evidence or unresolved dependencies. Check the structured status too.
To check the portable draft directly, run
`node --import tsx verification/language/portable.mjs ../specs/capability-language.md`
with the linked revision alongside this workspace.

## Limits

The check plan describes what to observe. A match on supplied observations
is local and unsigned. It cannot establish identity, correct argument wiring,
actual delivery, legal rights or live payment. External grants, deployment,
observer provenance and release approval remain independent. No dataset,
payment or commercial result has been tested here. The first integration need
is a trusted observer binding each operation to the correct invocation and result.
