# ai-props

## 2.7.0

### Minor Changes

- ee26844: **Breaking:** `config` of `AI()`, `createPropsEnhancer()`, `createPropsTransformer()` and the other wrappers has the type `AIComponentConfig`, with only `model` and `system`. `cache`, `cacheTTL` and `generate` had no effect there: set them with `configureAIProps()`. Only the types change.
- 3edf21a: **Breaking:** the frontmatter of MDX can have block texts, with `|` or `>`, then `-` or `+` and an indent, as in YAML. Blank lines and lines with `#` belong to the text. `intro: |` gave the text `|`, and its lines were skipped or read as keys.

  An error now names the line if a block text cannot be read: if a line after it has a smaller indent than the text, but a larger one than the key, and if a text such as `>2x` has lines below it.

- 886994b: **Breaking:** the frontmatter of MDX reads lists and objects in brackets, comments behind a value, and the escapes in quotes, as YAML does.

  - `tags: [a, b]` is `['a', 'b']`, and `{a: 1}` is `{ a: 1 }`, in one line or several. They were texts. `{tags}` in the page was `[a, b]` and is now `a,b`. To keep the text, put it in quotes: `tags: '[a, b]'`.
  - `title: Hello # draft` is `Hello`. The comment was a part of the value. A `#` in quotes, or without a blank before it as in `a#b`, still is.
  - `"a\nb"` has a line break, and `'it''s'` is `it's`. The values had the backslash and both quotes.
  - A text in quotes can go on in the next lines. It was cut at the end of its first line.
  - An object is JSON in the page, also one in a list: with `author: {name: Ann}`, `{author}` was `{name: Ann}` and is now `{"name":"Ann"}`. An object by indent was `[object Object]`. A list of plain values is `a,b`.
  - The lines below a value with an anchor or a tag, such as `a: &b`, are left out. Their keys were fields of the page.

  A list or object without its end throws an error, as before. One with an anchor, an alias or a tag in it stays a text. The README of ai-props says what else is not read.

- d97968e: `</Card >` closes a `<Card>`, as in MDX. The element stayed in the output as it was, or went on to the next `</Card>`.
- 97d160f: **Breaking:** as in MDX, code in a page is only text. A tag or a `{name}` in a code span, a fence, or a string, template literal or comment in braces stays as it is written.

  - `` `<Hero />` `` in a page is no longer rendered, and `` `{title}` `` is no longer filled in. The readers of components, props and schemas do not see them.
  - `\<Hero />` and `\{title}` stay as they are written too.
  - A page with a tag without an end in its code, such as `` `<Hero>` ``, is rendered. It threw an error.
  - A `>` or a tag in a string of a tag does not end it: `<Card title="a > b" />` has the prop `a > b`.
  - `<Card title="hello big world" />` has the one prop `title`. The words in it were props too, such as `big: true`.
  - A value of the frontmatter in a string of a tag, such as `<Link title="{title}">`, has `&quot;` for each `"`, or `&#39;` for each `'` in single quotes, and does not end the tag.
  - A prop whose text has a `"` is put into a tag without a renderer as `title={"say \"hi\""}`. It was `title="say "hi""`.

- 5c4557e: A tag in the code of a component's children, or in its props, stays text, also if its renderer returns it twice, cut, in another order or without the backticks. A renderer that builds or decodes a tag itself, such as from `&lt;Hero />`, is not covered.

  - The tags in the code of a second copy of the children were rendered. The real tags in the children are rendered as before, also if the renderer turns Markdown into HTML with escaped code.
  - `\<Hero />` in the children of a component stays text, as it does outside of them.
  - A tag in a list or an object in a prop stays text, and so does one in a prop that the renderer trims.
  - **Breaking:** a tag in a prop that is not in the page stays text too: in the props that you pass to `renderMDXWithProps()`, `streamMDXWithProps()` or a compiled page, also if a model generated them. It was rendered. Only the prop `children` is content, whether you pass it or a model generated it, and its tags are rendered. So do not pass the text of a stranger as `children`, and give a model no schema with `children`.
  - **Breaking:** a renderer that returns a tag of its own, such as `<Icon />`, gets it as text if its children have `<Icon` in code, or a prop has it in a text. It could be that code. Return the output of the component instead of its tag.
  - **Breaking:** if a component is named in the code of the children or in a prop, its real tag in the children stays text when the renderer changes the properties. If it is named in a prop, also when the renderer changes the content in more than simple Markdown, such as a link.
  - A page with thousands of props that hold tags is rendered in linear time.
  - A key of the frontmatter with the character U+E000 in its name is filled in.
  - As in MDX, only a list that starts with the number 1 can start directly below a paragraph, also in a list or a quote. In the line ` - 2. ``` ` there, the backticks start no fence.
  - As in MDX, a list can start with any number directly below a heading, a `---`, a quote or a tag on its own line. In ` 2. ``` ` there, the backticks start a fence. A tag in it was rendered.

