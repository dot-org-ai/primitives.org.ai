# Testing Guide

This guide documents testing patterns, expectations, and best practices for the AI Primitives monorepo.

## Testing Philosophy

### TDD (Red-Green-Refactor)

We follow Test-Driven Development principles:

1. **Red**: Write a failing test that defines expected behavior
2. **Green**: Write the minimum code to make the test pass
3. **Refactor**: Improve the code while keeping tests green

```typescript
// 1. Red - Write the test first
it('extracts email addresses from text', async () => {
  const result = await extract('Contact us at support@example.com')
  expect(result).toContain('support@example.com')
})

// 2. Green - Implement the feature
// 3. Refactor - Clean up while tests pass
```

### Unit Tests vs Integration Tests

| Type | Purpose | Speed | Dependencies |
|------|---------|-------|--------------|
| **Unit** | Test isolated logic | Fast | Mocked |
| **Integration** | Test component interaction | Slower | Real or mocked |
| **E2E/Evals** | Test real AI responses | Slowest | Real AI APIs |

- **Unit tests**: Use mocks, run without network access
- **Integration tests**: May use real providers. Live models only with `AI_LIVE_TESTS=true`
- **Evals**: Real AI calls, used for quality validation

### Test Isolation

Each test should:
- Set up its own state in `beforeEach`
- Clean up in `afterEach`
- Not depend on other tests' execution order
- Use fresh instances of providers/services

```typescript
describe('provider operations', () => {
  let provider: MemoryProvider

  beforeEach(() => {
    // Fresh provider for each test
    provider = createMemoryProvider()
  })

  afterEach(() => {
    provider.clear()
  })
})
```

## Running Tests

### All Tests

```bash
pnpm test           # Run all tests via Turbo
```

### Offline by Default

No test may reach a paid model, or any other service, unless someone asked for that with
`AI_LIVE_TESTS=true`. A key in the shell or in `.env` is not enough. Each suite keeps to this in two
ways, and `packages/config/test/offline-law.test.mjs` checks every suite of the repository:

1. Its Vitest config calls `prepareModelEnvironment()` of
   `packages/ai-functions/test/support/model-environment.ts`, which removes model credentials from the
   environment. So a run gives the same result on every machine.
2. Its setup file `test/support/offline.ts` turns on the guard
   `packages/config/testing/refuse-network.ts`. It refuses `fetch()`, `WebSocket` and `EventSource` to other
   machines, also a `fetch()` that a local server redirects there.

Tests of our own logic use a stub or a fixture model. A test that judges a real model is skipped, and
its name says why. Use `liveProviderSkipReason()` for that, never a check for a key:

```
Forward Fuzzy (~>) with Real AI Gateway [skipped: set AI_LIVE_TESTS=true to call a real model]
```

A test that the guard stops fails with the address in the message, also when it ignores the error or
does not wait for the answer. A call that starts after its test has ended, such as one from a timer, is
refused too, but it fails the test that runs then, or none after the last test of a file. So wait in a
test for the work that it starts.

The guard does not see where an `EventSource` goes that a local server redirects. It also follows the
redirects of `fetch()` without `Authorization` and `Cookie` when the origin changes. workerd sends
`Cookie` on, and `Authorization` too with a compatibility date before 2025-09-01. So a test under
the guard cannot show such a leak. Check it without the guard, on two local servers.

The guard does not see `node:http`, `node:net`, a thread of `node:worker_threads`, which has a `fetch()`
of its own, `connect()` of `cloudflare:sockets`, other programs that a test starts, or the bindings of a
Worker. A Workers AI binding calls the Cloudflare account of the machine even in a test, and that is billed. So
the Vitest config of a Workers suite must not load a `wrangler.jsonc` that has one. Pass a stub instead:
`{ ...env, AI: { run: async () => answer } }`. Wrangler also loads `.dev.vars` and `.env` next to its file,
so a suite names no Wrangler file of the package: use one in `test/`, or the `miniflare` options.

