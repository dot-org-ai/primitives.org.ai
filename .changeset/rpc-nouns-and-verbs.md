---
'digital-objects': minor
---

`DigitalObjectsService` has `getNoun()`, `getVerb()`, `listNouns()`, `listVerbs()` and
`deleteAction()`. Helpers that take a provider, such as `createDBProviderAdapter()`,
`exportJSONL()`, `createSnapshot()` and `createDigitalObjectsAdapter()` in `ai-workflows`, call them
and failed over RPC. `DigitalObjectsAPI` lists them too, so a client of your own that implements
that type must add them.