- e9d58ac: Fix frontmatter in which two keys without a value have the same line, such as `  items:` under two different keys. The second one was read by what follows the first, so an object could become an empty list and its fields could land on the key above. Each key is now read by the line after it.

  Blank lines and comments in frontmatter no longer count. A list after one was lost: `items:`, a blank line and `  - 1` gave an empty object.

- 143df16: `EventBridge` counts the tries of an event by what the queue says. It counted in the body of the message, which stays the same, so each try was the first one. On a real queue:

  - **An event goes to its `deadLetterQueue`** after `maxRetries` tries. With a `maxRetries` over 1 it never did: the queue gave up first. `max_retries` of the queue consumer must not be lower than `maxRetries`.
  - **The time between tries** grows from 2 to 60 seconds. It was always 2.
  - **Without a `deadLetterQueue` in `EventBridge`** and with a `maxRetries` over 1, the settings of the queue count, so its own `dead_letter_queue` gets the event, as before. In a test where you set `attempts` in the body, the event was dropped after `maxRetries`, and is now tried again.
  - **With a `maxRetries` of 0 or 1 and no `deadLetterQueue`**, an event is still tried once and then dropped. The console now has an error for it.
  - **The type and the ID of an event** are in quotes in the messages in the console, and cut off after 200 characters.
  - **If the `deadLetterQueue` refuses an event**, only that event is tried again, with an error in the console. The error went to the queue, which would have sent the other events of the batch again too. When the queue gives up, the event is lost, unless the queue has its own `dead_letter_queue`.
  - **An event whose data the `deserializer` refuses** counts as failed, and no longer brings the whole batch back.

- cf40683: `configureAIProps({ cacheTTL })` now sets how long the default cache keeps props. It had no effect: the time was always 5 minutes, or what `configureCache()` set. The last of the two calls counts.

  **Breaking:** these options had no effect, and the types no longer have them:

  - `loading` and `error` of `createPropsEnhancer()` and `createAsyncPropsProvider()`, which render nothing. Use `fallback`, or catch the error.
  - `suspense` and `progressive` of `renderToReadableStream()` and `createAIComponent()`: the stream waits for the whole component.
  - `timeout` and `flushImmediate` of the streams with a `chunkSize`: a stream has no time limit, and each chunk goes out as soon as the reader asks for it.
  - `strategy` of `configureMDXCache()`, and the type `CacheInvalidationStrategy`. The cache always uses the time, the last use and the tags.
  - The types `UseAIPropsOptions` and `UseAIPropsResult`. There is no `useAIProps()`.

- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

- 97d160f: **Breaking:** the frontmatter of MDX reads `.inf` as YAML does, and keeps the digits of long numbers.

  - `Infinity` is a text, and `.inf`, `-.inf` and `.nan` are the numbers. It was the other way around. A number that is too large, such as `1e999`, is a text too.
  - A whole number with more digits than a JavaScript number can hold, such as the ID `9007199254740993`, is a text. It was a number with other digits.
  - A list below `a: !!seq` at the same indent is left out, as one with a deeper indent. Its keys were fields of the page.

- 1cd0f9e: **Breaking:** the frontmatter of MDX can have objects in lists, lists in lists, and any key that YAML allows, such as `my-key:`, `og:title:` or `"a: b":`.

  - `- q: What?` with `a: This` below it is `{ q: 'What?', a: 'This' }`. The item was the text `q: What?`, and `a` a field of the page. To keep such a text, put it in quotes: `- "Note: this is a text"`.
  - A list item with a block text, such as `- note: |`, is an object too.
  - `my-key: 1` is a field of the frontmatter. It was ignored.
  - More than 100 lists and objects in one another throw an error.

- 17a53ae: **Breaking, types only:** options that never had an effect are gone from the types:

  - `mode` of `generateObject()`, `streamObject()` and `AI()`: the provider chooses how it makes an object.
  - `mode` of the options of the functions, of `configure()` and of `withContext()`: `mode: 'background'` ran the call as always.
  - `stop` and `functions` of `AIGenerateOptions`.
  - `config` of `AIPropsProvider`, which is deprecated: it only gives its children. Use `configureAIProps()`.
  - `accountId` of `createAIGatewayConfig()`, which was required but never read.

  `maxTokens` of `AIGenerateOptions` now reaches the model in `ask`, `do`, `decide` and `generate` of autonomous-agents. It was ignored.

