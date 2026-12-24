# From 2.4.0 to this release

This guide is for you if you use version 2.4.0 of these packages from npm, version 1.1.0 of `digital-objects` or version 0.1.0 of `autonomous-startups`, which have their own version numbers.
It has the steps in order: before the update, deploying, after the update, and what to search your code for.
Each step names the packages that it concerns. The changelog of each package has the details.

Update all packages from this repository at the same time.

## Which steps concern you

| You use                            | Steps                                                                                                                                                                                                                                                                         | Search your code                              |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `ai-functions`                     | [1](#step-1-node-22-and-the-sandbox), [12](#step-12-costs-and-limits), [Keys](#keys-to-replace)                                                                                                                                                                               | [ai-functions](#ai-functions)                 |
| `ai-providers`                     | [Keys to replace](#keys-to-replace)                                                                                                                                                                                                                                           | [ai-providers](#ai-providers)                 |
| `ai-evaluate`                      | [1](#step-1-node-22-and-the-sandbox), [Keys](#keys-to-replace)                                                                                                                                                                                                                | [ai-evaluate](#ai-evaluate)                   |
| `ai-database`                      | [3](#step-3-your-own-implementations), [4](#step-4-variables-and-bindings-of-the-workers-that-you-deploy), [6](#step-6-several-customers-in-one-process), [7](#step-7-servers-first-then-clients), [11](#step-11-damaged-references), [13](#step-13-embeddings-of-databasedo) | [ai-database](#ai-database)                   |
| `digital-objects`                  | [3](#step-3-your-own-implementations), [4](#step-4-variables-and-bindings-of-the-workers-that-you-deploy), [6](#step-6-several-customers-in-one-process), [7](#step-7-servers-first-then-clients) to [9](#step-9-the-write-ahead-log)                                         | [digital-objects](#digital-objects)           |
| `ai-workflows`                     | [4](#step-4-variables-and-bindings-of-the-workers-that-you-deploy), [12](#step-12-costs-and-limits)                                                                                                                                                                           | [ai-workflows](#ai-workflows-and-ai-props)    |
| `ai-props`                         | [12](#step-12-costs-and-limits)                                                                                                                                                                                                                                               | [ai-props](#ai-workflows-and-ai-props)        |
| `digital-tasks`                    | [4](#step-4-variables-and-bindings-of-the-workers-that-you-deploy), [7](#step-7-servers-first-then-clients), [12](#step-12-costs-and-limits)                                                                                                                                  | [digital-tasks](#digital-tasks)               |
| `digital-workers`                  | [3](#step-3-your-own-implementations) to [6](#step-6-several-customers-in-one-process), [10](#step-10-requests-that-are-still-open), [12](#step-12-costs-and-limits)                                                                                                          | [digital-workers](#digital-workers)           |
| `human-in-the-loop`                | [3](#step-3-your-own-implementations) to [5](#step-5-approvals), [10](#step-10-requests-that-are-still-open)                                                                                                                                                                  | [human-in-the-loop](#human-in-the-loop)       |
| `autonomous-agents`                | [4](#step-4-variables-and-bindings-of-the-workers-that-you-deploy), [12](#step-12-costs-and-limits)                                                                                                                                                                           | [autonomous-agents](#autonomous-agents)       |
| `autonomous-startups`              | nothing                                                                                                                                                                                                                                                                       | [autonomous-startups](#autonomous-startups)   |
| `digital-products`                 | [4](#step-4-variables-and-bindings-of-the-workers-that-you-deploy)                                                                                                                                                                                                            | [digital-products](#digital-products)         |
| `business-as-code`                 | [2](#step-2-workflow-conditions)                                                                                                                                                                                                                                              | [business-as-code](#business-as-code)         |
| `services-as-software`             | [12](#step-12-costs-and-limits)                                                                                                                                                                                                                                               | [services-as-software](#services-as-software) |
| `digital-tools`                    | none                                                                                                                                                                                                                                                                          | [digital-tools](#digital-tools)               |
| `ai-experiments`                   | none                                                                                                                                                                                                                                                                          | [ai-experiments](#ai-experiments)             |
| `@org.ai/types`, `language-models` | none                                                                                                                                                                                                                                                                          | [Types and model data](#types-and-model-data) |

`ai-primitives` installs most of these packages. Follow the rows of those that you use through it.
Steps 4 and 7 concern you only if you deploy a Worker or Durable Object from these packages.

## Before the update

### Step 1: Node 22 and the sandbox

For `ai-evaluate`, and `ai-functions` if you run generated code.

`ai-evaluate` has a new major version. Follow its [migration guide](./packages/ai-evaluate/MIGRATION.md). In short:

- Use Node 22 or later. In Node, `ai-functions` also needs this to run generated code.
- In your Wrangler configuration, rename the `worker_loaders` binding `LOADER` to `loader`, and the service binding `TEST` to `test`.
- If you pass a list to `fetch`, or use `outboundRpc`, add `export { OutboundGateway } from 'ai-evaluate/worker'` to your Worker and set `compatibility_date` to `2025-11-17` or later.
- If your Worker uses `createReplSession()`, it also needs `SandboxHost`, with a Durable Object binding and a migration.
- `env` takes only strings. Put other values in `bindings`.
- Each call gets a new isolate. If your code needs the state of an earlier call, pass `isolation: 'cached'`.

### Step 2: Workflow conditions

For `business-as-code`.

Check the conditions that you pass to `evaluateCondition()`. **Some that never fired may start to**: those that begin with a path, such as `customer.plan === "pro"`, and those with braces, such as `{{customer.plan}} == "pro"`.
Arithmetic, function calls, brackets such as `items[0]`, and an empty condition now throw a `SyntaxError`.

### Step 3: Your own implementations

For `digital-objects`, `ai-database`, `digital-workers`, `human-in-the-loop`.

Skip this step if you only use the classes of the packages.

| Package             | If you implement                         | Add                                                                                                                                                                                                     |
| ------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `digital-objects`   | `DigitalObjectsAPI`                      | `put()`, `exportPage()`, `getNoun()`, `getVerb()`, `listNouns()`, `listVerbs()` and `deleteAction()`                                                                                                    |
| `digital-objects`   | a bucket for the WAL                     | `list()`                                                                                                                                                                                                |
| `ai-database`       | `ClickHouseHttpFetcher`                  | Send each entry of the new third argument, `params`, as the URL parameter `param_<name>`                                                                                                                |
| `ai-database`       | `PgExecutor`                             | Return the rows of `INSERT ... RETURNING`                                                                                                                                                               |
| `ai-database`       | `recordAction()` without `commitBatch()` | **Next:** Store the `id` that `generateCascade()` gives for a relation, and throw an error with "already exists" if you have that `id`. Otherwise a cascade that runs again records its relations twice |
| `ai-database`       | a provider                               | Store each record under the id that it is given                                                                                                                                                         |
| `digital-workers`   | `HumanRequestStore`                      | `updatePending()`, if several processes share the store. Raise `storeTimeoutMs` if a call can take longer than 30 seconds                                                                               |
| `human-in-the-loop` | `HumanStore`                             | Set `completedAt` with each decision, and refuse a decision after the deadline                                                                                                                          |
| `human-in-the-loop` | `LifecycleStore`                         | `claim()`                                                                                                                                                                                               |

### Step 4: Variables and bindings of the Workers that you deploy

Each Worker now serves only the data that its configuration names. Until you set the variable, it refuses every call.

**One namespace.** Set the variable to the name that your callers use, or to `default` if they send none. No data moves.

| Package           | Worker                                      | Variable             |
| ----------------- | ------------------------------------------- | -------------------- |
| `digital-objects` | the handler of `NS`, `DigitalObjectsWorker` | `NS_NAMESPACE`       |
| `ai-database`     | `DatabaseService`                           | `DATABASE_NAMESPACE` |

`NS` needs `new_sqlite_classes` in its migration. If yours has `new_classes`, `NS` never stored anything. See the note in the [changelog](./packages/digital-objects/CHANGELOG.md) before you change it.

**One scope.** Set the variable, bind the class, export it from your Worker and add a migration with `new_sqlite_classes`:

| Package             | Variable             | Binding                 | Class                                      |
| ------------------- | -------------------- | ----------------------- | ------------------------------------------ |
| `ai-workflows`      | `WORKFLOW_SCOPE`     | `WORKFLOW_STATE`        | `WorkflowStateDO`                          |
| `autonomous-agents` | `AGENT_SCOPE`        | `AGENT_STATE`           | `AgentStateDO`                             |
| `digital-workers`   | `WORKER_SCOPE`       | `WORKER_STATE`          | `WorkerStateDO`                            |
| `digital-products`  | `PRODUCT_SCOPE`      | `PRODUCT_CATALOG`       | `ProductCatalogDO`                         |
| `human-in-the-loop` | `HUMAN_REVIEW_SCOPE` | `HUMAN_REVIEW_STATE`    | `HumanReviewStateDO`                       |
| `digital-tasks`     | `TASK_SCOPE`         | `TASK_STATE`, as before | `TaskStateDO`, as before: no new migration |

For example, for `ai-workflows`:

```ts
export { WorkflowService as default, WorkflowStateDO } from 'ai-workflows/worker'
```

```jsonc
// wrangler.jsonc
"durable_objects": { "bindings": [{ "name": "WORKFLOW_STATE", "class_name": "WorkflowStateDO" }] },
// If your Worker has migrations already, add this one after them, with a new tag
"migrations": [{ "tag": "v1", "new_sqlite_classes": ["WorkflowStateDO"] }],
"vars": {
  "WORKFLOW_SCOPE": { "tenant": "acme", "env": "live", "ns": "shop", "branch": "main", "variant": "control" }
}
```

- **What was only in memory is gone after the deployment**, as after every restart before: workflows, agents, workers, messages, products and reviews. From now on it is stored.
- **`digital-tasks`: tasks that exist.** Set `TASK_GLOBAL_SCOPE` too. With one tenant, give it the same value as `TASK_SCOPE`, and no data moves. With several tenants, follow the [README](./packages/digital-tasks/README.md#upgrading-a-deployment-that-has-tasks).
- **Several tenants or namespaces.** Identify each caller in your own Worker, and give each one a grant, `{ namespace, authorize }` or `{ scope, authorize }`. Never take the namespace or scope from the request. The README of each package has an example.
- **Calls over a service binding.** Use `env.SERVICE.open()`. `env.SERVICE.connect()` does not work there.

### Step 5: Approvals

For `digital-workers`, `human-in-the-loop`.

- **Email replies** decide nothing until you pass `verifiedDomain` to `handleWebhook()`. Set it to the domain in From, and only when your mail provider reports that the message passed DMARC.
- **Approvals in a Slack channel, or by email to a group address**, need `responders`: the Slack user IDs or email addresses of those who may decide.
- **Slack clicks:** pass them to `handleSlackWebhook()`, which checks the signature and who clicked.
- **`approve()` and `ask()`** return before the person answers. Look at `pending` first:

  ```ts
  const result = await approve('Deploy to production', manager, { via: 'slack' })
  if (result.pending) {
    // Nobody has decided. `approved` is false, but this is not a refusal.
  } else if (result.approved) {
    await deploy()
  }
  ```

  If `result.pending.sent` is `false`, the request reached nobody, and `reason` says why. Do not wait for an answer.

- **`byDefault: true`** means that nobody decided and the answer is your default. Check it where only the decision of a person counts.
- **`human-in-the-loop`:** pass `{ respondedBy }` as the third argument of `completeRequest()` and `rejectRequest()`. Without it, somebody who was asked before an escalation can still answer.
- **`FallbackChain.executeWithFallback()`** needs your function `ask`, which asks the person and returns the answer.

### Step 6: Several customers in one process

For `digital-workers`, `ai-database`, `digital-objects`.

**`digital-workers`:** pass `transports` with every call, such as `notify(target, message, { transports })`. Without it nothing fails, but **messages can go out through the Slack or email account of another customer**. The [README](./packages/digital-workers/README.md#transports-for-several-customers) shows how to make a set for each customer.

**`ai-database` and `digital-objects`:** `setProvider()` sets one store for the whole process, and the last call wins. If you call it for each request, or in the constructor of a Durable Object, **records can go to the store of another customer**. Earlier versions did this too, and the README of `ai-database` showed it. Pass the store instead, and check what is stored:

```ts
const { db } = DB(schema, { provider }) // ai-database
const Deal = Noun('Deal', { title: 'string' }, { provider }) // digital-objects, one for each customer
```

`setProviderFactory()` of `digital-objects` does not separate customers either.

**`withContext()` of `ai-database`:** earlier versions mixed up calls that overlap, and could save the action of a `DurablePromise` in the store of another call. The release after 2.6.0 keeps them apart. If you used it for several customers, check the stored actions. Without AsyncLocalStorage, which means in browsers and in Workers without the flag `nodejs_compat` or `nodejs_als`, a `withContext()` that overlaps another one now rejects. In such a runtime two cases still get the wrong settings, without an error. While exactly one `withContext()` runs, code of another call outside every `withContext()` gets its store and settings. So does code that a call which has ended left running. Give `provider`, `actor` and `priority` to each `DurablePromise` there.

## Deploying

### Step 7: Servers first, then clients

For `digital-objects`, `ai-database`, `digital-tasks`.

This also concerns `ai-functions` and `ai-workflows` if they store their data in `NS`.

First go through [Search your code](#search-your-code), because many calls now throw. Then deploy in this order:

1. **The Workers that host `NS`, `DigitalObjectsWorker` and `DatabaseDO`.** With an older server, a new client fails or can leave out matches without an error.
2. **The Workers that replay or compact the WAL** of `digital-objects`, before those that write to it. An older version skips the new entries when it replays, and `compactWAL()` of an older version can delete entries that no snapshot holds.
3. **All clients, soon after.** An old client of the new `DigitalObjectsWorker` gets a `ConflictError` where `create()` or an import replaced a thing before.

- **`digital-tasks`:** stop what creates tasks, deploy to 100% at once and go on when no old instance is left. A task that the old version stores during a gradual deployment can stay hidden.
- **To go back with `DatabaseDO`,** use the reverse order: first the clients, then the Worker with `DatabaseDO`.
- **Do not go back with a Worker that replays or compacts the WAL** once `deleteAction` or `unrelate` entries are in it. The older version brings the deleted actions back without an error.
- **Lists that somebody reads in pages with `orderBy` and `offset`:** start again after the deployment, because the order has changed.

## After the update

### Keys to replace

For `ai-providers`, `ai-functions` and `ai-evaluate`, if others could choose the name of the model in your app, or the code that `ai-evaluate` runs.

Before version 2.6.0, and 3.1.0 of `ai-evaluate`, such a name could send a key to another address. Update first, then replace these keys:

- the token of your gateway, `AI_GATEWAY_TOKEN` or `aiGatewayToken`
- `CLOUDFLARE_API_TOKEN`, if you use models of Cloudflare with `ai-providers`
- the key of Google, if you use models of Google

### Step 8: New verbs, backups and snapshots

For `digital-objects`.

**Backups that you made with `digital-objects` 1.1.0 or earlier can be incomplete**: they hold only the first 100 things of each noun and the first 100 actions. When servers and clients are updated:

1. Define your verbs again if they have a `frame`, a `source` or the `canonical` flag. `NS` did not store these.
2. Make new backups with `exportJSONL()` or `exportToR2()`, and a new snapshot with `createSnapshot()`. Keep the old ones until you have checked the new ones.

### Step 9: The write-ahead log

For `digital-objects`, if you call `appendWAL()`.

- Add the ID of the action to each `perform` entry. Without it, a replay can perform the action twice.
- Log each `deleteAction()` and `unrelate()`. Without the entry, a replay brings the action back.

```ts
const { id, verb, subject, object, data } = await provider.perform('like', 'user1', 'post1')
await appendWAL(r2, namespace, {
  type: 'perform',
  id,
  verb,
  subject,
  object,
  data,
  timestamp: Date.now(),
})

await provider.deleteAction(id)
await appendWAL(r2, namespace, {
  type: 'deleteAction',
  id,
  verb,
  subject,
  object,
  data,
  timestamp: Date.now(),
})
```

For `unrelate()`, the entry is `{ type: 'unrelate', subject, verb, object, timestamp }`.
`compactWAL()` deletes nothing until there is a snapshot from this release.

### Step 10: Requests that are still open

For `digital-workers`, `human-in-the-loop`.

- **`digital-workers`:** send approvals again that went to a Slack channel without `responders`. Nobody can decide them now.
- **`human-in-the-loop`:** escalate requests with a `timeout` again if they were escalated before the update. Their time runs from their creation and has usually passed.

### Step 11: Damaged references

For `ai-database`.

If your code saved a copy of a record, such as `db.Job.update(id, { ...job, title: 'New' })`, version 2.4.0 stored `{}` in place of the ids of its references. This release saves such copies correctly, but does not repair what is stored. A damaged field reads as `null`. A damaged list is empty, or throws a `ValidationError` when you await it.

Repair the records soon after the update.

**1. Find them.** `schema` is your schema, and `provider` is the one that you pass to `setProvider()`:

```ts
import { parseSchema } from 'ai-database'

for (const [type, { fields }] of parseSchema(schema).entities) {
  for (const record of await provider.list(type)) {
    for (const [name, field] of fields) {
      if (!field.isRelation || field.operator === '<-') continue
      const values = [record[name]].flat()
      if (!values.some((value) => value && typeof value === 'object')) continue

      const id = record.$id as string
      const ids = (rows: unknown[]) =>
        rows.map((row) => (row as { $id?: string } | null)?.$id ?? row)
      const related = await provider.related(type, id, name)
      console.log(type, id, name, { stored: ids(values), related: ids(related) })
    }
  }
}
```

**2. Get the ids.**

- **`stored`** has the id if your code saved a whole record, such as `await job.team`, in place of the reference. `{}` means that the id is lost there.
- **`related`** has the ids as they were when the record was created. It works for `~>` fields and for `->` lists. For a `~>` field with several types, such as `~>Person|Robot`, it can be empty.

If both have no id, or the reference changed after the record was created, look in:

- **`DatabaseDO`:** `GET /events?event=Job.updated&object=Job/<id>&order=asc` lists the updates, the oldest first. Take the **first** one that has `{}` for the field in `data`: its `previousData` has the ids. In later ones, `previousData` can have `{}` too.
- **Other providers that keep events:** the `<Type>.created` event of the record.
- **A backup.**

**3. Repair them** with the ids. A list needs all of them, and a field that never had one gets `undefined`:

```ts
await db.Job.update('job1', { team: 'team1', tags: ['tag1', 'tag2'] })
```

Then run the script again. It prints nothing when all is repaired.

Do this before code runs that saves copies of these records. With `DB()`, such a copy is saved and the damage stays. With `createEntityOperations()`, it is refused if a list is damaged.

### Step 12: Costs and limits

For the packages below.

- **`ai-functions`: budgets.** `maxCost` now uses the real price of nearly every model. Many counted $1 and $3 per million tokens before, so a budget can stop earlier or later. Set `customPricing` for a price of your own.
- **`ai-functions`, `ai-providers`: a prompt from a cache.** With Anthropic and Bedrock, `usage.inputTokens` now has the tokens that the provider read from its cache or wrote to it. A budget counts them, so one that was enough can stop a run. If you add `cachedInputTokens` or `cacheCreationInputTokens` to `inputTokens` yourself, remove that.
- **`ai-functions`: `maxSteps`** now has an effect, so there can be more model calls. Use `totalUsage` for costs, because `usage` has only the last call.
- **`ai-workflows`, `ai-props`: retries of a cascade.** A tier that fails is now called once. If it should be tried again, set the number:

  ```ts
  tierConfig: {
    generative: { retries: { limit: 5, delay: 10_000, backoff: 'exponential' } },
  }
  ```

- **`ai-workflows`:** `tierConfig.<tier>.timeout` of a cascade was ignored and now applies.
- **`services-as-software`:** the costs in `cost-incurred` events change, because they use real prices and count every model call of an `Agentic` step.
- **`digital-workers`, `digital-tasks`, `autonomous-agents` on Workers AI:** the services use another model, because Cloudflare stopped the old one. Its output costs 2.7 times as much. `WORKERS_AI_MODEL` chooses another.

### Step 13: Embeddings of `DatabaseDO`

For `ai-database`, if you use `DatabaseDO` with an `AI` binding. This comes in the release after 2.6.0.

When the model failed, version 2.4.0 stored made-up vectors as embeddings. The new release deletes them, and makes real ones at the first search of each type. With many records, that search can take minutes. If you chose another model with `POST /config/embeddings`, choose it again first: version 2.4.0 forgot it at each restart, and now it stays. Then make the embeddings before your users search, for each type:

```ts
await stub.fetch('https://do/embeddings/warmup', {
  method: 'POST',
  body: JSON.stringify({ type: 'Post' }),
})
```

The answer has `errors`, the number of records that still have no embedding. If it is not 0, look at the warning in the log and call it again: it goes on where it stopped. A text that the model could not embed is tried again after five minutes.

## Search your code

Many functions reported a success or an answer that did not exist. They now throw, or say so in the result.

Version 2.6.0 has the changes without a mark (`ai-evaluate` 3.1.0, `digital-objects` 1.2.0, `autonomous-startups` 0.3.0). Those with **Next** come in the release after it. The changelogs of the packages have the full list.

### ai-functions

| Search for                                                                           | Now                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model` of a batch of Google or Bedrock                                              | It throws for a name with `.` or `..` as a part, a control character, or one of `\`, `?`, `#` and `%`. See [the keys to replace](#keys-to-replace).                                                                                                                                                                                      |
| `maxTokens`                                                                          | It limits the answer, including the thinking of the model. An answer that is cut off throws `OutputLimitError`; `generateText()` and `streamText()` return it with a `finishReason`. Raise the number or leave it out.                                                                                                                   |
| `maxSteps`                                                                           | The model goes on after a tool call, up to that many calls.                                                                                                                                                                                                                                                                              |
| `read(`, `browse(`                                                                   | They throw. Fetch the page yourself and pass its text.                                                                                                                                                                                                                                                                                   |
| `ask`, `approve`, `review`                                                           | They only write the request and always return `pending: true`. `if (await approve(…))` is always true. For a real answer, use `digital-workers` or `human-in-the-loop`.                                                                                                                                                                  |
| `decide`                                                                             | It throws when the model chooses none of the options.                                                                                                                                                                                                                                                                                    |
| `.map(` and batches                                                                  | `.map()` throws when one request fails. The error has the other `results`. A batch result that is cut off has the status `failed`.                                                                                                                                                                                                       |
| `${…}` with a field of another answer                                                | It throws if the answer does not have the field.                                                                                                                                                                                                                                                                                         |
| `parseTemplate`, `withTemplate`                                                      | They throw for a promise. Await it first.                                                                                                                                                                                                                                                                                                |
| `getToolsForSDK`                                                                     | Its keys are names that providers accept, such as `web_search` for `web.search`.                                                                                                                                                                                                                                                         |
| `continueOnError: false`                                                             | It now ends the loop after a tool fails.                                                                                                                                                                                                                                                                                                 |
| `mode`, `stop`, `functions`                                                          | **Next:** Types only: `mode` is gone from the options of all functions, `configure()` and `withContext()`, and `stop` and `functions` from `AIGenerateOptions`. Remove them. They had no effect, and `mode: 'background'` ran the call as always.                                                                                        |
| `defineFunction(`, `define.code(`                                                    | **Next:** Types only: `(number)`, `(integer)` and `(boolean)` in a schema count for the handler, `call()` and the result. For a definition from a variable with a type of its own, give the types: `defineFunction<number, { amount: number }>(definition)`. A `defineFunction<…, any>` that was only there for the types can lose them. |
| `` (await ai`…`) as string ``                                                        | **Next:** It no longer compiles, because the value is an object. Use `write` for a text.                                                                                                                                                                                                                                                 |
| batches of Claude without `maxTokens`                                                | **Next:** The model can give up to its limit, such as 128,000 tokens, in place of 4096. Set `maxTokens` for a lower one.                                                                                                                                                                                                                 |
| `maxCost` with Claude or Nova in AWS GovCloud                                        | **Next:** The price is unknown now, so set it in `customPricing`. The budget counted the price of the US regions.                                                                                                                                                                                                                        |
| `${…}` with more than 1,000,000 values                                               | **Next:** It throws. The same object in many places counts each time.                                                                                                                                                                                                                                                                    |
| `withBudget(`, `withContext({ budget })`                                             | **Next:** `maxTokens` and `maxCost` count the calls inside and can throw `BudgetExceededError`. Before, they did nothing without `recordUsage()` or `budgetMiddleware()`.                                                                                                                                                                |
| `recordUsage(` inside `withBudget()`                                                 | **Next:** Remove it for calls of `ai-functions`, or they count twice. Keep it for embeddings and for calls of other libraries.                                                                                                                                                                                                           |
| tests that mock `ai-functions`                                                       | **Next:** For `ai-props`, `digital-workers` and `autonomous-agents`, mock `ai-functions/generate`. **Change this before you run them:** the old mock has no effect, so with a real key in the environment they call a model that costs money.                                                                                            |
| answers that a filter blocked or the model refused                                   | **Next:** They throw `BlockedAnswerError`, which has the `text` until then and the `reason`. They passed as answers. In a batch, the item has the status `failed`.                                                                                                                                                                       |
| `streamText(`, `streamObject(`, `.stream(`                                           | **Next:** A stream that breaks off, or closes before the model is done, throws `BrokenStreamError` with the `text` until then. It just ended before. `fullStream` still ends without an error: look at `finishReason`.                                                                                                                   |
| `toTextStreamResponse(`                                                              | **Next:** The body fails after the text that there is, if the answer was blocked or broke off. The status is as before.                                                                                                                                                                                                                  |
| `op_0`, `op_1`                                                                       | **Next:** `.map()` gives what the callback returns, with the answers in it. An answer without a field that the callback reads is a failed item.                                                                                                                                                                                          |
| `` lists`…` ``, `` research`…` ``                                                    | **Next:** They give the lists themselves, such as `{ pros, cons }`, and `{ summary, findings, sources }`. `data`, `categories` and `result` are gone. `lists` throws if the model gives no lists.                                                                                                                                        |
| `image(`, `video(`                                                                   | **Next:** They throw, because they returned text. Use those of `digital-workers`.                                                                                                                                                                                                                                                        |
| functions with `type: 'agentic'`                                                     | **Next:** They run the tool that the model asks for before they take a result, so there are more calls of the model and of your tools. Check `maxIterations`.                                                                                                                                                                            |
| `stopReason` of `AgenticLoop`                                                        | **Next:** New values: `'length'` for an answer that was cut off, and `'content_filter'` for one that was blocked or refused. Both were `'stop'`.                                                                                                                                                                                         |
| batches of OpenAI                                                                    | **Next:** One that expired or was cancelled resolves with the results that it has, so check the `status` of each. One that was refused rejects. It gave an empty list.                                                                                                                                                                   |
| `createBedrockBatchJob(`                                                             | **Next:** For models other than those of Claude, Nova, Titan, Llama and the first of Mistral, and for an ARN that does not tell the model, the output has the form of Converse: the text is in `modelOutput.output.message.content`.                                                                                                     |
| `cacheMiddleware(`, `embeddingCacheMiddleware(`, `GenerationCache`, `EmbeddingCache` | **Next:** The keys are new, so what a store has is not found again. The stores in memory of the two middlewares keep at most 1000 entries each. Set `maxEntries` for another limit.                                                                                                                                                      |
| `asTool(`, `convertArgsToJSONSchema(`                                                | **Next:** A Zod schema in `args` is converted, and a JSON Schema without a `type`, such as `{ anyOf: [...] }`, stays the same. Remove code that repaired the result. `{ type: 'The type', id: 'The ID' }` has the fields `type` and `id`.                                                                                                |
| lists of several texts in a schema or `args`: `['Price (number)', 'Tax (number)']`   | **Next:** It is a list of texts, no longer an object with the keys `0` and `1`. For values of their own, give them names: `{ price: 'Price (number)', tax: 'Tax (number)' }`.                                                                                                                                                            |

### ai-providers

| Search for                                                             | Now                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model(` and other calls with a model of Google, Bedrock or Cloudflare | They throw for a name with `.` or `..` as a part, a control character, or one of `\`, `?`, `#` and `%`. OpenAI, Anthropic and OpenRouter still take such names, such as `./models/llama` on a server of your own. See [the keys to replace](#keys-to-replace). |

### ai-evaluate

**Code in the sandbox can read the tokens in `sdk`,** `aiGatewayToken` and `token`. If you ran code of others or of a model with one of them, replace it. For such code leave the tokens out, or give one that can do nothing else and has a limit. See [what the code can read](./packages/ai-evaluate/README.md#what-the-code-can-read).

A `sandboxId` must not start with `ai-evaluate:door:`. Evaluations with a `facet` that share one and run at the same time need the same `module`, imports, `env`, `bindings` and `fetch` policy, or calls of the facet fail.

Except for `allowNetwork`, these calls are for code in the sandbox with `sdk`.

| Search for                                         | Now                                                                                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model` of `ai`                                    | It throws for the same names as [`ai-providers`](#ai-providers). See [the keys to replace](#keys-to-replace).                                                             |
| `sdk: true`                                        | `ai`, and `db.search({ semantic: true })`, throw without `sdk: { aiGatewayUrl }`. They made up answers.                                                                   |
| `aiGatewayUrl`                                     | It must be an http(s) URL. Otherwise the result has `success: false`. **Next:** A login in it gives the same error. It was left out of the request. Use `aiGatewayToken`. |
| `ai` and its methods                               | They throw when the gateway fails, or gives no usable answer or only a part of one. Catch this where you accepted an empty answer.                                        |
| `ai.classify(`                                     | It takes only a whole label, and throws when none or more than one fits. It no longer returns `confidence`.                                                               |
| `ai.extract(`                                      | It throws when the answer is not JSON, or has more than one block of JSON.                                                                                                |
| `db.generate(`, `generate: true`, `actor(…).send(` | They always throw.                                                                                                                                                        |
| `getDomainCheckCode`                               | It is gone. Use the `fetch` option.                                                                                                                                       |
| `allowNetwork`                                     | **Next:** `createReplSession()` and `quickEval()` throw unless it is a boolean. `0`, `null` and `'false'` left the network open.                                          |

### ai-database

| Search for                                                               | Now                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setProvider(`                                                           | One store for the whole process. With several, pass `provider` to `DB()`. See [step 6](#step-6-several-customers-in-one-process).                                                                                                                                                                                                                                                                  |
| `registerProvider(` of an `ExecutionQueue`                               | **Next:** It throws for `supportsBatch: true`, because these promises never got a result. Leave it out, and the queue does the work itself.                                                                                                                                                                                                                                                        |
| `withContext(`, `setDefaultContext(`                                     | **Next:** Calls that overlap no longer mix. `setDefaultContext()` no longer changes a running `withContext()`.                                                                                                                                                                                                                                                                                     |
| code that runs without a model                                           | `create()` and queries reject with `AIGenerationError`. They stored placeholder text. To keep that, call `configureAIGeneration({ enabled: false })`.                                                                                                                                                                                                                                              |
| `stopOnError`, `onError`                                                 | `stopOnError` is `true` by default.                                                                                                                                                                                                                                                                                                                                                                |
| `new DatabaseServiceCore(`                                               | It takes `{ namespace }`. Await `on()`, `clear()` and `setEmbeddingsConfig()`.                                                                                                                                                                                                                                                                                                                     |
| `createWorkerProvider(`, `createBasicWorkerProvider(`                    | They throw for a `namespace`. Pass it to `open()`.                                                                                                                                                                                                                                                                                                                                                 |
| `list(`, `search(`, `queryActions(`                                      | Without `limit` you get every match, on every provider. `limit: 0` gives none, and a negative one throws.                                                                                                                                                                                                                                                                                          |
| `create(` with an id, on Postgres or ClickHouse                          | It throws if the id exists. Use `upsert()`.                                                                                                                                                                                                                                                                                                                                                        |
| `update(` with `undefined`                                               | It removes the field. Use `null` to keep the field empty.                                                                                                                                                                                                                                                                                                                                          |
| `update(` with a record that a client sent back as JSON                  | It throws "has no id", also if the record has only `<-` fields or empty references, because they are `{}` in JSON. Pass only the fields that changed, or leave out the references.                                                                                                                                                                                                                 |
| `create(` with a copy of a record                                        | A reference that is empty in the original is left out, so `create()` fills it, as for every new record. A `~>` or a required `->` gets a record that exists or a new one. Without a model, this can fail. Check the references of the copy.                                                                                                                                                        |
| fields named `__proto__`, or `constructor` or `prototype` with an object | They are refused. Rename them.                                                                                                                                                                                                                                                                                                                                                                     |
| `orderBy`                                                                | Records without the field come last, or first with `desc`.                                                                                                                                                                                                                                                                                                                                         |
| `where` with `true` or `false`, on `DatabaseDO`                          | They no longer match `1` and `0`. A filter that the object cannot read gets status 400.                                                                                                                                                                                                                                                                                                            |
| `~>` references                                                          | Without semantic search, they link a record with the same name in place of a new one. Use `->` to always get a new one.                                                                                                                                                                                                                                                                            |
| `embeddingProvider`, `useAiFunctions`                                    | **Next:** If the provider fails, a semantic or hybrid search throws, and so does `create()` when it must search for a `~>` or `<~` field. A record is stored without an embedding. Update it later, or a semantic search does not find it.                                                                                                                                                         |
| `db.generate(`                                                           | **Next:** It asks a model for the described fields and required relations that you leave out, and throws if the model fails. With a `count` above 1 it returns an array. If a later record fails, `created` of the `PartialGenerationError` has the earlier ones.                                                                                                                                  |
| `/search/semantic` and `/search/hybrid` of `DatabaseDO`                  | **Next:** Status 500 if the model fails, or if the `AI` binding is gone but embeddings of a model remain. Scores were made up. The header `X-Records-Left-Out` counts those left out. The first search can be slow: [step 13](#step-13-embeddings-of-databasedo).                                                                                                                                  |
| `.list().forEach(` with `where`, `orderBy`, `order`, `limit` or `offset` | **Next:** It throws. It ignored them and called your function for every entity. Use `db.Lead.list({ where })` or `db.Lead.forEach({ where }, …)`.                                                                                                                                                                                                                                                  |
| `analyticsQuery(` of ClickHouse with parameters                          | **Next:** It throws. Put them in the SQL.                                                                                                                                                                                                                                                                                                                                                          |
| `$context` in a schema                                                   | **Next:** The records that it names go to your model provider, with all their fields. Only the values in `{…}` of `$instructions` did before. Check them for private data, and name single fields, such as `'Customer.name'`, or remove `$context`.                                                                                                                                                |
| `{field}` in `$instructions`, for a URL with a login                     | **Next:** The login, such as `user:password@`, no longer reaches the model. The record keeps it.                                                                                                                                                                                                                                                                                                   |
| `db.set(`                                                                | **Next:** It removes the fields that you leave out, as documented. To keep them, use `db.Lead.update()` or `db.Lead.upsert()`.                                                                                                                                                                                                                                                                     |
| `db.on(`, `events.on(`                                                   | **Next:** Handlers of `db.on()` for names such as `Post.created` never ran, and now they do. With the memory store, a write waits for them, and fails if one throws. Both throw if the store has no events, such as Postgres, ClickHouse and `DOSqliteAdapter`: call your code after the write. They also throw for `create`, `update` and `delete`: use `*.created`, `*.updated` and `*.deleted`. |
| `update(`, `upsert(`, `create(` with `''` as the id of a reference       | **Next:** They throw. Leave the field out, or pass `null` to `update()` to empty it.                                                                                                                                                                                                                                                                                                               |
| `create(` with the id of a record that you create later                  | **Next:** The id stays in the record, and `await post.tags` finds it later. `related()` of the provider and `db.Edge` do not, because there is no relation. Create the other record first, or call `relate()` afterwards. Two records that refer to each other need `relate()` for the first one. An `update()` with the same ids adds no relation, because nothing changes.                       |
| `related(` of a provider                                                 | **Next:** The relations follow `update()` and `upsert()`. They stayed as `create()` wrote them.                                                                                                                                                                                                                                                                                                    |

### digital-objects

| Search for                                                   | Now                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setProvider(`, `setProviderFactory(`                        | One store for the whole process. With several, pass `provider` to `Noun()`. See [step 6](#step-6-several-customers-in-one-process).                                                                                                                           |
| `new DigitalObjectsService(`                                 | It takes a grant, `{ namespace, authorize }`, not a name.                                                                                                                                                                                                     |
| `create(` with an id                                         | It throws a `ConflictError` if the id exists. Use `update()` to change a thing or `put()` to replace it. An empty id throws.                                                                                                                                  |
| `find(`, and `list(` or `search(` of the ai-database adapter | They return every match, not the first 100. Set a `limit` with `list()` if you want fewer.                                                                                                                                                                    |
| `unrelate(`                                                  | An empty or missing value no longer means "any".                                                                                                                                                                                                              |
| `switch` over the status of an action                        | There is a new status, `refused`.                                                                                                                                                                                                                             |
| `SQLITE_TOOBIG`                                              | The error for data that is too large has another text.                                                                                                                                                                                                        |
| the `STORAGE` binding                                        | The Worker no longer needs the bucket `digital-objects-storage`.                                                                                                                                                                                              |
| `$.cascade(`, `$.search(`, `$.emit(` in a `DO()`             | **Next:** They throw, because they only wrote to the console. In an event handler, that gives a warning, and the rest of the handler does not run.                                                                                                            |
| `call(` on a generative function of a `DO()`                 | **Next:** It throws. Give the definition in `functions[name]` to a model yourself.                                                                                                                                                                            |
| `.bind(` of a `DO()`                                         | **Next:** Use what it returns: `this.startups = Startup.bind(storage)`. The definition itself throws once it is bound to a second storage. Before, it used the storage that was bound last.                                                                   |
| async `migrate.N` of a `DO()`                                | **Next:** Wait for `ready()` after `bind()`. It rejects if a migration fails, and the next start runs that one again. An earlier version recorded a failed one as done: check your data, and run it again yourself.                                           |
| `DO.parse(`                                                  | **Next:** Functions and migrations that it reads throw when they run, and event handlers are skipped with a warning. Define them in code. If an earlier version bound a parsed definition, its migrations are recorded but never ran. Run them once yourself. |
| `related(` of the ai-database adapter                        | **Next:** The first argument is the type of the record with this `id`, not the type of the results. Filter the results by `$type` if you need one type.                                                                                                       |
| `limit`, `offset`, `orderBy`                                 | **Next:** A `limit` or `offset` that is negative or no whole number throws, and so does an `orderBy` that is not a plain name, such as `a.b`.                                                                                                                 |

### ai-workflows and ai-props

| Search for                                                                                     | Now                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sendGlobal`, `registerGlobalEvent`, `registerGlobalSchedule` and the other `…Global…` methods | They are gone. Use `send`, `on` and `every` of `ai-workflows`. For all workflows of a scope of the hosted service, use `emitToAll()`.                                                                                           |
| `new WorkflowServiceCore(`                                                                     | Each instance has its own workflows. Keep one if several parts of your code share them.                                                                                                                                         |
| `createWithSetup`, `registerWorkflow`, `createTestContext` on the hosted service               | They are gone there. Use `createFromDefinition()`.                                                                                                                                                                              |
| `registerWorkflow(` with `.at()`, `.timezone()` or `.every(n)`                                 | The schedule now runs at the time that it says. One that cannot be kept throws.                                                                                                                                                 |
| `ctx.ai`, `requestHumanReview` in a cascade                                                    | The tier fails without an AI binding or a handler. Pass `ai` and `humanReviewHandler` to `run()`.                                                                                                                               |
| `sleep('30s')`, `waitForEvent(…, 0)`                                                           | Short forms now wait as long as they say, and 0 ends at once. An instance that is running can repeat such a sleep.                                                                                                              |
| `validate(` of a `DurableGraph`                                                                | It throws for a cycle.                                                                                                                                                                                                          |
| `export const metadata` in MDX (`ai-props`)                                                    | Only plain values are allowed, not `new Date()`.                                                                                                                                                                                |
| `accountId` of `createAIGatewayConfig()`                                                       | **Next:** Remove it. It was never read.                                                                                                                                                                                         |
| `AIPropsProvider`                                                                              | **Next:** Its `config` is gone, because it had no effect. Use `configureAIProps()`.                                                                                                                                             |
| `.retry(` after `loop()`, `forEach()` or a condition                                           | **Next:** It throws. Set it for the steps inside.                                                                                                                                                                               |
| `.onError(`, `.timeout(` after a condition                                                     | **Next:** They belong to the condition, not to the whole workflow. So the workflow goes on after it when the handler returns.                                                                                                   |
| `ctx.abort(`                                                                                   | **Next:** It ends the workflow with its error, and so does an error that the handler throws. The workflow went on with the next step.                                                                                           |
| `getPropsSync(` for props with their own `model`, `system` or `prompt`                         | **Next:** Pass these as the third argument, or it throws `Props not in cache`. It also throws for props that were removed, because a cache in memory keeps at most 1000. Set another limit with `configureCache(ttl, maxSize)`. |
| `loading`, `error`, `suspense`, `progressive`, `strategy` (`ai-props`)                         | **Next:** Types only: they are gone, because they had no effect. For `loading` and `error`, use `fallback` or catch the error.                                                                                                  |
| a renderer that returns the tag of another component (`ai-props`)                              | **Next:** The tag stays text if the children have a tag of that name in code, or a prop has one in a text. Return the output of the component, not its tag.                                                                     |
| tags in props for `renderMDXWithProps()`, `streamMDXWithProps()` or a compiled page            | **Next:** They stay text, also in props that a model generated. Only `children` is content, whether you pass it or a model generated it: never put the text of a stranger there.                                                |

### digital-tasks

| Search for                                                                                         | Now                                                                                       |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `new TaskServiceCore(`                                                                             | It needs a grant as the second argument.                                                  |
| `executeWithAI(`                                                                                   | The task fails when the model is not available, or gives no answer or only a part of one. |
| `complete(`, `fail(`, `updateProgress(` from another connection than the one that started the task | Pass `{ attempt }`.                                                                       |

### digital-workers

| Search for                                                  | Now                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model` of `video(`                                         | The result is `failed` for a name with `.` or `..` as a part, a control character, or one of `\`, `?`, `#` and `%`.                                                                                                                                                                                                                                                                                                                                                   |
| `new DigitalWorkersServiceCore(`                            | It needs a grant as the second argument.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `withWorkers`, `registerWorkerActions`                      | They are gone. Use `createDollar({ workflow }).extend(workers)`, with `createDollar` from `business-as-code`.                                                                                                                                                                                                                                                                                                                                                         |
| `notify(`                                                   | Without a transport it returns `sent: false`. In the worker service it throws.                                                                                                                                                                                                                                                                                                                                                                                        |
| `notify.schedule(`, `browse(`                               | They throw.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `via:`                                                      | `ask()` and `approve()` use only these channels, and throw if the person has no contact for them.                                                                                                                                                                                                                                                                                                                                                                     |
| `$.notify`, `$.ask`, `$.approve`, `$.decide`, `Worker.do`   | They now really send, ask and decide. They throw when no transport reaches the target.                                                                                                                                                                                                                                                                                                                                                                                |
| `approve.any(`, `approve.all(`                              | `approve.any()` returns the first approval, not the first answer. Both throw for an empty list. `approve.any()` returns `pending` when one person refused and another can still approve.                                                                                                                                                                                                                                                                              |
| `approve.withDeadline(`                                     | It throws a `TimeoutError` after the deadline. Catch it.                                                                                                                                                                                                                                                                                                                                                                                                              |
| `image(`, `video(`                                          | Set `IMAGE_GATEWAY_URL` or `VIDEO_GATEWAY_URL`. `image()` throws without one, and `video()` returns `failed`.                                                                                                                                                                                                                                                                                                                                                         |
| `decide(`, `askAI(`                                         | They throw without a model, and for an answer that does not fit. `confidence` can be missing.                                                                                                                                                                                                                                                                                                                                                                         |
| `decide.prioritize(`                                        | It throws when the AI does not rank every item exactly once.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `timeout: -1`, `timeout: 0`                                 | A negative number throws. Use `0` or `Infinity` for no limit. `submitRequest()` refuses `0`.                                                                                                                                                                                                                                                                                                                                                                          |
| `timeout` of `ask(`, `approve(` and `doTask(`               | They stop after it, also when a transport hangs. For `ask()` and `approve()`, it applies to each channel in `via`.                                                                                                                                                                                                                                                                                                                                                    |
| `simulateRetrySuccess`, `simulateRetryFailure`              | They are gone. Use `engine.recordRetry()`.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| code that replaces `+` in Slack answers                     | Remove it. The answers are correct now.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `fanOut(`, `pipeline(`, `race(`, `consensus(`               | **Next:** They throw for a task that nobody can complete: if it reaches no worker, if a worker of `pipeline()` is missing or terminated, or if `consensus()` reaches fewer workers than must agree. They also throw for a payload that cannot be written as JSON. Before, they could return a task with the status `running`. A terminated worker gets no task. If `fanOut()`, `race()` or `consensus()` reaches only some of the workers, `errors` names the others. |
| `EmailTransport` with `sendgrid`, `ses`, `smtp` or `custom` | **Next:** It throws without a `customProvider`. It sent the email with Resend.                                                                                                                                                                                                                                                                                                                                                                                        |
| `threadId` with the Slack transport                         | **Next:** It must be the `ts` of the message to answer to. With any other text or several recipients, nothing is sent and the result has `success: false`. It was ignored.                                                                                                                                                                                                                                                                                            |
| `threadId` with the email transport                         | **Next:** It must be the Message-ID of the email to answer to, such as `<abc@mail.example.com>`. With any other text, nothing is sent and the result has `success: false`. It was ignored.                                                                                                                                                                                                                                                                            |
| `footerText`                                                | **Next:** It is text. HTML in it is shown and not interpreted.                                                                                                                                                                                                                                                                                                                                                                                                        |

### human-in-the-loop

| Search for                            | Now                                                                                      |
| ------------------------------------- | ---------------------------------------------------------------------------------------- |
| `new HumanReviewServiceCore(`         | It needs a grant as the second argument.                                                 |
| `updateStatus(` of the review service | It refuses `completed` and `rejected`. Call `approve()` or `reject()`, with `decidedBy`. |
| `completeRequest(`, `rejectRequest(`  | They throw when the request is closed or its time has passed.                            |
| `overridesOnly`                       | **Next:** Remove it. `overrideDecisions` of the report never had other decisions.        |
| `notify(`                             | It returns `sent: false`, because it only makes a record.                                |

### autonomous-agents

| Search for                                          | Now                                                                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `new AgentServiceCore(`                             | It needs a grant as the second argument.                                                                            |
| `plan(`, `execute(`, `coordinate(`                  | Without an answer of the model, `plan()` throws, `execute()` returns `failure` and `coordinate()` returns `failed`. |
| `team:` in the config of an agent                   | **Next:** Remove it. It had no effect. Put what the agent has to know into `system`.                                |
| `maxTokens` in `ask`, `do`, `decide` and `generate` | **Next:** It now reaches the model, so an old value can cut off an answer. Raise it or leave it out.                |
| `getProgress(` of a KPI                             | It returns `null` without a target.                                                                                 |
| `agent.notify(`, `team.broadcast(`, `team.sendTo(`  | They return `sent: false`, because they only write to the console.                                                  |

### autonomous-startups

This is for you if you use version 0.1.0.

| Search for                                      | Now                                                                                                                                                                                                               |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canTransition(`                                | It takes the kind of the change first: `canTransition('advance', 'idea', 'named')`. The old form returns `false` without an error in JavaScript.                                                                  |
| `NonTerminalState`, `DomainOf`                  | They are gone. Use `AdvanceableState` and `AdvanceDomainOf`.                                                                                                                                                      |
| `switch` over `LifecycleState`                  | There is a new state, `dissolved`.                                                                                                                                                                                |
| `switch` over `WorkerType`                      | It needs the new cases `code` and `generative`.                                                                                                                                                                   |
| Hand-built or saved `AutonomousStartup` objects | They have the new field `lineage`. Add `lineage: []` where you build one by hand, or it does not compile. Objects that 0.1.0 saved work without it, but `startup.lineage` is `undefined` until the first `pivot`. |

### digital-products

| Search for                | Now                                      |
| ------------------------- | ---------------------------------------- |
| `new ProductServiceCore(` | It needs a grant as the second argument. |

### business-as-code

| Search for            | Now                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| `parseWaitDuration(`  | It throws for a number without a known unit, such as `30` or `2 months`. Those gave a wrong time. |
| `calculateLTVMetric(` | Pass exactly one of `churnRate` and `customerChurnRate`.                                          |
| `foundedAt`           | It is `undefined` if you do not set it.                                                           |

### services-as-software

| Search for                                                              | Now                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `asRPC(`                                                                | It throws.                                                                                                                                                                                                                                                                                                                                                                 |
| `signOffPolicy: 'weighted'`                                             | It throws. Use `'majority'`.                                                                                                                                                                                                                                                                                                                                               |
| `mode: 'aggregate-single-call'`                                         | Set `modelHint` or `model`.                                                                                                                                                                                                                                                                                                                                                |
| `evaluators`, `evaluator-signoff`                                       | `invoke()` asks no evaluators and sends no such event for them. Run the panel yourself. A human step in `autonomous` mode sends none either.                                                                                                                                                                                                                               |
| `mode: 'manual'`, `mode: 'supervised'`, `signOff: 'human'`, `oversight` | **Next:** Such a step asks a person, and the invocation fails without an approval. Read `handle.events`, answer `clarification-needed` with `handle.clarify({ requestId, choice: 'approve' })`, and set `clarificationTimeout`, which is 30 seconds by default. If nobody has to approve, set `mode: 'autonomous'`, also in `oversight`, and leave out `signOff: 'human'`. |
| `verify(` with a human step or such a step                              | **Next:** It fails unless you pass `onClarification`.                                                                                                                                                                                                                                                                                                                      |
| `Human` steps, `clarify(`                                               | **Next:** `choice: 'reject'` ends the invocation. With the `rationale` `'approval'` or `'regulatory'`, only `choice: 'approve'` goes on, and the next step gets what was approved and not the answer. For data from a person, use another `rationale` and send a `payload`. Offer `request.refuseWith` as a choice there.                                                  |
| Output that a person approves                                           | **Next:** It must be plain data: no functions or instances of classes. Otherwise the invocation fails before it asks.                                                                                                                                                                                                                                                      |
| `handle.events`                                                         | **Next:** The invocation fails if nobody reads the events within five seconds after a question. Start to read right after `invoke()`. A later reader gets the open question first.                                                                                                                                                                                         |
| `invoke(` with `idempotencyKey`, `budget` or `priority`                 | **Next:** It throws. They had no effect.                                                                                                                                                                                                                                                                                                                                   |
| `killThreshold`                                                         | **Next:** `panel.run()` throws. It had no effect.                                                                                                                                                                                                                                                                                                                          |
| `dispute(`                                                              | The dispute stays open until somebody decides. Call `configureDisputeAuthority()` and `decideDispute()`, and wait for `CLOSED` or `REFUNDED`, not for `failed`.                                                                                                                                                                                                            |
| a `Code` step with the name of an action as `handler`                   | The invocation fails. Pass a function.                                                                                                                                                                                                                                                                                                                                     |
| `Agentic` steps                                                         | The step and the invocation fail when the model still asks for tools after 10 calls, or ends without a text or with only a part of one.                                                                                                                                                                                                                                    |
| listings for several audiences                                          | Publish them again, so that each audience finds them.                                                                                                                                                                                                                                                                                                                      |

### digital-tools

| Search for                                                                                                               | Now                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sendEmail`, `sendSlackMessage`, `sendSms`, `sendNotification`, `systemTools`, `registerBuiltinTools(`                   | The tools throw `ToolNotConfiguredError`. Make them with `createCommunicationTools()` and `createSystemTools()`.                                                                                                                                                                                                                                            |
| `defineTool(` with a Zod schema                                                                                          | For Zod 4, pass `z.toJSONSchema(schema, { io: 'input' })`. For Zod 3, the parameters have their own names, not `input`.                                                                                                                                                                                                                                     |
| `task.todoist`, `project.linear`, `code.github`, `sales.hubspot`, `commerce.shopify`, `form.typeform`, `meeting.zoom`    | The IDs in `allProviders` are now `tasks.todoist`, `project-management.linear`, `development.github`, `crm.hubspot`, `ecommerce.shopify`, `forms.typeform` and `video-conferencing.zoom`.                                                                                                                                                                   |
| `endMeeting`, `getParticipants`, `getRecordings`                                                                         | Google Meet, Teams and Jitsi no longer have them.                                                                                                                                                                                                                                                                                                           |
| `export(`, `import(` of the XLSX provider                                                                                | They are gone.                                                                                                                                                                                                                                                                                                                                              |
| `conferenceData` of Google Calendar                                                                                      | It refuses `zoom` and `teams`. It made a Google Meet instead.                                                                                                                                                                                                                                                                                               |
| `customFields` of Zendesk                                                                                                | The keys must be the numeric IDs of the fields.                                                                                                                                                                                                                                                                                                             |
| `jwtSecret` of Jitsi                                                                                                     | It also needs `jwtAppId`.                                                                                                                                                                                                                                                                                                                                   |
| `updateTicket(` of Zendesk with `description`                                                                            | It throws. Use `addTicketComment()`.                                                                                                                                                                                                                                                                                                                        |
| options of the providers                                                                                                 | **Next:** A provider throws for an option that it does not support, before it sends anything, such as `offset` where a list goes on with a `cursor`. The error names the options. It ignored them.                                                                                                                                                          |
| `createEvent(` of Cal.com                                                                                                | **Next:** It throws without `attendees`. It booked for `guest@example.com`.                                                                                                                                                                                                                                                                                 |
| `createInvoice(` of Stripe                                                                                               | **Next:** It needs a `currency`. Without one, it billed in US dollars.                                                                                                                                                                                                                                                                                      |
| `paymentMethod`, `hostId`, `timeZone`, `currency`, `lastModified`, `createdAt`, `updatedAt` in the results of a provider | **Next:** They can be missing for payments, meetings, calendars, orders, files, reports, comments on tickets and CRM records. The value was made up.                                                                                                                                                                                                        |
| `getInvoice(`, `getOrder(`, `getTicket(`, `getEvent(` and other reads of one record                                      | **Next:** They return `null` only if the service does not have the record. No access, a rate limit and other faults throw. They gave `null` too.                                                                                                                                                                                                            |
| `createPayment(`, `refundPayment(` and other amounts of Stripe                                                           | **Next:** Amounts in JPY, KRW, KWD and other currencies without two decimals are now right. Remove your own correction of them, if you have one.                                                                                                                                                                                                            |
| `apiKey` of Zendesk                                                                                                      | **Next:** Zendesk ends all API tokens on April 30, 2027. Pass an `accessToken` of OAuth before that day.                                                                                                                                                                                                                                                    |
| `createCalComProvider(`                                                                                                  | **Next:** It uses version 2 of the API. `updateEvent()` only moves a booking, and gives it a new `id`. `findAvailability()` throws. A `baseUrl` of your own must end in `/v2`.                                                                                                                                                                              |
| `createTodoistProvider(`                                                                                                 | **Next:** It uses version 1 of the new API, which does not take the numeric IDs of the old one. `listTasks()` pages with `cursor`, not `offset`. `assigneeId` must be the number of a user, such as `'1234567'`. With any other text, `createTask()` and `updateTask()` throw. Only an empty text in `createTask()` still makes a task without an assignee. |
| `runQuery(` and `getReport(` of Mixpanel                                                                                 | **Next:** A query needs `metrics`, and has one dimension at most. A report has no `createdAt` and no `updatedAt`. With breakdowns, it has a row for each combination of segments.                                                                                                                                                                           |
| `deleteEvent(`, `closeTicket(`, `sendInvoice(` and other changes that return a boolean                                   | **Next:** They return `false` only if the record does not exist. Every other error throws, so catch it.                                                                                                                                                                                                                                                     |
| `listMessages(`, `searchMessages(`, `listChannels(`, `listMembers(`, `getPresence(` of Slack                             | **Next:** They throw if Slack refuses. They gave an empty list, and `getPresence()` gave `away`.                                                                                                                                                                                                                                                            |
| `listCalendars(`, `listEvents(`, `findAvailability(` of Google Calendar                                                  | **Next:** They throw if Google refuses. They gave an empty list.                                                                                                                                                                                                                                                                                            |
| `listCalendars(`, `listEvents(` of Cal.com                                                                               | **Next:** They throw for a 404. They gave an empty list.                                                                                                                                                                                                                                                                                                    |
| `delete(` of Cloudinary                                                                                                  | **Next:** It throws and deletes nothing if assets of several types have the ID. It deleted the image.                                                                                                                                                                                                                                                       |
| `price`, `total`, `subtotal`, `tax`, `shipping`, `totalSpent`, `ordersCount` of Shopify                                  | **Next:** They can be missing. They were 0 when Shopify gave none.                                                                                                                                                                                                                                                                                          |
| `createProduct(` of Shopify with `inventory`                                                                             | **Next:** It throws, because Shopify ignores it. Call `updateInventory()` after it.                                                                                                                                                                                                                                                                         |
| `joinUrl` of a meeting                                                                                                   | **Next:** It can be missing for Google Meet and Teams. It was an empty text.                                                                                                                                                                                                                                                                                |
| `logActivity(` and `listActivities(` of HubSpot                                                                          | **Next:** The access token needs the scopes for calls, emails, meetings, notes and tasks. A task needs a `dueDate`, and the other types refuse one. The results have no `completedAt`.                                                                                                                                                                      |
| `listDomains(`, `verifyDomain(` of Resend, `list(`, `getStatus(` of Twilio                                               | **Next:** They throw if the service refuses. They gave an empty list, `verified: false` and `queued`.                                                                                                                                                                                                                                                       |
| `createDeal(` of HubSpot with `contactId` or `companyId`                                                                 | **Next:** It throws if HubSpot refuses the link. It made the deal without the link.                                                                                                                                                                                                                                                                         |
| `createChannel(` of Slack with `topic` or `description`                                                                  | **Next:** It throws if Slack does not set them, after it created the channel. The error has its ID as `channelId`.                                                                                                                                                                                                                                          |
| `deleteSheet(`, `renameSheet(` of Google Sheets                                                                          | **Next:** A text is the name of a sheet and a number its ID, as for `getSheet()`. Pass `sheet.name`, not `sheet.id`, which is a text.                                                                                                                                                                                                                       |
| `renameSheet(`, `addSheet(`, `create(`, `writeRange(`, `batchWrite(` of the XLSX provider                                | **Next:** They throw for a sheet name that is taken or that Excel refuses, and for values that do not fit into a range such as `A1:B2`.                                                                                                                                                                                                                     |
| `limit` for the lists of the Shopify provider                                                                            | **Next:** It throws if this is not a whole number above 0, such as `-1`, `2.5` or `'20'`. `0` still means the default.                                                                                                                                                                                                                                      |

### ai-experiments

| Search for            | Now                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createBatchBackend(` | **Next:** While `send` fails, it keeps at most 10,000 events and drops the oldest ones over that. Set `maxBacklog` for another limit, or to `Infinity`. |

### Types and model data

- **`@org.ai/types`:** a `switch` over `WorkerType` needs the new cases `code` and `generative`. If you import from `org.ai`, import from `@org.ai/types`, and remove `org.ai` from your `overrides`.
- **`language-models`:** `data/models.json` is gone. Use `list()`.

## If you built version 2.5.0 from the repository

This was never on npm. Do not go back to it once a `StateMachineDurableObject` (`ai-workflows`) has started with this release: it replaces the stored state by an error.