#### Trap: parallel `import()` of a mocked module

`vi.mock()` does not always hold when several `import()` calls of the mocked module run at once: some
of them can get the real module (seen with Vitest 3.0.4). It matters for code that loads `ai-functions`
with `import()` when it runs, as parts of ai-database do. A test like this one can call the real model:

```typescript
vi.mock('ai-functions', () => import('./utils/fixture-model.js'))

await Promise.all([db.Post.create(a), db.Post.create(b)]) // Each may import ai-functions
```

Run the calls one after the other. An `await import('ai-functions')` before them does not help. The
guard fails such a test instead of letting it pay for the call.

ai-evaluate has a second guard, for the code that it runs in sandboxes, which have a
`fetch()` of their own: `test/support/offline-worker.ts` is the outbound service of every runtime
that a test starts. It refuses `connect()` of `cloudflare:sockets` too, but the test does not fail for
that, and in the Workers suite workerd 1.20260815.1 crashes. Programs that a test starts, as in `test/node-exit.test.ts`, have no guard. A test
that needs packages calls `servePackages()` of `test/support/packages.ts`. It answers for
the npm registry and esm.sh with small packages written for the tests, and lists the addresses that
were asked for. After a change to it, compare it with the real services:

```bash
pnpm --filter ai-evaluate test:live    # Needs the internet, but no credentials
```

### Live Model Tests

A live run calls hosted models and costs money. Set `AI_LIVE_TESTS=true` and provide credentials in
the shell or in a `.env` file at the repository root. The shell wins over the file.

```bash
pnpm --filter ai-functions test:live                           # Whole suite, live tests included
pnpm --filter ai-functions test:live test/generate.test.ts     # One file
pnpm --filter ai-database test:live
pnpm --filter ai-primitives test:live
pnpm --filter ai-props test:live                               # Only the live tests, in workerd
pnpm --filter digital-workers test:live test/do.test.ts        # In workerd, without the guard above
pnpm --filter autonomous-agents test:live                      # The file with the live tests and 14 offline ones, in workerd
pnpm --filter ai-providers test:live                           # Only the file with the live tests: Cloudflare embeddings
```

Suites whose credentials are missing stay skipped and name the variables they need. Run live tests
through the package scripts: `turbo test` does not pass `AI_LIVE_TESTS` on.

workerd does not see the variables of the shell, so a check of `process.env` in a Workers test skips it in
every run. The Vitest config passes them in a binding with `liveEnvironment()`, as in digital-workers.

### Worker Tests

Tests that need workerd and real Durable Objects run separately from `pnpm test`:

```bash
pnpm --filter ai-database test:workers
pnpm --filter ai-props test:worker
```

Both runs are offline. In ai-props a fixture gateway answers the requests that the AI SDK sends, so
the tests cover the whole path to the model and back. `test/worker/support/fixture-calls.ts` shows a
test what the model was asked. The live tests are all in `test/worker/live-model.test.ts`.

The ai-database run binds no Workers AI, so `DatabaseDO` uses its deterministic embeddings, and
it refuses outbound requests. With `AI_LIVE_TESTS=true` it reads `wrangler.jsonc` and binds the
hosted Workers AI, which needs a Cloudflare login.

#### Leftover workerd processes

A Workers suite on Vitest 3.0 calls `endWorkerdOnExit()` of `packages/config/testing/end-workerd.ts`
in its Vitest config. Without it, a run that ends early, with Ctrl+C or with EADDRNOTAVAIL when the
machine has no free port, leaves one workerd for each test file. `packages/config/test` checks
that each such suite does this. After `kill -9` of a run, look for processes with parent 1:

```bash
ps -Ao pid,ppid,command | grep '[w]orkerd serve' | awk '$2 == 1'
```

This lists the leftovers of every checkout and program on the machine. Stop only those whose path is in
your checkout.