- 83e5743: `generateProps()` keeps props that belong to different calls apart in its cache. The props of one user could go to another:

  - The key was a hash of 32 bits, which is the same for many short texts, such as `{ user: 'Aa' }` and `{ user: 'BB' }`. It is now the whole text of the schema, the context and the rest. This also holds for `createMDXPropsGenerator()` and `parseMDX()`.
  - Two dates, `Map`s, `Set`s or Zod schemas had the same key. Now they do not. A function, a Zod schema and an object that shows no fields are only equal to themselves: make them once, or each call generates new props.
  - A call with another `model`, `system` or `prompt` got the earlier answer, because the key had only the schema and the context.

  What changes for your code:

  - **Breaking:** `getPropsSync(schema, context)` finds the props of the configured model and system prompt. For props that `generateProps()` made with its own `model`, `system` or `prompt`, pass these as the third argument, or it throws `Props not in cache`. `getSync()` of the service and its clients takes it too.
  - **Breaking:** the keys of `createCacheKey()` are new, longer, and have the context in plain text. It takes `{ model, system, prompt }` as its third argument.
  - **Breaking:** a cache in memory keeps at most 1000 props. A new entry removes those that expired, and the oldest one over the limit. It grew without a limit. Set another one with `configureCache(ttl, maxSize)` or `new MemoryPropsCache(ttl, maxSize)`. `getPropsSync()` throws for props that were removed.
  - **Breaking:** `getCacheKey()` of `createAIGatewayConfig()` has the whole input. It had the first 100 characters, which are the same for two users with the same instructions.
  - `metadata.model` of cached props is the model that made them. It was the configured one.

- 70a515a: - When props could not be made and the `fallback` is used, a warning with the reason goes to the console. The fallback looked like generated props before, also when a required prop was missing.
  - An `EventBridge` warns once for each type of event that has no handler, for up to 1,000 types. Such an event is dropped, and acknowledged if it came from a queue, which only `debug` showed.
  - With `debug`, `EventBridge` shows only the message of an error of a handler, because its other fields can hold secrets.
- 3695cf4: `resetConfig()` keeps the time of a `configureCache()` that ran after `configureAIProps({ cacheTTL })`. It replaced it with the default. Without a `cacheTTL`, `configureAIProps({ cacheTTL: undefined })` no longer makes it do so either.
- ac33182: `ai-props/worker` is much smaller, because it no longer reaches the code sandbox of `ai-functions`, which has a large WebAssembly file. The compressed upload of `wrangler deploy --minify` with `nodejs_compat` is 407 KB instead of 5,418 KB for the whole Worker, also as the `main` of a Worker, and 8 KB for one that uses only the cascades and the events.

  It now also builds without `nodejs_compat`, but generating props with a model still needs that flag.

  New: `ai-functions/generate` with `generateObject()`, `generateText()`, `streamObject()` and `streamText()`, with `OutputLimitError` and `cutOffReason()` to recognise an answer that was cut off, and with the other errors of ours that these functions throw: `BlockedAnswerError`, `BrokenStreamError` and `BudgetExceededError`. For code that needs only those.

  **Breaking:** a test that mocks `ai-functions` to replace the model of `ai-props` must mock `ai-functions/generate` now. Change this before you run such a test: the old mock has no effect any more, so if the key of a provider is set, the test calls a real model, which costs money.

- 20d5378: Types only: the methods of `Service<PropsService>` and `Service<WorkflowService>` have results. Those with `unknown` in the result, such as `generate()` and `getState()`, gave `never`. A direct instance of the props service keeps its types.
- 66aab70: Breaking: MDX rendering and parsing read the whole name of a component. `<Ab/>` was rendered as `<A>` if only `A` had a renderer, also as an opening tag. A name can now have letters of any language, digits and `_ $ . - :` after its first letter, as in `<Card.Title>` and `<Card-2>`. Before, such a name was cut off at the first other character.

  - `components` and `componentProps` of `parseMDX()`, and the schemas of `extractComponentSchemas()`, have `Card.Title` with its own props. They were under `Card`.
  - To render `<Card.Title>`, give a renderer with that name: `{ components: { 'Card.Title': … } }`. The one for `Card` no longer gets it, and without its own the tag stays as it is.
  - `<Card.Title>` needs its own end tag. `</Card>` does not close it.

  A frontmatter field with `$` in its name, such as `{$type}`, is now filled in, and a value with `$&` or `$1` in it stays as it is.

