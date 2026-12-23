---
'services-as-software': minor
'digital-objects': minor
'ai-database': minor
'language-models': patch
---

Results that nobody produced are no longer reported.

**Breaking:** in `services-as-software`, an agentic step with `mode: 'supervised'` emits no `evaluator-signoff` event with the verdict `advisory`, because nobody supervised it. The `delivered` event has `notReviewed: true` then. The verdict of an `EvaluatorPanel` has `estimated: true` if a model call reported neither its cost nor its tokens.

**Breaking:** `DO()` of `digital-objects` throws where it returned a stand-in or did only log:

- `call()` rejects for a generative function. It returned an object with `_generate: true`. Read the definition from `functions[name]` and give it to a model yourself.
- `$.cascade()` and `$.search()` reject, and `$.emit()` throws. An event handler runs after the record is stored. If it stops at one of these, `create()`, `put()` and `delete()` still succeed, and the console gets a warning. The rest of the handler does not run. The same holds for any other error of an async event handler, which was an unhandled rejection. A promise that a handler returns is now followed, so a lazy one starts. Any other error of a handler that is not async still reaches the caller, although the record is stored.
- A function that `DO.parse()` read from text throws when it is called. It returned an object with `_execute: true`. `bind()` throws for a parsed migration and does not record its version. If an earlier version bound a parsed definition, its migrations are recorded but never ran. Run them once yourself. A parsed event handler is skipped with a warning in the console.

`toJSON()` of a parsed definition gives the text of its functions again, and not the source of a wrapper.

**Breaking:** in the memory provider of `ai-database`, vectors from a word table no longer replace the embeddings of an `embeddingProvider`, or of ai-functions with `useAiFunctions`, when these fail. A semantic or hybrid search throws, and so does `create()` when it must search for a `~>` or `<~` field. A record is stored without an embedding, and the logger gets a warning. A semantic search does not find that record until you update it while the provider works. A hybrid search finds it only by its words.

**Breaking:** `db.generate()` of `ai-database` asks a model for the described fields and required relations that `data` leaves out, as `db.Post.create()` does, and throws if the model fails. Before, it stored only `data`. A field with only a type, such as `'string'`, stays empty. With a `count` above 1 it creates the records one after another and returns an array. If one fails, the earlier ones stay, and it throws a `PartialGenerationError` with them in `created`. It throws for a type that is not in the schema.

`language-models` has the list price of Gemini 3 Flash on Vertex: $0.50 and $3 for a million tokens, and half of that in a batch. It had the price of Gemini 3.1 Flash-Lite, which is half as much.