A run ends when its terminal closes, also with `nohup`, because Node.js resets the signals that
`nohup` ignores. For a run that must go on, use `tmux` or `screen`.

### RDB Tests

`test/rdb-integration.test.ts` and `test/compliance/rdb-adapter.compliance.test.ts` in ai-database
run the shipped `RDBProviderAdapter` over an in-memory stand-in for `RDB`. They run a second time
over the real class, on SQLite, when the separate `rdb` repository is checked out next to this one
or `RDB_SRC` names its `src` directory:

```bash
RDB_SRC=/path/to/rdb/src pnpm --filter ai-database test rdb
```

### Postgres and ClickHouse Tests

`test/real-databases.test.ts` in ai-database runs both adapters over real servers when these are
set. It needs `psql`, and drops and recreates its own `ai_database_test` schema and database:

```bash
PG_TEST_URL=postgresql://user@localhost/db CLICKHOUSE_TEST_URL=http://localhost:8123 \
  pnpm --filter ai-database test real-databases
```

### With Coverage

```bash
pnpm --filter ai-functions exec vitest run --coverage
```

### Package-Specific

```bash
# Run tests for a specific package
cd packages/ai-functions
pnpm test

# Run specific test file
pnpm test -- test/generate.test.ts

# Run with pattern matching
pnpm test -- --grep "generateObject"
```

### Eval Tests

Eval tests make real AI calls and validate output quality. The scripts set `AI_LIVE_TESTS=true`:

```bash
# Run all eval tests
pnpm --filter ai-functions test:evals

# Run specific eval suite
MODEL=sonnet pnpm --filter ai-functions test:evals:primitives

# Run evals for specific tiers
EVAL_TIERS=fast,standard pnpm --filter ai-functions test:evals
```

## Package-Specific Notes

### ai-database

Tests use the in-memory provider by default to avoid filesystem/network dependencies.

```typescript
import { setProvider, createMemoryProvider } from '../src/index.js'

describe('database operations', () => {
  beforeEach(() => {
    // Clear the store of the last test first, or setProvider() warns about a second store
    setProvider(null)
    // Use memory provider for fast, isolated tests
    setProvider(createMemoryProvider())
  })
})
```

**Key patterns:**
- Mock providers with `createMemoryProvider()`
- Test provider resolution without real database URLs
- Validate interface compliance for custom providers

### ai-functions

Test our logic on a fixture model. Mock the model lookup, not `generateObject`, so that the test runs
through the real AI SDK. `test/generation-offline.test.ts` shows the pattern.

Gate a test on a real model only when it judges what the model answers:

```typescript
import { liveProviderSkipReason, liveTitle } from './support/model-environment.js'

// `sonnet` goes to OpenRouter
const skipReason = liveProviderSkipReason('openrouter')

describe.skipIf(skipReason)(liveTitle('generateObject', skipReason), () => {
  it('generates a simple object', async () => {
    const { object } = await generateObject({
      model: 'sonnet',
      schema: { greeting: 'A greeting' },
      prompt: 'Say hello',
    })
    expect(object.greeting).toBeDefined()
  })
})
```

**Key patterns:**
- Pass `liveProviderSkipReason` every provider that the suite calls. `haiku` and `opus` go to `anthropic`,
  `sonnet` to `openrouter`, and embeddings to `cloudflare`. It knows which keys each needs
- For anything else, pass `liveSkipReason` the alternatives that suffice. Join variables needed together
  with `+`
- Set appropriate timeouts (30-60s for AI calls)
- Validate output structure, not exact content
- Use AI Gateway for cached, reproducible responses

### ai-workflows

Test event handlers and scheduling with fake timers.

