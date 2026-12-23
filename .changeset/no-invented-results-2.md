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
- `$.cascade()` and `$.search()` reject, and `$.emit()` throws. `create()` does not wait for a handler, so a handler that does not catch the error of `$.cascade()` causes an unhandled rejection.
- A function that `DO.parse()` read from text throws when it is called. It returned an object with `_execute: true`. `bind()` throws for a parsed migration and does not record its version. A parsed event handler is skipped with a warning in the console.

`toJSON()` of a parsed definition gives the text of its functions again, and not the source of a wrapper.

**Breaking:** in the memory provider of `ai-database`, vectors from a word table no longer replace the embeddings of an `embeddingProvider`, or of ai-functions with `useAiFunctions`, when these fail. A semantic or hybrid search throws. A record is stored without an embedding, so such a search does not find it, and the logger gets a warning.

**Breaking:** `db.generate()` of `ai-database` asks a model for the fields that `data` leaves out, as `db.Post.create()` does, and throws if it cannot. It stored only `data`. With a `count` above 1 it creates that many records and returns an array. It throws for a type that is not in the schema.

`language-models` has the list price of Gemini 3 Flash on Vertex: $0.50 and $3 for a million tokens, and half of that in a batch. It had the price of Gemini 3.1 Flash-Lite, which is half as much.
