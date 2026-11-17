# Find-or-create with a judge

A shared vocabulary (nouns, verbs, vendors, units) grows by proposals: a product's page names a thing, and the thing is either already in the vocabulary, new, or uncertain. `ai-database` decides each proposal with evidence, cheapest first, and records why. Nothing is minted on uncertainty: an uncertain proposal goes to a queue, which is the main output of a run, not an error log.

## The opinions

1. **Identity is declared, not inferred.** A type's `$key` is its identity in every store: a unique index on (type, key), so finding by key never scans and a second record with the same key is the first one.
2. **The generic layout stays; declarations become indexes.** One table of things and one of relationships, as before. `$key` and `$index` turn into a key column and expression indexes, and relationships are indexed from both ends. The benchmark's failures were all filters on unindexed data fields; a typed table per type was not needed to fix them (see the branch notes for the measurements).
3. **A name is evidence, not a decision.** An exact key links only when the definitions agree; a name match can go to the judge as candidate 1. Vocabulary names are homonyms ("Zone", "Container", "Card").
4. **The judge chooses; the gate decides.** A cheap typed judge picks among the top candidates or none, with a probability. The gate applies floors per type and escalates anything under them.
5. **A closed list is a different question.** "Which of these covers it?" is not "which of these is the same thing?". A coarse verb list asks the first; every unplaced verb is narrower than the verb that covers it.
6. **Every decision is a record you can rerun.** Its id is the proposal's identity, so a rerun finds it, reuses it while nothing it rests on changed, and says why when something did.
7. **A person outranks the judge.** A review decision is input with an author, not an edit to an output.

## Keys and stores

```ts
const { db } = DB({
  Noun: { $key: 'id', $index: ['gateStatus'], id: 'string', name: 'string', definition: 'string' },
  Product: { $key: ['vendor', 'slug'], $index: ['kind'], vendor: '<-Vendor', slug: 'string' },
}, { provider })
```

| Store | Factory | Keys and indexes |
|---|---|---|
| Postgres | `createPostgresProvider({ executor })` | `key` column, unique (ns, type, key); expression index per `$index` field; actions on (ns, subject, verb) and (ns, object, verb). `migratePostgresSchema` keys an existing database and reports keys minted twice |
| D1 | `createD1Provider(env.DB)` | the SQLite store below |
| Durable Object | `createDurableObjectSqliteProvider(ctx.storage)` | the SQLite store: `_data.key` unique with type; `json_extract` expression index per field; `_rels` by (to_id, relation). Same tables as `DatabaseDO`. `migrateSqliteSchema` keys an existing one |
| Memory, TSV | `createMemoryProvider`, `createTsvProvider` | keyed ids; no indexes. The TSV store cannot re-point (merge) yet |

`provider.findByKey(type, { vendor, slug })` is one index probe. `list(type, { where })` runs scalar equality in SQL. ClickHouse is not covered.

## The gate

```ts
const adjudicator = createAdjudicator({ provider, judge, ...settings })
const decision = await adjudicator.resolve({ noun, name, id?, definition?, context?, source? })
// decision.outcome: 'found' | 'created' | 'escalated'
```

For each proposal: a review override if there is one; then exact key, name (case and plural folded) and aliases; then the top k by retrieval; then the judge; then the floors.