### Patch Changes

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- Updated dependencies [69e731d]
- Updated dependencies [31eb311]
- Updated dependencies [bd67d2e]
- Updated dependencies [3aec7e4]
- Updated dependencies [03aae53]
- Updated dependencies [5b7f504]
- Updated dependencies [1a55b0f]
- Updated dependencies [afc05cc]
- Updated dependencies [fa4a4ea]
- Updated dependencies [8d4a8de]
- Updated dependencies [fba01b7]
- Updated dependencies [3ad8bcd]
- Updated dependencies [c7b9367]
- Updated dependencies [536d4fd]
- Updated dependencies [1289fbe]
- Updated dependencies [00ba322]
- Updated dependencies [71f91d0]
- Updated dependencies [4a10c75]
- Updated dependencies [40f577f]
- Updated dependencies [04594b4]
- Updated dependencies [d5f0e5b]
- Updated dependencies [542c096]
- Updated dependencies [8c80209]
- Updated dependencies [05a7f45]
- Updated dependencies [563c489]
- Updated dependencies [2b4e98c]
- Updated dependencies [a5687ba]
- Updated dependencies [32d94e3]
- Updated dependencies [f839a62]
- Updated dependencies [fc36887]
- Updated dependencies [8833024]
- Updated dependencies [5c25cb8]
- Updated dependencies [dcc6135]
- Updated dependencies [abcf6e9]
- Updated dependencies [b8b8a00]
- Updated dependencies [16bb338]
- Updated dependencies [e78c1c4]
- Updated dependencies [a7419a7]
- Updated dependencies [570eaf2]
- Updated dependencies [fd965fb]
- Updated dependencies [073d428]
- Updated dependencies [51fdf3f]
- Updated dependencies [f09b6ed]
- Updated dependencies [3ff3c7d]
- Updated dependencies [f2f0ba4]
- Updated dependencies [68097d1]
- Updated dependencies [bdc75a4]
- Updated dependencies [073d428]
- Updated dependencies [0e02932]
- Updated dependencies [7c7d718]
- Updated dependencies [db365a1]
- Updated dependencies [18c496e]
- Updated dependencies [1e3aecf]
- Updated dependencies [85aa6ea]
- Updated dependencies [54adeb5]
- Updated dependencies [0793b08]
- Updated dependencies [7b80f86]
- Updated dependencies [7b8be8e]
- Updated dependencies [ffe2dd0]
- Updated dependencies [f559996]
- Updated dependencies [540708d]
- Updated dependencies [16fd3fb]
- Updated dependencies [d827924]
- Updated dependencies [17a53ae]
- Updated dependencies [1f33c19]
- Updated dependencies [a1d9639]
- Updated dependencies [c0667d9]
- Updated dependencies [de4cb0e]
- Updated dependencies [613fe96]
- Updated dependencies [5da7e13]
- Updated dependencies [7056f42]
- Updated dependencies [2f41a24]
- Updated dependencies [87f9c73]
- Updated dependencies [42ec601]
- Updated dependencies [ac33182]
- Updated dependencies [da1ac88]
- Updated dependencies [d4eb768]
- Updated dependencies [021755c]
- Updated dependencies [141a6bb]
- Updated dependencies [516ac01]
- Updated dependencies [f2a9d3d]
- Updated dependencies [e6ca9d8]
- Updated dependencies [fcd2b11]
- Updated dependencies [a0e3cbd]
- Updated dependencies [ab74d38]
- Updated dependencies [56d805d]
- Updated dependencies [a5dc17a]
- Updated dependencies [983d8e3]
- Updated dependencies [ac62e79]
- Updated dependencies [19128e2]
  - ai-functions@2.7.0
  - language-models@2.7.0
  - ai-providers@2.7.0

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

### Minor Changes