```typescript
import { clearEventHandlers } from '../src/on.js'
import { clearScheduleHandlers } from '../src/every.js'

describe('Workflow', () => {
  beforeEach(() => {
    clearEventHandlers()
    clearScheduleHandlers()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('triggers schedule handlers', async () => {
    const handler = vi.fn()
    const workflow = Workflow($ => {
      $.every.seconds(1)(handler)
    })

    await workflow.start()
    await vi.advanceTimersByTimeAsync(1000)

    expect(handler).toHaveBeenCalledTimes(1)
  })
})
```

**Key patterns:**
- Clear handlers between tests for isolation
- Use `vi.useFakeTimers()` for schedule testing
- Test event chaining with mock handlers
- Use `createTestContext()` for handler unit tests

## Writing Good Tests

### Descriptive Test Names

Test names should describe the expected behavior:

```typescript
// Good - describes behavior
it('generates list with at least 3 items when asked for 5', async () => {})
it('returns null when record does not exist', async () => {})
it('triggers handler when matching event is sent', async () => {})

// Avoid - vague or implementation-focused
it('works', async () => {})
it('calls the function', async () => {})
it('test 1', async () => {})
```

### Arrange-Act-Assert Pattern

Structure tests clearly with setup, execution, and verification:

```typescript
it('creates user and tracks in stats', async () => {
  // Arrange - set up test data and dependencies
  const provider = createMemoryProvider()
  const userData = { name: 'Test User', email: 'test@example.com' }

  // Act - perform the operation being tested
  await provider.create('User', 'user1', userData)
  const stats = provider.stats()

  // Assert - verify expected outcomes
  expect(stats.entities).toBe(1)
})
```

### Avoid Testing Implementation Details

Test behavior and outcomes, not internal implementation:

```typescript
// Good - tests observable behavior
it('returns empty array when no users exist', async () => {
  const users = await provider.list('User')
  expect(users).toEqual([])
})

// Avoid - tests internal implementation
it('has internal _users Map with 0 entries', () => {
  expect(provider._users.size).toBe(0)  // Don't access internals
})
```

### Test Edge Cases

Cover boundary conditions and error states:

```typescript
describe('email validation', () => {
  it('accepts valid email', () => {
    expect(isValidEmail('user@example.com')).toBe(true)
  })

  it('rejects email without @', () => {
    expect(isValidEmail('invalid-email')).toBe(false)
  })

  it('handles empty string', () => {
    expect(isValidEmail('')).toBe(false)
  })

  it('handles null/undefined', () => {
    expect(isValidEmail(null)).toBe(false)
  })
})
```

## Test Configuration

### Vitest Config

Each package has a `vitest.config.ts` with appropriate settings:

```typescript
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: false,              // Explicit imports preferred
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 30000,          // Higher for AI calls
    hookTimeout: 15000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules', 'dist', 'test'],
    },
  },
})
```

### Sequential vs Parallel

- **Default**: Tests run in parallel for speed
- **AI/Database**: Run sequentially to avoid rate limits and conflicts

```typescript
// For tests that need sequential execution
pool: 'forks',
poolOptions: {
  forks: {
    singleFork: true,
  },
},
```

### Environment Variables

Live suites read these. Offline runs ignore the credentials:

| Variable | Purpose |
|----------|---------|
| `AI_LIVE_TESTS` | `true` lets tests call hosted models |
| `AI_GATEWAY_URL` | Cloudflare AI Gateway URL |
| `AI_GATEWAY_TOKEN` | Gateway authentication |
| `ANTHROPIC_API_KEY` | Direct Anthropic API access, for `haiku` and `opus` |
| `OPENAI_API_KEY` | Direct OpenAI API access |
| `OPENROUTER_API_KEY` | Direct OpenRouter access, also for the default model `sonnet` |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Embeddings, also with a gateway |
| `AWS_BEARER_TOKEN_BEDROCK` | The Claude models of the evals. Or `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` |
| `IMAGE_GATEWAY_URL` | Gateway for the image tests of digital-workers, instead of `AI_GATEWAY_URL` |
| `RDB_SRC` | `src` directory of an `rdb` checkout |
| `MODEL` | Specific model for eval tests |
| `EVAL_TIERS` | Comma-separated: `best`, `fast`, `cheap` |