| Setting | Default | What it does |
|---|---|---|
| `nouns[Type].mode` | `match` | `choice`: a closed choice among every option, no retrieval |
| `nouns[Type].choice` | | `options` (a list, a function of the proposal, `'retrieved'` for its k nearest, default: the type's pool), `relations` (a directed choice), `none: 'escalate' \| 'create'`, `instructions`, `noneLabel` |
| `proposal.choice` | | this proposal's own options and question; it is then a closed choice whatever the type's mode |
| `allow` | | `(proposal, candidateId) => boolean`: what a proposal may meet, applied before the nearest k are taken, on every path |
| `minProbability` (per type) | 0.5 | a verdict under it escalates. The audit's operating rule is 0.8 |
| `keyMatch` | `compare` | an exact key links when definitions agree, else goes to the judge; `judge`, `link` |
| `nameMatch` (per type) | `link` | `judge`: a name or alias match is candidate 1 for the judge |
| `k` | 10 | candidates shown |
| `overrides` | | review decisions (`overridesFrom(rows)`) that outrank the judge |
| `retrieve`, `describe` | `subjectText`, `describeRecord` | text carries definition, usage context and aliases. `vectorRetriever({ pool, query })` retrieves over vectors held outside the provider |
| `thresholds` | null | similarity auto-link band; null means the judge decides every non-exact case |

`runOrdered(adjudicator, proposals, { order, joinPool })` decides a list in a stable order, each against the pool the earlier decisions left; `joinPool: 'created+escalated'` lets a queued proposal be met by later duplicates, marked not yet accepted. A rerun reuses every unchanged decision, so a killed run resumes without paying twice.

`adjudicator.resolveMany(proposals, { concurrency })` decides a list side by side against a closed pool: nothing is created, a proposal with the identity of an earlier one shares its decision, one that throws is returned as not decided and the rest still run, and judge calls in flight are held against `maxUsd` together.

A directed choice asks which relation holds between two things, and which way. `choice.relations: [{ id, means: (a, b) => string }]` offers each relation as `A_rel_B` and `B_rel_A` (a `symmetric` one once); the decision records `relation` and `direction`. The options of a closed choice given as a list are not records and need not be in the store.

A decision record (`Decision`, a TSV row with the TSV store) keeps the candidates and scores, the judge's verdict, every option's probability and the runner-up, what retrieved the candidates, model and step version, who decided, what an override replaced, and `staleBecause` when it was recomputed. A found or created decision stands while the proposal's definition and context, the step version and the judge are unchanged; an escalation is re-judged when its candidates change.

After review: `mergeRecords(provider, { type, from, into, decidedBy })` re-points every relationship atomically in the store, records the alias and logs the merge; `undoMerge` reverses it from the log. `recordReview` writes the review's verdict onto the decision, `reliabilityTable` bins decisions by stated probability per judge and type, and `floorFor` reads the floor for a target error rate.

A bulk extract step runs on `createStepRunner(graph, { log, ledger, concurrency })` (or `runStep` with `onError: 'continue'`): calls side by side, each one's worst case held against the ceiling while it is in flight, an outcome per object (done, failed, deferred because not cached or over the ceiling), an early stop when the first calls all fail or most recent ones do, and an offline stand-in per step. The log is a port: pass `key` to resume from answers cached under other keys.

Every model call (embedding, judge, `generateObject`) can charge one spend ledger with a ceiling and a replay mode (`createSpendLedger` from `ai-functions`; `withJudgeLedger`, `withEmbeddingCache({ ledger })`). A refused call escalates; nothing is half-paid.

## Example: the directory's noun and verb gates

APIs.Directory restates every API product in one vocabulary. Each product's rows propose nouns (the thing acted on) and verbs (what is done to it). Nouns are found or created against the pool; verbs are placed on a closed list of 50.

```ts
import { Database } from 'bun:sqlite'
import {
  createAdjudicator, runOrdered, overridesFrom, mergeRecords,
  createSqliteProvider, createSyncSqliteExecutor,
} from 'ai-database'
import { createSpendLedger } from 'ai-functions'
import { createGeminiDecisionsJudge } from 'ai-providers/gemini'
import { withJudgeLedger } from 'ai-providers/judge'
import { JsonlResponseCache } from 'ai-providers/ledger'

// The pool, the rows that reference it, and the Decision and Merge logs, in one SQLite file.
const provider = createSqliteProvider({ executor: createSyncSqliteExecutor(new Database('vocabulary.db')) })
await provider.declareIndexes([{ type: 'Noun', key: ['id'], index: ['gateStatus'] }])
const ledger = createSpendLedger({ maxUsd: 2 })                        // replay: true for a free dry rerun
const judge = withJudgeLedger(createGeminiDecisionsJudge({ mode: 'choice' }), {
  ledger,
  cache: new JsonlResponseCache('cache/judge.jsonl'),
})

const adjudicator = createAdjudicator({
  provider,
  judge,
  stepVersion: 'reconcile-gate-2',
  nouns: {
    // Cheap typed judge, top ten plus none, automatic at 0.8, names go to the judge.
    Noun: { minProbability: 0.8, nameMatch: 'judge' },
    // Verbs are a closed choice; "none" always goes to a person.
    Verb: {
      mode: 'choice',
      minProbability: 0.8,
      choice: {
        options: verbs.map((v) => ({ id: v.id, definition: v.meaning, covers: v.alsoRecordedAs })),
        none: 'escalate',
        noneLabel: 'No verb on the list covers this operation without changing its meaning.',
      },
    },
  },
  // The review's curated decisions (curated/noun-decisions.tsv) outrank the judge.
  overrides: overridesFrom(curated.map((d) => ({
    noun: 'Noun', name: d.noun, decision: d.decision, target: d.target, rule: d.rule, reason: d.reason, by: 'review',
  }))),
})

// Most-used nouns first, so common nouns anchor the vocabulary; queued ones join the pool.
const nouns = await runOrdered(adjudicator, nounProposals, {
  order: (p) => -usesOf(p),
  joinPool: 'created+escalated',
})
const verbsPlaced = await runOrdered(adjudicator, verbProposals)

// A later reconcile row "Lead is Contact": one call, reversible from the Merge log.
await mergeRecords(provider, { type: 'Noun', from: 'Lead', into: 'Contact', decidedBy: 'owner' })

console.log(ledger.formatReport())
```

A noun proposal carries its own context, because retrieval was good only when the text held definition, context and aliases:

```ts
{ noun: 'Noun', id: 'BankOnFile', name: 'Bank on file', source: 'noun:BankOnFile',
  definition: 'A payer bank account authorised for repeated debits',
  context: { products: 'TrueLayer Payments', verbs: 'create, get', keys: 'mandateId' } }
```
