# ai-database

![Stability: Stable](https://img.shields.io/badge/stability-stable-green)

**AI hallucinates. Your database shouldn't.**

When AI generates a "Software Developer" for your customer profile, does it match your existing O\*NET occupation data? Does "Enterprise SaaS" connect to your NAICS industry codes? Traditional approaches fragment context—AI juggles content creation and referential integrity simultaneously, producing plausible-sounding but disconnected data.

**ai-database grounds AI generation against your domain.**

```typescript
import { DB } from 'ai-database'

const { db } = DB({
  IdealCustomerProfile: {
    as: 'Who are they? <~Occupation',      // Ground against O*NET occupations
    at: 'Where do they work? <~Industry',  // Ground against NAICS industries
    are: 'What are they doing? <~Task',    // Ground against O*NET tasks
  },
  Occupation: { title: 'string', description: 'string' },
  Industry: { name: 'string', naicsCode: 'string' },
  Task: { name: 'string' },
})

// Seed reference data from O*NET, NAICS, etc.
await db.Occupation.create({ title: 'Software Developer', description: 'Develops applications' })
await db.Industry.create({ name: 'Technology', naicsCode: '5112' })

// AI generation is grounded against real reference data
const icp = await db.IdealCustomerProfile.create({
  asHint: 'Engineers who build software',  // Matches "Software Developer"
  atHint: 'Tech companies',                 // Matches "Technology"
})

const occupation = await icp.as
// => { title: 'Software Developer', ... } — matched via semantic search, not hallucinated
```

A match by meaning needs [real embeddings](#for-embeddingssemantic-search). Without them, a simple comparison of words stands in.

---

## Durable preview provider

With a configured dotdo client, bind a single namespace and its owner routing
function to an instance. This example assumes one owner named `posters`.
For several owners use the same writer selection function as the runtime.

```typescript
import { DB } from 'ai-database'
import { createDurableProvider } from 'ai-database/durable'

const scope = { tenant: 'shop', env: 'dev', ns: 'prints.example/gallery', branch: 'main', variant: 'control' }
const provider = createDurableProvider({ client, scope, route: () => 'posters' })
const schema = { Edition: { remaining: 'number', next: 'number' } } as const
const { db } = DB(schema, { provider })
await db.Edition.create('last', { remaining: 1, next: 40 })
const receipt = await provider.reserve('Edition', 'last', {
  act: 'purchase-8', step: 1, key: 'web-8', order: 'order:8',
})
const fresh = await db.Edition.get('last')

// After projection, pin the first successful answer and all subsequent reads.
const snapshot = provider.snapshot({ atLeast: [receipt] })
const history = DB(schema, { provider: snapshot }).db
const sold = await history.Edition.find({ remaining: 0 })
const links = await snapshot.query({ kind: 'incoming', target: 'order:8' })
const previous = provider.snapshot({ asOf: [links.pins[0]!.commit] })
```

Owner reads and commands use fresh state. A stale predicate or graph read
fails until the requested cut is available. Use a new `snapshot()` for the
latest published cut, and `snapshot({ asOf: [commit] })` for time travel.
Snapshots are read-only. No local ClickHouse service is required.

Ordinary writes allocate distinct action IDs. Use `reserve` or `mutate` with
an explicit action, step and key for retries after a lost response. Each
owner command is atomic. Multi-command cascades can be interrupted. Use one
`mutate` with data and link deltas when they must commit together.

`relate` and `unrelate` encode typed IDs, and `snapshot.related` loads those
outgoing entities at the same cut. Use `link(type,id,verb,url)` for external
references and `snapshot.query` for raw incoming and outgoing edges.
Predicates support typed scalar equality. Fuzzy metadata, score thresholds
and integers outside the JavaScript safe range are rejected. The wire API
preserves raw document text and decimal strings for large values.

## The Core Insight

Traditional databases require foreign keys at schema time. When generating with AI, this fragments context: the model must juggle content creation and referential integrity simultaneously.

ai-database inverts this paradigm. **Relationship operators become workflow instructions**, not schema constraints:

1. **Generate** the entity with full semantic context intact
2. **Link** as a post-processing step via insertion or vector search

This separation eliminates context fragmentation during generation and produces human-readable relationship labels ("Software Developers") instead of opaque IDs (`occ_1547`).

---

## The Four Operators

ai-database provides four relationship operators that control how entities connect. They combine two dimensions:

| | **Create New** | **Search Existing** |
|---|---|---|
| **Link TO target** | `->` Forward Exact | `~>` Forward Fuzzy |
| **Link FROM target** | `<-` Backward Exact | `<~` Backward Fuzzy |

### Quick Reference

| Operator | Direction | Match Mode | When to Use |
|----------|-----------|------------|-------------|
| `->` | forward | exact | Creating child entities (Blog → Posts) |
| `~>` | forward | fuzzy | Reusing existing entities (Campaign → Audience) |
| `<-` | backward | exact | Aggregation queries (Blog collects Posts) |
| `<~` | backward | fuzzy | Grounding against reference data (ICP → Occupation) |

### Understanding the Operators

**Direction** determines who owns the relationship:
- **Forward** (`->`, `~>`): Current entity links TO the target
- **Backward** (`<-`, `<~`): Target entity links FROM the current entity

**Match Mode** determines how the target is resolved:
- **Exact** (`->`, `<-`): Create a new entity, then link to it
- **Fuzzy** (`~>`, `<~`): Search existing entities via semantic similarity

---

## Example 1: Grounding Against Reference Data (`<~`)

The backward fuzzy operator grounds AI-generated content against authoritative reference data. This is the **semantic grounding** pattern.

```typescript
const { db } = DB({
  // Generative entity that grounds against reference data
  IdealCustomerProfile: {
    as: 'Who are they? (e.g. "Developers") <~Occupation',
    at: 'Where do they work? (e.g. "FinTech startups") <~Industry',
    are: 'What are they doing? (e.g. "building APIs") <~Task',
    using: 'What are they using? (e.g. "Node.js") <~Tool',
    to: 'What is their goal? (e.g. "ship faster") <~Outcome',
  },

  // Reference data from O*NET, NAICS, etc. Load it with db.Occupation.seed()
  Occupation: {
    $seed: 'https://onet.data/occupations.tsv',
    $id: '$.oNETSOCCode',
    title: '$.title',
    description: '$.description',
  },
  Industry: {
    $seed: 'https://naics.data/industries.tsv',
    $id: '$.naicsCode',
    name: '$.title',
  },
  Task: { name: 'string' },
  Tool: { name: 'string' },
  Outcome: { description: 'string' },
})
```

**How it works:**

1. You create an ICP with `asHint: 'Engineers who build software'`
2. Runtime embeds the text and searches the `Occupation` collection
3. Best match found: "Software Developer" (via vector similarity)
4. Link created with human-readable label: `"Software Developer"`

**Key behaviors:**
- Uses embedding similarity to find the best match
- Returns `null` if no semantic match found (doesn't hallucinate)
- Grounds generated content against curated reference data
- Perfect for taxonomies, categories, and standardized values

### Union Types for Fallback Search

When multiple collections could contain the best match:

```typescript
IdealCustomerProfile: {
  as: '<~Occupation|Role|JobType',      // Search Occupation first, then Role, then JobType
  using: '<~Tool|Technology|Product',   // Search multiple collections in priority order
}
```

---

## Example 2: Content Generation with Cascade (`->`, `<-`)

The forward and backward exact operators create hierarchical content. This is the **cascading generation** pattern.

```typescript
const { db } = DB({
  Blog: {
    title: 'string',
    description: 'string',
    topics: ['A topic of the blog ->Topic'],     // Creates a Topic
  },
  Topic: {
    name: 'string',
    posts: ['A blog post on the topic ->Post'],  // Creates a Post
  },
  Post: {
    title: 'string',
    synopsis: 'What is the post about?',
  },
})

// One call generates a blog with a topic and a post
const blog = await db.Blog.create(
  { title: 'AI Engineering', description: 'Building with LLMs' },
  { cascade: true, maxDepth: 3 }
)

const topics = await blog.topics
// => [{ name: 'Prompt Engineering', ... }]

const posts = await db.Post.list()
// => [{ title: 'Getting Started with Prompts', ... }]
```

> Not supported yet: a cascade creates one record for a list field, also if the prompt says "List 5 topics". And a `->Blog` in `Post` would create another blog, not a link to the one that the cascade began with. For more records, call `create()` for each, with the id of its parent.

### Forward Exact (`->`)

Creates child entities that belong to the parent:

```typescript
Startup: {
  founders: ['Who are the founders? ->Founder'],   // Creates Founder entities
  businessModel: 'What is the business model? ->LeanCanvas',
}
```

**Key behaviors:**
- Text before `->` is the AI generation prompt
- If a value is provided, uses it instead of generating
- Optional fields (`->Type?`) skip generation when not provided
- Nested forward fields cascade automatically

Required references must not lead back to where they started. With `A: { b: '->B' }` and
`B: { a: '->A' }`, `db.A.create({})` would need another record without end, so it throws a
`ValidationError` that names the cycle. Pass an existing record, or make one of the
references optional (`'->A?'`) or a list (`['->A']`).

There is no limit on how many records required references create. If each type requires two of
the next, the number doubles with every level: ten levels below the record you create are 2,046
more. With generation on, each can cost a model call. Make such references optional, or pass
existing records.

### Backward Exact (`<-`)

Creates inverse relationships for aggregation:

```typescript
Blog: {
  posts: ['<-Post'],        // All posts that reference this blog
},
Post: {
  blog: '->Blog',           // Forward reference to parent
}
```

**Key behaviors:**
- Creates inverted edge direction (Post → Blog)
- Enables reverse lookups and aggregation queries
- Works with explicit backrefs: `['<-Post.blog']`
- Handles self-referential trees: `children: ['<-Node.parent']`

### Forward Fuzzy (`~>`)

Searches existing entities first, creates if not found:

```typescript
const { db } = DB({
  Campaign: {
    audience: 'Target audience ~>Audience',  // Find existing or create new
  },
  Audience: { name: 'string' },
})

// If "Enterprise" audience exists, reuses it
const campaign = await db.Campaign.create({
  audienceHint: 'Big companies with 1000+ employees'
})
const audience = await campaign.audience
// => { name: 'Enterprise', ... } — reused existing!
```

**Key behaviors:**
- Searches via semantic similarity using `${fieldName}Hint`
- Reuses existing entity if match exceeds threshold
- Generates new entity if no match found
- Generated entities marked with `$generated: true`

---

## Example 3: Startup Generator (Mixed Operators)

A complete example with three of the four operators. The idea has `->`, because `<-` creates nothing:

```typescript
const { db } = DB({
  Startup: {
    $instructions: 'Generate a B2B SaaS startup',
    name: 'string',
    idea: 'What problem does this solve? ->Idea',           // Create an idea
    founders: ['Who is a founder? ->Founder'],               // Create a founder
    customer: 'Who is the target customer? ~>CustomerPersona', // Find existing
    industry: 'What industry? <~Industry',                   // Ground to NAICS
  },
  Idea: { problem: 'string', solution: 'string' },
  Founder: { name: 'string', role: 'string' },
  CustomerPersona: { title: 'string', painPoints: 'string' },
  Industry: { name: 'string', naicsCode: 'string' },
})

// Pre-populate reference data
await db.Industry.create({ name: 'Technology', naicsCode: '5112' })
await db.CustomerPersona.create({
  title: 'VP of Engineering',
  painPoints: 'Managing distributed teams',
})

// Generate complete startup with grounded relationships
const startup = await db.Startup.create(
  {
    name: 'DevFlow',
    customerHint: 'Leads engineering teams',
    industryHint: 'Software and technology',
  },
  { cascade: true, maxDepth: 2 }
)

// Relationships resolved appropriately:
const idea = await startup.idea        // Created new (->)
const founders = await startup.founders // Created new ([->])
const customer = await startup.customer // Matched existing (~>)
const industry = await startup.industry // Grounded to reference (<~)
```

---

## Threshold Syntax

For fuzzy operators (`~>` and `<~`), configure the similarity threshold:

### Field-Level Thresholds

```typescript
Event: {
  venue: 'Where is the event? ~>Venue(0.9)',     // High threshold - strict match
  sponsor: 'Event sponsor ~>Company(0.5)',       // Low threshold - lenient match
}
```

### Entity-Level Thresholds

```typescript
Startup: {
  $fuzzyThreshold: 0.85,  // Apply to all ~> and <~ fields
  customer: '~>Customer',
  competitor: '~>Company',
}
```

Thresholds apply only to a provider with semantic search.

**Threshold values:**
- `0.9` - Very strict: Only near-exact semantic matches
- `0.75` - Default: Balanced matching
- `0.5` - Lenient: Accept loosely related matches

---

## Cascade Generation

Build complex entity graphs from a single `create()` call:

```typescript
const { db } = DB({
  Company: { name: 'string', departments: ['A department ->Department'] },
  Department: { name: 'string', teams: ['A team ->Team'] },
  Team: { name: 'string' },
})

const company = await db.Company.create(
  { name: 'TechCorp' },
  {
    cascade: true,
    maxDepth: 4,
    onProgress: (p) => console.log(`${p.totalEntitiesCreated} created`),
  }
)

// Generated: Company → Department → Team
```

### Cascade Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `cascade` | `boolean` | `false` | Enable cascade generation |
| `maxDepth` | `number` | `0` | Maximum recursion depth |
| `cascadeTypes` | `string[]` | - | Only cascade to these types |
| `onProgress` | `function` | - | Progress callback |
| `onError` | `function` | - | Called with each error. It does not change what happens next |
| `stopOnError` | `boolean` | `true` | Reject on the first error and remove everything stored |
| `maxGenerated` | `number` | - | The most records to generate, also without `cascade` |

### Limit What Is Generated

References can multiply: two required ones per type over ten levels need 2,046 more records, each with a model call. Set the most that one `create()` may generate, not counting the record itself:

```typescript
const { db } = DB(schema, { maxGenerated: 100 })
await db.Company.create({ name: 'TechCorp' }, { cascade: true, maxGenerated: 500 }) // For this call
```

There is no limit unless you set one. If the required `->` references alone need more, `create()` rejects before the first model call. Otherwise it counts as it goes, rejects before the call that would go over, and undoes what it stored. The calls until then are paid for. With `stopOnError: false`, the cascade keeps what is within the limit and lists the rest in `$errors`.

`db.generate({ type, count })` applies the limit of `DB()` to each of the `count` records by itself. `resolve()` of a draft also uses only the limit of `DB()`. The `create()` of `createEntityOperations()` has no limit, and rejects if you pass one.

### When a Model Call Fails

`create()` rejects with an `AIGenerationError` and removes every record it stored, the root
included. The message says whether no model is configured or the call failed, and `cause` holds the
original error. If a record cannot be removed, the message names it. That is always so for a record
that a provider of your own stored under another id than it was given.

This is an undo, not a transaction: other readers can see a record before it is removed, and a
process that dies during the cascade leaves what it had stored. A write that reaches the store only after the undo, for example after a timeout, stays and is not named.

To keep the part that worked, pass `stopOnError: false`. The cascade skips what failed and lists it:

```typescript
const company = await db.Company.create(
  { name: 'TechCorp' },
  { cascade: true, stopOnError: false }
)

company.$errors // [{ type: 'Company', id: '...', field: 'departments', error: '...' }]
```

---

## Special Variables

### `$instructions`

Entity-level prompting that guides AI generation:

```typescript
Character: {
  $instructions: 'This character is from a medieval fantasy setting',
  name: 'string',
  backstory: 'What is their history?',  // Influenced by $instructions
}
```

Template variables resolve against the fields of the record and of the records that it references. Of the record itself, the model sees no other data:

```typescript
Problem: {
  $instructions: `
    Identify problems for occupation: {task.occupation.title}
    in industry: {task.occupation.industry.name}
  `,
  task: '<-Task',
  description: 'string',
}
```

### `$context`

Related records that the model should see. They are read before generation, and go into the prompt as data, not as instructions:

```typescript
Ad: {
  startup: '->Startup',
  $context: ['Startup', 'Startup.icp'],
  $instructions: 'Generate ad for {startup.name} targeting {startup.icp.as}',
  headline: 'A headline of at most 30 characters',
}
```

Each entry is a path of single references, by the name of the field or by its type. `Startup.icp` sends only the ICP, and `Startup.name` only the name. A list of references, or a record that does not exist, adds nothing.

For a reference to one of several types, such as `->Company|Person`, the stored type counts (`owner$matchedType`), or else the first one. If the first type has no record with this id, nothing is sent. If you name the reference by a type, as `Company` or `Person`, only a record of that type is sent.

If several fields refer to the named type, the first one that has it as its only or first type counts, and then one that has it as another type. To choose, name the field.

A path starts at the record itself, so `owner` is its own owner. `Ad.owner` in the `$context` of `Ad` is the owner of another ad that this one refers to. Without such a reference it adds nothing.

**These records go to your model provider.** For each one, the model gets the fields of the schema, except:

- Those that start with `$` or `_`, references and embeddings.
- The login in a URL, see [below](#logins-in-urls). A password in any other place is sent, so name single fields of a record that has one.
- What is over about 8,000 characters of a record. The longest fields are cut. If even the names of the fields are too long, the last ones are left out. The prompt says so.

What the model gets of `$context` depends on how a record is made:

| Record | Records in the prompt |
|--------|-----------------------|
| `create()` and `generate()`, also of `createEntityOperations()` | Those that its `$context` names |
| Generated with `cascade: true`, except those in the next row | Those of the `$context` of its parent, and of its own. A cascade reads no more records for this, so its own can name the parent and what the parents named. |
| Generated for a `~>` or a required `->` field, also by `resolve()` and in a cascade | Only its parent, if its own `$context` names it |
| `generateCascade()`, search and questions in natural language | None. They do not read `$context`. |

A generated related record also gets the text fields of its parent, with or without `$context`.

#### Logins in URLs

ai-database takes the login out of a URL, such as `user:password@`, before a value of a record goes to a model. So `https://user:password@acme.com` is `https://acme.com` in the prompt. The stored record keeps it. This counts for `$context`, `{field}` in `$instructions`, the fields of a parent, `generateCascade()`, and the texts and searches that are embedded.

A question in natural language, such as ``db.Lead`…` ``, is sent as you write it, and so is a login that you write in `$instructions` yourself. Your own `generator` and `validator` of `generateCascade()` get the values as they are.

It does not find a password with an unencoded `/`, `?`, `#`, `"`, `<`, `>` or space, a user name with an unencoded `,`, `;`, `|`, `)` or `'`, a login without `://`, or one in an encoded URL.

---

## Schema Definition

Define once, get typed operations everywhere. With `as const` after the schema, the fields have types too:

```typescript
const { db, events, actions } = DB({
  Post: {
    title: 'string',
    content: 'markdown',
    author: 'Author.posts',  // Creates bidirectional relationship
  },
  Author: {
    name: 'string',
    // posts: Post[] auto-created from backref
  }
})
```

### Field Types

| Type | Description |
|------|-------------|
| `string` | Text |
| `number` | Numeric |
| `boolean` | True/false |
| `date` | Date only |
| `datetime` | Date and time |
| `markdown` | Rich text |
| `json` | Structured data |
| `url` | URL string |

### Relationships

```typescript
// One-to-many: Post has one Author, Author has many Posts
Post: { author: 'Author.posts' }

// Many-to-many: Post has many Tags, Tag has many Posts
Post: { tags: ['Tag.posts'] }
```

---

## Promise Pipelining

Chain database operations without `await`:

```typescript
const { db } = DB({
  Lead: { name: 'string', score: 'number', company: '->Company' },
  Company: { name: 'string' },
} as const)

const leads = db.Lead.list()
const topLeads = leads.filter(l => l.score > 80)
const names = topLeads.map(l => l.name)

// Only await when you need the result
const result = await names
```

### Batch Relationship Loading

A list projection loads relations as the callback reads them. Stored references
share one lookup per type and ID across the projection. Keep the callback pure
and synchronous because the mapper replays it as each requested relation
loads. Concurrent projections of one database promise share the same list read.

```typescript
const enriched = await db.Lead.list().map(lead => ({
  lead,
  company: lead.company,
}))
```

---

## CRUD Operations

```typescript
const { db, events } = DB({
  Lead: { name: 'string', score: 'number', status: 'string', analysis: 'string' },
  Order: { status: 'string' },
} as const)

// Read
const found = await db.Lead.get('lead-123') // null if there is none
const leads = await db.Lead.list()
const active = await db.Lead.find({ status: 'active' })

// Search
const results = await db.Lead.search('enterprise SaaS')

// Natural language queries. Without setNLQueryGenerator(), a search for the words
const pending = await db.Order`what's stuck in processing?`

// Write
await db.Lead.create('acme', { name: 'Acme Corp', score: 50, status: 'active', analysis: '' })
await db.Lead.update('acme', { score: 90 })
await db.Lead.delete('acme')
```

### Chainable Methods

```typescript
db.Lead.list()
  .filter(l => l.score > 50)
  .sort((a, b) => b.score - a.score)
  .limit(10)
  .map(l => ({ name: l.name, score: l.score }))
```

---

## Events

React to changes in real-time. The record is in `event.objectData`:

```typescript
events.on('Lead.created', event => {
  notifySlack(`New lead: ${event.objectData?.['name']}`)
})

events.on('*.updated', event => {
  logChange(event)
})
```

`db.on('Lead.created', …)` does the same. The memory store and the `ai-database` service have events. Other stores, such as Postgres, ClickHouse and `DOSqliteAdapter`, have none, so `on()` throws a `CapabilityNotSupportedError`.

---

## forEach - Large-Scale Processing

Process thousands of items with concurrency and error handling:

```typescript
import { write } from 'ai-functions'

const result = await db.Lead.forEach(async lead => {
  const analysis = await write`analyze ${lead}`
  await db.Lead.update(lead.$id, { analysis })
}, {
  concurrency: 10,
  maxRetries: 3,
  retryDelay: attempt => 1000 * Math.pow(2, attempt),
  onProgress: p => console.log(`${p.completed}/${p.total}`),
  onError: err => err.message.includes('429') ? 'retry' : 'continue',
})
```

### forEach Options

| Option | Type | Description |
|--------|------|-------------|
| `where`, `orderBy`, `order`, `limit`, `offset` | as of `list()` | Which entities, and in which order |
| `concurrency` | `number` | Max parallel operations (default: 1) |
| `maxRetries` | `number` | Retries per item (default: 0) |
| `retryDelay` | `number \| fn` | Delay between retries |
| `onProgress` | `fn` | Progress callback |
| `onError` | `fn` | Error handling |
| `timeout` | `number` | Timeout per item in ms |
| `persist` | `boolean \| string` | Enable durability |
| `resume` | `string` | Resume from action ID |

### Durable forEach

Use a provider with action storage and stable, unique item IDs. Processing
records a checkpoint every ten completed or failed items and at the end of
the run. A crash can repeat work after the last checkpoint, so make external
effects idempotent. A notification or checkpoint error stops the run without
retrying a successful operation.

```typescript
const result = await db.Lead.forEach(processLead, {
  concurrency: 10,
  persist: 'analyze_leads',
})

// Resume by ID. Recover the ID from the actions API if the caller lost the reply.
await db.Lead.forEach(processLead, {
  ...(result.actionId && { resume: result.actionId }),
})
```

---

## Actions

Track long-running operations:

```typescript
const action = await actions.create({
  type: 'import-leads',
  data: { file: 'leads.csv' },
  total: 1000,
})

await actions.update(action.id, { progress: 500 })
await actions.update(action.id, { status: 'completed' })
```

---

## Several Customers in One Process

- **Stores:** use `DB(schema, { provider })` for each customer, not `setProvider()`, which sets one store for the whole process.
- **`withContext()`** keeps the settings of calls that overlap apart, if the runtime has AsyncLocalStorage: Node, and Workers with the flag `nodejs_compat` or `nodejs_als`. Elsewhere, such as in a browser, give `provider`, `actor` and `priority` to each `DurablePromise`, because code outside a `withContext()` can get the settings of the one that is running.
- **Async generators and streams** run with the settings of the call that reads them. If you make one in the call of customer A and read it in the call of customer B, it runs with those of B. Give it its `provider` and `actor` directly.

## Installation

```bash
pnpm add ai-database
```

## Configuration

```bash
DATABASE_URL=./content         # filesystem (default). Needs @mdxdb/fs
DATABASE_URL=:memory:          # in-memory
```

Without the package `@mdxdb/fs`, the data is in memory only, with a warning.

> Not supported yet: `DATABASE_URL=sqlite://./data`. The published `@mdxdb/sqlite` lacks what `ai-database` needs, so the data is in memory only, with a warning.

---

## Cloudflare Workers Deployment

ai-database provides dedicated exports for Cloudflare Workers deployment and RPC client consumption.

### /worker Export

Use the `/worker` export when deploying ai-database as a Cloudflare Worker service:

```typescript
// worker.ts - the ai-database service
import { DatabaseWorker, DatabaseDO } from 'ai-database/worker'

export { DatabaseDO }
export default DatabaseWorker
```

```jsonc
// wrangler.jsonc
{
  "name": "ai-database",
  "main": "src/worker.ts",
  "compatibility_date": "2024-01-01",
  "durable_objects": {
    "bindings": [
      { "name": "DATABASE_DO", "class_name": "DatabaseDO" }
    ]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["DatabaseDO"] }],
  "vars": { "DATABASE_NAMESPACE": "my-namespace" }
}
```

`DatabaseWorker` serves the one namespace in `DATABASE_NAMESPACE` and refuses to
open until it is set. Callers cannot choose another. `open('my-namespace')` states
which namespace the caller expects, and any other name is refused. The service keeps
its data in memory. For durable storage, use `DatabaseDO` through
`createDOSqliteAdapter`.

A host with several tenants authenticates each caller and supplies a grant.
`authorize` runs before every operation, so a connection held after access is
revoked stops working:

```typescript
import { WorkerEntrypoint } from 'cloudflare:workers'
import { DatabaseServiceCore } from 'ai-database/worker'

export default class Tenants extends WorkerEntrypoint {
  async open(token: string) {
    const session = await authenticate(token)
    return new DatabaseServiceCore({
      namespace: session.namespace, // from the verified session, never from the caller
      authorize: () => sessions.isActive(session.id),
    })
  }
}
```

The namespace is the whole boundary, so tenants that are granted the same name share
its data. Names are 1-64 letters, digits, hyphens or underscores.

`createWorkerProvider(service)` uses the namespace its service was opened for. It has no
`namespace` option of its own and throws if given one, so create one provider per service.

#### Events over RPC

A handler passed to `on()` over RPC hears the events caused by calls on the same service
object, the one that `open()` returned. It hears nothing from other clients of
`DatabaseWorker`, nor from another service that the same request opened, and does not
affect their writes. Workers cannot call a handler on behalf of another request, and each
`open()` is one. Delivery to other callers needs a Durable Object: return
`new DatabaseServiceCore({ namespace })` from a method of one. Return a new instance to
each caller, because a caller that releases a shared one ends the subscriptions of all.

A handler that throws rejects the `emit()` or write that called it, although the event
and the record are stored. In a Durable Object that can be the write of another client. If
the connection is lost, or the client no longer answers after an error, the write does not
fail and the subscription ends.

An event waits at most 10 seconds for all handlers over RPC together. A handler that takes
longer, including its `authorize` check, loses its subscription. The limit is per event, and
a write can cause more than one, each after the other. A `create()` emits `Post.created` and
`entity:created`, so handlers that take almost 10 seconds each can delay it by about 20.
There is no such limit for a handler that the host itself passes to `on()`, nor for the
number of subscriptions.

A Durable Object does not hibernate while a handler over RPC is subscribed, because each
one has a timer that shows it is alive. The timer stops when the subscription ends.

**Upgrading.** `open()` used to serve any name, or `default` when given none.

1. Set `DATABASE_NAMESPACE` to the name your callers pass, or `default` if they pass
   none. If they pass several, write a host like the one above.
2. Replace `new DatabaseServiceCore('name')` with
   `new DatabaseServiceCore({ namespace: 'name' })`.
3. Await `on()`, `clear()`, `setEmbeddingsConfig()`, `setUseAiFunctions()` and
   `setEmbeddingProvider()` on a direct instance. They now return promises, as they
   always did over RPC.

There is no stored data to move, and `DatabaseDO` objects are not affected.

### /client Export

Use the `/client` export when consuming ai-database from another worker or HTTP client:

**With Cloudflare Service Bindings (RPC):**

```typescript
// consumer-worker.ts
import type { DatabaseService } from 'ai-database/worker'

interface Env {
  AI_DATABASE: Service<DatabaseService>
}

export default {
  async fetch(request: Request, env: Env) {
    // Direct RPC via service binding - no HTTP overhead
    const service = await env.AI_DATABASE.open()
    const post = await service.create('Post', { title: 'Hello' })
    return Response.json(post)
  }
}
```

```jsonc
// consumer wrangler.jsonc
{
  "services": [
    { "binding": "AI_DATABASE", "service": "ai-database" }
  ]
}
```

**With HTTP Client (rpc.do):**

```typescript
import { createDatabaseClient } from 'ai-database/client'

// Connect to production
const client = createDatabaseClient('https://ai-database.workers.dev')
const service = await client.connect('my-namespace')
const userId = 'user-1'

// CRUD operations
const post = await service.create('Post', { title: 'Hello', content: 'World' })
const posts = await service.list('Post', { limit: 10 })
const found = await service.get('Post', post.$id)

// Search
const results = await service.search('Post', 'hello')
const semantic = await service.semanticSearch('Post', 'greeting posts')

// Relationships
await service.relate('Post', post.$id, 'author', 'User', userId)
const authors = await service.related('Post', post.$id, 'author')

// Events
await service.emit({ event: 'Post.published', actor: userId, object: post.$id })
const events = await service.listEvents({ event: 'Post.published' })
```

**With your own transport:**

`ai-database/client/core` takes a transport and never loads `rpc.do`:

```typescript
import { createDatabaseClient, type DatabaseTransport } from 'ai-database/client/core'

declare const transport: DatabaseTransport // your implementation of connect(url, options)

const client = createDatabaseClient(transport, 'https://database.example.com')
const service = await client.connect('my-namespace')
```

The HTTP adapter behind `ai-database/client` is available as `rpcTransport` from `ai-database/transports/rpc`.

### TypeScript Setup for Service Bindings

For proper type inference with service bindings, import the worker types:

```typescript
// types.ts
import type { DatabaseService } from 'ai-database/worker'

export interface Env {
  AI_DATABASE: Service<DatabaseService>
  // ... other bindings
}
```

`Service` comes from the types that `wrangler types` writes, or from `@cloudflare/workers-types`.

---

## Common Patterns

### Self-Referential Trees

```typescript
Node: {
  value: 'string',
  parent: '->Node?',
  children: ['<-Node.parent'],
}
```

### Union Types for Polymorphic References

```typescript
const { db } = DB({
  Comment: {
    content: 'string',
    target: '->Post|Article|Video',
  },
  Post: { title: 'string' },
  Article: { title: 'string' },
  Video: { title: 'string' },
})

await db.Video.create('intro', { title: 'Introduction' })
const comment = await db.Comment.create({ content: 'Nice', target: 'intro' })

const target = await comment.target as { $matchedType: string }
console.log(target.$matchedType)  // 'Post', 'Article', or 'Video'
```

If you pass an id, `create()`, `update()` and `upsert()` look up which of the types has a record with it, and the first one counts if several have. To choose, pass the type too: `{ target: 'intro', target$matchedType: 'Video' }`, or `$matchedTypes` with one type per id for a list.

A back reference stands once, after the last type, and every type gets it: with `target: '->Post|Article|Video.comments'`, `await video.comments` has the comments on this video. It works with `->` and `~>`, and with lists such as `['->Person|Company.reads']`. The schema refuses one after another type, as in `->Post.comments|Video`.

You can also change a copy: `db.Comment.update(id, { ...comment, target: 'intro' })`. The copy still has the type of the target before, so `update()` looks there first and then in the other types.

### Symmetric Relationships

```typescript
Team: {
  name: 'string',
  members: ['->Member'],
},
Member: {
  name: 'string',
  team: '<-Team',
}
```

---

## Document Database Interface

In addition to the schema-first graph model, `ai-database` exports environment-agnostic types for document-based storage (MDX files with frontmatter):

```typescript
import type {
  DocumentDatabase,
  Document,
  DocListOptions,
  DocSearchOptions,
} from 'ai-database'

declare const documents: DocumentDatabase // for example from @mdxdb/fs, see below

// Same interface regardless of backend
const doc = await documents.get('posts/hello-world')
await documents.set('posts/new', { data: { title: 'New Post' }, content: '# Hello' })
```

### Usage with @mdxdb adapters

```typescript
import { createFsDatabase } from '@mdxdb/fs'

const documents = createFsDatabase({ root: './content' })
```

> Not supported yet: `createSqliteDatabase()` of `@mdxdb/sqlite`, and the package `@mdxdb/api`.

---

## Provider Capabilities

Different database providers support different features. Use `detectCapabilities()` to check what's available at runtime:

```typescript
import { createMemoryProvider, detectCapabilities, requireCapability } from 'ai-database'

const provider = createMemoryProvider()
const capabilities = await detectCapabilities(provider)

// Check capabilities
if (capabilities.hasSemanticSearch) {
  const results = await provider.semanticSearch('Post', 'machine learning')
} else {
  // Fallback to regular search
  const results = await provider.search('Post', 'machine learning')
}

// Require capabilities (throws if unavailable)
requireCapability(capabilities, 'hasEvents')
provider.on('Post.created', (event) => console.log(event.object))
```

### Capability Matrix

| Capability | MemoryProvider | RDB | DigitalObjects |
|------------|----------------|-----|----------------|
| **Semantic Search** | Yes | No | No |
| **Events API** | Yes | No | No |
| **Actions API** | Yes | No | No |
| **Artifacts** | Yes | No | No |
| **Batch Operations** | Yes | No | No |

### Capabilities

| Capability | Description | Methods Required |
|------------|-------------|------------------|
| `hasSemanticSearch` | Vector similarity search | `semanticSearch()`, `setEmbeddingsConfig()` |
| `hasEvents` | Event emission and subscription | `on()`, `emit()`, `listEvents()` |
| `hasActions` | Durable action tracking | `createAction()`, `getAction()`, `updateAction()` |
| `hasArtifacts` | Artifact/cache storage | `getArtifact()`, `setArtifact()` |
| `hasBatchOperations` | Concurrency-controlled batching | `withConcurrency()` or `mapWithConcurrency()` |

### Graceful Degradation

When a capability isn't available, use fallbacks:

```typescript
import { createMemoryProvider, detectCapabilities, warnIfUnavailable } from 'ai-database'

const provider = createMemoryProvider()
const capabilities = await detectCapabilities(provider)

// Log a warning (once) if semantic search unavailable
warnIfUnavailable(capabilities, 'hasSemanticSearch', 'semanticSearch')

// Use capability with fallback
async function searchPosts(query: string) {
  if (capabilities.hasSemanticSearch) {
    return provider.semanticSearch('Post', query)
  }
  return provider.search('Post', query)
}
```

### Features Requiring Semantic Search

When using a provider without semantic search support (e.g., RDB), some features behave differently:

| Feature | With Semantic Search | Without Semantic Search |
|---------|---------------------|------------------------|
| `~>` Forward Fuzzy | Matches via vector similarity, falls back to generation | Links a record with a name equal to the hint, or generates one |
| `<~` Backward Fuzzy | Matches via vector similarity | Links a record with a name equal to the hint, or stays empty |
| `db.Entity.semanticSearch()` | Vector similarity search | Throws `CapabilityNotSupportedError` |
| `db.Entity.hybridSearch()` | Combined FTS + vector search | Throws `CapabilityNotSupportedError` |
| `db.semanticSearch()` | Global vector search | Throws `CapabilityNotSupportedError` |

**Fuzzy operators match equal names**: without semantic search, `~>` and `<~` link a record only if its `name`, `title` or `label` is equal to the hint. Case, space around the text and the way Unicode composes a letter do not matter:

```typescript
const { db } = DB({
  Trip: {
    to: '~>Country?',
    seen: '<~Country',
  },
  Country: { name: 'string' },
})
await db.Country.create('io', { name: 'British Indian Ocean Territory' })
await db.Country.create('in', { name: 'India' })

await db.Trip.create({ toHint: 'india' })    // Links 'in'
await db.Trip.create({ toHint: 'Indian' })   // No equal name: creates a Country
await db.Trip.create({ seenHint: 'Indian' }) // No equal name: `seen` stays empty
```

- If a type declares none of `name`, `title` and `label` as text, every text field that it declares counts. Text fields have the type `string`, `markdown` or `url`, or a prompt. Lists, `$` fields and fields that the schema does not declare never count.
- So a hint with another text of a named record, such as the email address of a `Customer: { name, email }`, does not find it: `~>` creates a record and `<~` stays empty. Look it up with `find({ email })` and pass its id.
- Without a hint, or with a blank one, nothing is looked for. The prompt of the field is not used.
- Thresholds such as `~>Country(0.9)` and `$fuzzyThreshold` do not apply, and no `$score` is stored.
- If several records match, the oldest is linked, or the one with the lowest id if the provider does not return `createdAt`. A union takes the first of its types that has a match. A type without a name field counts here too, with any of its texts, so put it last. A `<~` list takes every match of each hint, of all types.
- Each hint costs one `search()` per type, and more if 100 or more records contain the hint, because all of them are read. No provider has an index for this. Postgres, ClickHouse, `DatabaseDO` and digital-objects scan the type and send the records that contain the hint, and the RDB adapter reads the whole type, once per `create()`, so it does not see what others write to that type during the `create()`. A long `create()` can therefore make a duplicate of a record that another caller has just added, or link one that has been deleted or renamed. A hint without a part that every provider can search for, such as `Ελλάδα`, reads the whole type everywhere.

**Explicit Search Methods**: When you need semantic search but it's unavailable, the methods throw with helpful alternatives:

```typescript
import { DB, isCapabilityNotSupportedError } from 'ai-database'

const { db } = DB({ Post: { title: 'string' } })

try {
  await db.Post.semanticSearch('machine learning')
} catch (error) {
  if (isCapabilityNotSupportedError(error)) {
    console.log(error.capability)   // 'hasSemanticSearch'
    console.log(error.alternative)  // 'Use the regular search() method instead...'
    // Fall back to text search
    const results = await db.Post.search('machine learning')
  }
}
```

---

## Integration with RDB

> `@dotdo/rdb` is not on npm yet. `RDBProviderAdapter` takes any object with the same methods.

[RDB](https://github.com/ai-primitives/rdb) provides a simple relational database backend for ai-database. Use it when you want:

- Edge-native storage via Cloudflare Durable Objects or D1
- Simple two-table schema (`_data` and `_rels`)
- Graph traversal and relationship queries

### Using RDB as the Provider

```typescript
import { DurableObject } from 'cloudflare:workers'
import { DB, RDBProviderAdapter } from 'ai-database'
import { RDB } from '@dotdo/rdb'

const schema = {
  Post: { title: 'string', author: '->Author.posts' },
  Author: { name: 'string' },
}

// Usage in a Durable Object
export class MyDO extends DurableObject {
  async publish() {
    const provider = new RDBProviderAdapter(new RDB(this.ctx.storage.sql))
    const { db } = DB(schema, { provider })

    await db.Author.create('alice', { name: 'Alice' })
    return db.Post.create({ title: 'Hello', author: 'alice' })
  }
}
```

**Do not call `setProvider()` in a Durable Object, or for each request.** It sets one store for the whole process, and the last call wins. Several Durable Objects can run in one process, so one object then writes to the storage of another. Pass `provider` to `DB()`, as above.

### Limitations with RDB

When using RDB as a provider:

- **No semantic search**: Fuzzy operators (`~>`, `<~`) link only a record with a name equal to the hint. See [Features Requiring Semantic Search](#features-requiring-semantic-search). Use a provider with semantic search, such as MemoryProvider, to match by meaning.
- **No events/actions API**: RDB focuses on core CRUD and relationships.
- **Text search only**: The `search()` method performs text matching, not semantic similarity.
- **Whole types are read**: `search()`, and `list()` with `where` or `orderBy`, read every record of the type and match in the adapter. Only `list({ limit, offset })` reads a single page.

---

## AI Integration

ai-database integrates with AI providers for two core capabilities:

1. **Entity Generation** - AI-powered content generation for schema fields using `ai-functions`
2. **Semantic Search** - Vector embeddings for fuzzy matching (`~>`, `<~` operators) and similarity search

### Supported AI Providers

#### For Entity Generation

Entity generation uses [ai-functions](https://github.com/ai-primitives/ai-primitives/tree/main/packages/ai-functions) which supports:

| Provider | Models | Configuration |
|----------|--------|---------------|
| **OpenRouter** | `sonnet`, `gemini` and most others | `OPENROUTER_API_KEY` |
| **Anthropic** | `opus`, `haiku` | `ANTHROPIC_API_KEY` |
| **OpenAI** | `gpt-4o`, `gpt-4o-mini` | `OPENAI_API_KEY` |

See [ai-providers](../ai-providers) for more.

```typescript
import { DB, configureAIGeneration } from 'ai-database'

// Configure the AI model for entity generation
configureAIGeneration({
  model: 'sonnet',        // Model alias (see ai-functions for full list)
  enabled: true,          // Enable AI generation (default: true)
  onGenerate: (details) => {
    // Track generation calls for monitoring
    console.log(`Generated ${details.entityType} in ${details.latencyMs}ms`)
    if (details.error) console.error('Generation failed:', details.error)
  }
})

const { db } = DB({
  BlogPost: {
    title: 'string',
    content: 'Write a detailed blog post about this topic',  // AI generates this
    summary: 'Summarize the content in 2 sentences',
  }
})
```

#### For Embeddings/Semantic Search

By default, the memory provider makes its own vectors, which only compare words. They need no key and suit tests. For a search by meaning, set one of these options of `createMemoryProvider()`:

| Option | Embeddings from |
|--------|-----------------|
| `useAiFunctions: true` | `embedTexts()` of `ai-functions`: `@cf/baai/bge-m3` of Cloudflare |
| `embeddingProvider` | your own function, with any model |

```typescript
import { createMemoryProvider, setProvider } from 'ai-database'
import { openai } from '@ai-sdk/openai'
import { embedMany } from 'ai'

const provider = createMemoryProvider({
  embeddingProvider: {
    embedTexts: (values) =>
      embedMany({ model: openai.textEmbeddingModel('text-embedding-3-small'), values }),
  },
})
setProvider(provider) // For the whole process. With several stores, use DB(schema, { provider })
```

`embeddingDimensions` sets the length of the provider's own vectors only. It does not choose a model.

`ClickHouseProvider` keeps vectors in the table `embeddings`, for `vectorSearch()`. Fill it with `upsertEmbedding(type, id, vector)`. If you insert rows yourself, `type` must be the type of the record and `thing_id` its id. A row with another type, or an empty one, is never found.

---

### Configuring Embedding Generation

Control which fields are embedded for semantic search:

```typescript
import { DB } from 'ai-database'

const { db } = DB({
  Article: {
    title: 'string',
    content: 'markdown',
    authorId: 'string',    // Not in `fields`, so not embedded
  },
  InternalNote: {
    text: 'string',
  }
}, {
  embeddings: {
    // Specify which fields to embed for Article
    Article: { fields: ['title', 'content'] },

    // Disable embeddings for InternalNote (won't appear in semantic search)
    InternalNote: false,
  }
})
```

#### Embedding Configuration Options

| Option | Type | Description |
|--------|------|-------------|
| `fields` | `string[]` | Fields to include in embedding (default: auto-detect text fields) |
| `false` | `boolean` | Disable embeddings for this entity type |

#### Auto-Detection

If no `embeddings` config is provided, ai-database automatically embeds:
- All fields with text, also ids and URLs, except those whose name ends in `At` or `_at`, or starts with `$` or `_`
- String arrays (concatenated)

To leave out a field such as `authorId`, name the others in `fields`.

---

### Cost and Token Implications

Understanding token usage is critical for production deployments. Here's what triggers AI API calls:

#### Entity Generation Costs

| Operation | AI Calls | When |
|-----------|----------|------|
| `create()` with prompt fields | 1 per entity | Fields like `'Write a description'` |
| `create({ cascade: true })` | 1 per cascaded entity | Each `->` forward relation |
| `create()` with `~>` fuzzy | 1 embedding + search | If no semantic match found, may generate |

**Example: Cascade Cost Estimation**

```typescript
import { DB, type DatabaseSchema } from 'ai-database'

const { db } = DB<DatabaseSchema>({
  Blog: {
    title: 'string',
    topics: ['A topic of the blog ->Topic'],   // Creates a Topic
  },
  Topic: {
    name: 'string',
    posts: ['A post on the topic ->Post'],     // Creates a Post
  },
  Post: {
    title: 'string',
    content: 'Write a 500-word blog post',     // AI generates ~500 words
  }
})

// This single call generates:
// - 1 Blog (no call, because it has no field with a prompt)
// - 1 Topic (1 generation call)
// - 1 Post (1 generation call, ~500 words)
// Total: 2 AI generation calls
const blog = await db.Blog.create(
  { title: 'My Tech Blog' },
  { cascade: true, maxDepth: 3 }
)
```

**Cost Control Strategies:**

```typescript
import { configureAIGeneration } from 'ai-database'

const data = { title: 'My Tech Blog' }

// 1. Limit cascade depth to control entity count
await db.Blog.create(data, { cascade: true, maxDepth: 1 })  // Only creates immediate children

// 2. Filter which types cascade
await db.Blog.create(data, {
  cascade: true,
  cascadeTypes: ['Topic']  // Only cascade to Topic, not Post
})

// 3. Track costs with onGenerate callback
let totalTokens = 0
configureAIGeneration({
  model: 'sonnet',
  onGenerate: (details) => {
    if (details.result) {
      // Estimate tokens (actual count depends on provider)
      const inputTokens = details.prompt.length / 4
      const outputTokens = JSON.stringify(details.result).length / 4
      totalTokens += inputTokens + outputTokens
      console.log(`Running total: ~${totalTokens} tokens`)
    }
  }
})

// 4. Preview a draft, which stores nothing
const draft = await db.Blog.draft({ title: 'Test' })
// Then create the topics of the draft, and the blog
const { topics } = await db.Blog.resolve(draft)
await db.Blog.create({ title: 'Test', topics })
```

#### Embedding Costs

These are calls to a model only with `useAiFunctions` or `embeddingProvider`.

| Operation | Embedding Calls | Notes |
|-----------|-----------------|-------|
| `create()` | 1 per entity | Embeds text fields on creation |
| `update()` | 1 if text changed | Re-embeds when text fields update |
| `semanticSearch()` | 1 for query | Embeds query string |
| `hybridSearch()` | 1 for query | Embeds query string |
| `~>` or `<~` resolution | 1 per hint | Embeds the hint text for matching |

---

### Rate Limiting Best Practices

ai-database provides built-in concurrency control to prevent API rate limit errors:

#### Using forEach with Concurrency

```typescript
const { db } = DB({ Lead: { name: 'string', analysis: 'string' } } as const)

// Process entities with controlled concurrency
const result = await db.Lead.forEach(async (lead) => {
  const analysis = await generateAnalysis(lead)
  await db.Lead.update(lead.$id, { analysis })
}, {
  concurrency: 10,         // Max 10 parallel operations
  maxRetries: 3,           // Retry failed items up to 3 times
  retryDelay: (attempt) => 1000 * Math.pow(2, attempt),  // Exponential backoff

  // Handle rate limit errors specifically
  onError: (error, lead) => {
    if (error.message.includes('rate_limit') || error.message.includes('429')) {
      return 'retry'       // Retry with exponential backoff
    }
    return 'continue'      // Skip this item and continue
  },

  onProgress: (progress) => {
    console.log(`${progress.completed}/${progress.total} (${progress.failed} failed)`)
  }
})
```

#### Provider-Level Concurrency

```typescript
import { createMemoryProvider } from 'ai-database'

// Configure concurrency at the provider level
const provider = createMemoryProvider({
  concurrency: 10,  // Limit on parallel operations, and on the parallel handlers of one event
})
```

#### Execution Queue for Batch Operations

To collect work and do it later, make it with the priority `batch`. It needs a store:

```typescript
import { createMemoryProvider, DurablePromise, ExecutionQueue } from 'ai-database'

const provider = createMemoryProvider()

const queue = new ExecutionQueue({
  batchWindow: 60_000, // Starts the batch after a minute
  concurrency: { standard: 20 }, // Work of a batch that runs at the same time
})

// The work waits for the batch
const lead = new DurablePromise({
  method: 'lead.create',
  priority: 'batch',
  provider,
  executor: () => db.Lead.create({ name: 'Important Lead', analysis: '' }),
})

await queue.flush() // Or start it now. Returns when the work is done
console.log(await lead)
```

- **Work that waits for another batch promise** keeps its place. If such work takes all places, it waits forever. Name the other promise in `dependsOn` instead, because that wait takes no place.
- **End of the process:** on SIGINT or SIGTERM the queue first does the work of the batch, and waits for batches that run already, without a time limit. A second signal ends the process at once. With `flushOnExit: false` the queue does not handle signals.

#### Rate Limit Patterns by Provider

| Provider | Rate Limits | Recommended Concurrency |
|----------|-------------|------------------------|
| **OpenAI** | 60-10000 RPM (varies by tier) | 5-50 |
| **Anthropic** | 60-4000 RPM (varies by tier) | 5-40 |

**Recommended Configuration by Use Case:**

```typescript
const fn = async (lead: { name: string }) => console.log(lead.name)

// Development/Testing - Low concurrency, fail fast
configureAIGeneration({ model: 'sonnet', enabled: true })
await db.Lead.forEach(fn, { concurrency: 2, maxRetries: 1 })

// Production - Moderate concurrency with retries
await db.Lead.forEach(fn, {
  concurrency: 10,
  maxRetries: 3,
  retryDelay: attempt => 1000 * Math.pow(2, attempt)
})

// Batch Processing - Low concurrency, high retry tolerance
await db.Lead.forEach(fn, {
  concurrency: 5,
  maxRetries: 5,
  retryDelay: attempt => 2000 * Math.pow(2, attempt),
  timeout: 60000,  // 60 second timeout per item
  persist: 'batch_job_123',  // Save checkpoints for resume
})
```

---

### Disabling AI Generation

For testing or when you want placeholder values instead of AI generation:

```typescript
import { configureAIGeneration } from 'ai-database'

// Disable AI globally - uses deterministic placeholder values
configureAIGeneration({ enabled: false })

// Or per-DB instance
const { db } = DB(schema, {
  aiGeneration: { enabled: false }
})
```

When AI is disabled:
- Generated fields hold deterministic placeholder text, and `$placeholderFields` on the record lists them
- Fuzzy operators (`~>`, `<~`) search as before: by meaning, or for an equal name if the provider has no semantic search. A search by meaning can call an embedding model
- No model is asked to generate anything
- Tests run faster and don't require API keys

This is the only way to get placeholder values. With generation on, a missing model or a failed call
rejects.

---

## Related

- [ai-functions](https://github.com/ai-primitives/ai-primitives/tree/main/packages/ai-functions) - AI-powered functions
- [ai-workflows](https://github.com/ai-primitives/ai-primitives/tree/main/packages/ai-workflows) - Event-driven workflows
- [@mdxdb/fs](https://github.com/ai-primitives/mdx.org.ai/tree/main/packages/@mdxdb/fs) - Filesystem adapter
