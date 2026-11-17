---
'ai-database': minor
---

What three cascades over the gate had to work around (APIs.Directory's reconcile, light check and work-side join), fixed in the package.

- **Per-proposal options.** `proposal.choice` gives one proposal its own options and question; `choice.options` may be a function of the proposal or `'retrieved'` (its k nearest pool records, a key or name match first), so a closed-choice question can be asked about each proposal's own candidates.
- **Directed choice.** `choice.relations` (`directedOptions`) offers each relation both ways; the decision records `relation` and `direction`. Listed options are not pool records: they need no record in the store and no entity-id form.
- **Retrieval filters.** `allow(proposal, candidateId)` limits what a proposal may meet before the nearest k are taken, for retrieved candidates, key and name matches and options; a custom `retrieve` receives it. `vectorRetriever` retrieves over vectors held outside the provider.
- **Bulk resolve.** `adjudicator.resolveMany` decides a list side by side against a closed pool; two calls in flight for one proposal share a decision; judge calls in flight are held against `maxUsd` together.
- **Bulk extraction.** `createStepRunner`, and `runStep` with `concurrency` and `onError: 'continue'`: an outcome per object (done, failed, deferred), a worst-case hold for calls in flight, an early stop, an offline stand-in, and a log key the caller can set.