- df2859e: **Breaking:** a tier of `DurableCascadeExecutor` that uses `ctx.ai` fails when there is no AI binding. It got the text "mock response". A tier that calls `ctx.requestHumanReview()` fails when there is no handler. It got an invented `reviewId` with the status `pending-human`, although nobody was asked. After such a failure the cascade goes on to the next tier, and `run()` throws if none is left. Pass `ai` and `humanReviewHandler` to `run()`, or call `setAi()` and `setHumanReviewHandler()`.
- de7d98b: The `progressive` options of `renderToReadableStream()` and `createAIComponent()` are deprecated, because they have never had an effect.
- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 63f8d1e: **If a tier of `DurableCascadeExecutor` should be tried again after a failure, set
  `tierConfig.<tier>.retries`.** To keep about the old number of calls, use:

  ```ts
  tierConfig: {
    generative: { retries: { limit: 5, delay: 10_000, backoff: 'exponential' } },
  }
  ```

  Without it, a tier that fails or times out is now called once, and the cascade goes to the next tier,
  or fails if there is none. Until now Workflows added its own default of 5 retries to each attempt. A
  failing tier was called 6 times, and one with `retries: { limit: 2 }` 18 times, while the result
  reported 1 and 3 attempts. Each of those calls could be a paid model call. `createDurableCascadeStep()`
  changes in the same way.

  `attempts` in the result and in the events is now the number of calls. One exception remains: if
  Workflows itself is interrupted during a call, it can repeat that call without counting it.

- d2dc973: `ai-props/client` now loads in Node and in browsers. It imported `cloudflare:workers` through `ai-props/rpc`, although it only needs `fetch`. Both entry points export the same names as before.
- a0a91d4: `recordStep()` keeps the `actor` and `action` that you give it in the step, so the steps of a cascade show them. It ignored them before.
- 964d999: `encounteredBackpressure` in the stats of `createStreamingRenderer()` tells whether the stream had to wait for its reader. It was always `false`.

### Patch Changes

- 0a22120: **Security fix:** `compileMDX` no longer runs code from the MDX text. It used to pass the first
  `export const NAME = {...}` to `new Function`, so MDX written by a model or a user could run any
  code. Cloudflare Workers block `new Function`, and there the metadata was silently lost.

  - Only `export const metadata` is read, as a data literal, in every runtime. Nested objects,
    comments, trailing commas and template literals without substitutions work.
  - **Behavior change:** `metadata` that is not a data literal, such as `{ date: new Date() }`, now
    rejects with an error that gives the line and column. The key `__proto__` also rejects.
  - A `metadata` export that spans several lines no longer leaves text in the output.
  - `throw new Error` is rejected only inside an MDX expression. Prose, code samples and strings that
    contain those words now compile.
  - The key `__proto__` in frontmatter, in component attributes, or in a schema or props sent over RPC
    now rejects. It used to replace the prototype of the result, so `frontmatter.admin` could read a
    value that the page never set. `constructor` and `prototype` stay ordinary keys.
  - `compileMDX` removes whole `import` and `export` statements, however many lines they take. Before,
    only the first line went and the rest leaked into the output. Lines of prose and code samples that
    begin with `import` or `export` are now kept.

- 68a8cf2: `streamMDXWithProps` from `ai-props/streaming` no longer hangs. With `chunkSize`, `highWaterMark` or
  `onProgress` set, the stream stalled when a line of the output did not fill a chunk.
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [e5cb12d]
- Updated dependencies [e3d7b90]
- Updated dependencies [4ad7d69]
- Updated dependencies [7e2f778]
- Updated dependencies [b786a06]
- Updated dependencies [9ad0290]
- Updated dependencies [5eb3335]
- Updated dependencies [2d75655]
- Updated dependencies [af0e825]
- Updated dependencies [ad9b848]
- Updated dependencies [c770190]
- Updated dependencies [b6bd84a]
- Updated dependencies [6865a56]
- Updated dependencies [aeb7af9]
- Updated dependencies [229613c]
- Updated dependencies [34dfc81]
- Updated dependencies [761e422]
- Updated dependencies [9c24bfc]
- Updated dependencies [ce597e1]
- Updated dependencies [dd7db83]
- Updated dependencies [1ea342e]
- Updated dependencies [42f1346]
- Updated dependencies [0668de3]
- Updated dependencies [4c44614]
- Updated dependencies [a1febeb]
- Updated dependencies [98bfc10]
- Updated dependencies [9da2177]
- Updated dependencies [45cd3a0]
- Updated dependencies [07f4749]
- Updated dependencies [60c88dc]
- Updated dependencies [c965add]
- Updated dependencies [0abd67f]
- Updated dependencies [d6de626]
  - ai-functions@2.6.0
  - ai-providers@2.6.0
  - language-models@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - ai-providers@2.5.0
  - language-models@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - ai-providers@2.4.0
  - language-models@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
- Updated dependencies [2787830]
  - ai-functions@2.3.0
  - language-models@2.3.0
  - ai-providers@2.3.0

## 2.1.3

### Patch Changes

- Documentation and testing improvements

  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

- Updated dependencies
  - ai-functions@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-functions@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.1
