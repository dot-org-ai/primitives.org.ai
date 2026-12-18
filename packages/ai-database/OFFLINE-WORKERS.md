# Reproducing the offline SQLite Worker checks

Run from `packages/ai-database` with the workspace dependencies installed. The checked environment on 2026-12-18 used Node 22.23.3, Vitest 3.0.4 and `@cloudflare/vitest-pool-workers` 0.8.71.

```sh
export WRANGLER_SEND_METRICS=false CI=1 NO_COLOR=1
AI_DATABASE_WORKER_SUITE=core node_modules/.bin/vitest run --config vitest.offline-workers.config.ts
AI_DATABASE_WORKER_SUITE=worker node_modules/.bin/vitest run --config vitest.offline-workers.config.ts
```

[The opt-in config](vitest.offline-workers.config.ts) runs one local workerd process per command. Keep the invocations separate. Both suites reuse named Durable Objects, including `rel-ns-1` and `rel-ns-2`. Sharing a process across those files can invalidate a live stub on module reload. The default selection in this config is `worker`. The package's existing scripts and default test configuration are unchanged.

Miniflare binds `DATABASE` to the SQLite-backed `DatabaseDO` in `src/worker.ts`. The config omits Wrangler bindings, disables experimental remote bindings and rejects outbound Worker fetches. Semantic tests exercise the deterministic embedding fallback. They supply no evidence about hosted AI Gateway behavior.

## Results

The integration branch and its base `8a78ccd7` produced the same outcomes across all 400 tests.

| Suite | Passed | Failed |
| --- | ---: | ---: |
| `test/core-schema.test.ts` | 62 | 0 |
| `test/worker/core-schema.test.ts` | 78 | 0 |
| `test/worker/events-pipeline.test.ts` | 55 | 0 |
| `test/worker/query-operations.test.ts` | 49 | 0 |
| `test/worker/relationships.test.ts` | 33 | 0 |
| `test/worker/schema-migrations.test.ts` | 1 | 31 |
| `test/worker/semantic-search.test.ts` | 48 | 0 |
| `test/worker/worker-entrypoint.test.ts` | 43 | 0 |
| **Total** | **369** | **31** |

The second command exits with status 1. The legacy Worker lacks the schema migration endpoints. For example, `POST /schema` returned HTTP 404 where the tests expected 200. The config leaves all 31 failures visible.

For the comparison, extract `git archive 8a78ccd7 src test/core-schema.test.ts test/worker vitest.workers.config.ts package.json` into a fresh temporary directory, copy the offline config there and link its `node_modules` to this package’s installed dependencies. Run each suite in both directories with `--reporter=json --outputFile=<distinct-file>`. Compare each assertion by relative file path, `fullName` and `status`. The Worker, its memory provider and the tested fixtures also match the base.

```sh
git diff --exit-code 8a78ccd7 HEAD -- src/worker.ts src/memory-provider.ts test/core-schema.test.ts test/worker
```

## Related package checks

The following Node tests passed 812 of 812 tests across 17 files on this branch. Run in Bash or Zsh for brace expansion.

```sh
node_modules/.bin/vitest run --config vitest.config.ts --maxWorkers=1 --minWorkers=1 --no-file-parallelism test/{ai-promise-db,authorization,context,dataloader,db-provider-port,digital-objects-integration,durable-provider,index,memory-provider,provider-capabilities,provider-resolution,schema,schema-type-guards,schema-validation,type-safety,worker-types,worker}.test.ts
../../node_modules/.bin/tsc --noEmit -p tsconfig.json
../../node_modules/.bin/tsc --noEmit --module NodeNext --target ES2022 --strict --skipLibCheck --exactOptionalPropertyTypes test/thing-expanded.types.ts vitest.offline-workers.config.ts
```

Both TypeScript checks passed. The type fixture verifies that the expanded entity type remains structurally compatible with MDXLD.