## Deterministic AI Testing

AI tests should be **truly deterministic**. Flaky AI tests waste time and erode confidence.

### The Four Principles

1. **AI Gateway Caching**: Route all AI calls through Cloudflare AI Gateway with caching enabled (1 month TTL). Same prompt = same cached response = deterministic results.

2. **Self-Validating Pattern**: Generate content, then verify each item with `is()`:
   ```typescript
   const colors = await list`exactly 5 colors`
   expect(colors).toHaveLength(5)  // Exact count

   for (const color of colors) {
     expect(await is`${color} a color`).toBe(true)  // Self-validation
   }
   ```

3. **Exact Count Validation**: When asking for N items, expect exactly N—no ranges:
   ```typescript
   // ❌ Bad - allows flakiness
   expect(colors.length).toBeGreaterThanOrEqual(3)
   expect(colors.length).toBeLessThanOrEqual(10)

   // ✅ Good - deterministic
   const colors = await list`exactly 5 colors`
   expect(colors).toHaveLength(5)
   ```

4. **Objectively Deterministic Questions**: Use questions with unambiguous answers:
   ```typescript
   // ✅ Objectively true/false
   expect(await is`red a color`).toBe(true)
   expect(await is`JavaScript a programming language`).toBe(true)
   expect(await is`banana a programming language`).toBe(false)
   expect(await is`Paris the capital of France`).toBe(true)

   // ❌ Subjective/ambiguous
   expect(await is`this code good`).toBe(true)  // Subjective
   expect(await is`the weather nice`).toBe(true)  // Depends on context
   ```

### Running Deterministic Tests

```bash
# Run deterministic eval suite
pnpm --filter ai-functions test:live test/evals/deterministic.eval.test.ts

# With specific model
TEST_MODEL=haiku pnpm --filter ai-functions test:live test/evals/deterministic.eval.test.ts
```

### Test File: `deterministic.eval.test.ts`

Location: `packages/ai-functions/test/evals/deterministic.eval.test.ts`

This file demonstrates all patterns:
- `is()` with objectively deterministic questions
- `list()` with exact counts and self-validation
- `extract()` from known text (deterministic input)
- Chained validation (generate topic content, verify each item is about topic)

## Eval Test Patterns

Eval tests validate AI output quality across models:

```typescript
const testCases = [
  {
    name: 'correctly identifies positive sentiment',
    prompt: '"I love this!" positive sentiment',
    expected: true,
  },
]

for (const model of models) {
  describe(`[${model.name}]`, () => {
    for (const tc of testCases) {
      it(tc.name, async () => {
        const result = await is(tc.prompt, { model: model.id })
        expect(result).toBe(tc.expected)
      }, AI_TIMEOUT)
    }
  })
}
```

**Best practices for evals:**
- Validate type and structure, allow content flexibility
- Use reasonable assertions (contains keyword, length bounds)
- Set appropriate timeouts for AI calls
- Group by model for clear failure attribution
- **Prefer deterministic patterns** (see above) when possible

## Coverage Expectations

Aim for meaningful coverage, not 100%:

- **Core logic**: 80%+ coverage
- **Edge cases**: All known edge cases tested
- **Error paths**: Test error handling explicitly
- **Integration points**: Verify component interaction

Generate coverage reports:

```bash
pnpm --filter ai-functions exec vitest run --coverage
# Reports output to coverage/ directory
```

## Continuous Integration

`.github/workflows/ci.yml` runs on pull requests and pushes to main:

1. `pnpm build`, `pnpm typecheck` and `pnpm test`, without model credentials
2. Primitive contract checks
3. ai-workflows Worker tests
4. ai-database Worker tests (`pnpm --filter ai-database test:workers`)

CI runs no live suite.
