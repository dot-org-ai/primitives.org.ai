# Atomic owner batches

One private `mutateBatch(route, commands, generation)` RPC can submit 1 to 64 commands to one physical SQLite owner. The feature is disabled by default. Enable it only on a subclass whose gateway authenticates and checks the entire request.

```ts
protected override get maxBatchSize() {
  return this.env.DEFINITION.batch === true ? 64 : 0
}
```

At the gateway, require write permission and explicit current generation. Resolve the single authorized scope and owner through the registry. Verify that every type and ID routes to this owner, inject the authenticated actor and session on every command, then perform the same external write and recovery checks as a single command. Reject mixed routes before forwarding. Never pass an arbitrary client route into the DO.

```ts
const receipts = await stub.mutateBatch(route, commands, route.gen)
```

The DO obtains one external grant, arms the durable delivery alarm before committing and checks the physical route and fence again inside the synchronous transaction. It accepts at most 512 KiB of UTF-8 JSON command input. Generated version and receipt payloads together are capped at 1 MiB because a small patch can inherit large state. Keep normal gateway request limits and use backpressure.

## Transaction and retry semantics

- The commands execute in order. Expected record versions and expected owner heads apply to the state after earlier new commands in the same transaction. A replay returns its original receipt without advancing the current head. Two identical entries can return the same receipt. Count their unique commit once.
- Every fresh command has a separate immutable history row, digest chain position and idempotency receipt. Links and reserved orders are applied in sequence. Only the final document pointer is written once per changed record. The synchronous hook runs for each new row after all pointer writes and can abort the entire transaction. Keep external side effects out of that hook.
- A conflict, rollback, oversize payload or exhausted backlog credit leaves all prior commits intact and no new changes visible. Retries still work at the backlog cap. A rollback can cause a harmless alarm wake. Send acknowledgements do not release backlog credit.
- After a lost response, retry the same commands with the same action IDs, steps, idempotency keys, actor and generation. The authenticated session may renew. Partial overlap with an earlier successful submission is safe. A changed intent on an existing key aborts the transaction. Do not automatically split a rejected batch into separately committed commands.
- To roll back the feature, disable batch admission at the gateway and owner. Existing receipts, journal positions, delivery and direct reads use the single-command format. Resolve any ambiguous in-flight responses against those receipts before resuming unrelated writes.

## Reproduce the local measurements

Run `npm run build`, `npm run typecheck` and `npm run test:owner` in this package. The test named `cursor counts for 64 writes and a full replay` compares sequential single RPCs with one batch against separate fresh SQLite DOs. It repeats the identical inputs, verifies every receipt and chain position and checks that the retry writes no rows. It uses a second observation of unchanged state to subtract the SQL reads and grant for the first observation.

The table records one local workerd run. It excludes delivery, registry storage, remote network, independent projection and authorized query costs. Milliseconds cover only this isolated RPC loop, so tiny values are noisy.

| Workload | Calls | SQL statements | Cursor reads | Cursor writes | Grants | Elapsed ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 64 distinct records | 64 | 513 | 257 | 257 | 64 | 100 |
| 64 distinct records | 1 | 200 | 5 | 257 | 1 | 8 |
| 64 edits to one record | 64 | 513 | 383 | 257 | 64 | 98 |
| 64 edits to one record | 1 | 135 | 5 | 194 | 1 | 4 |
| Replay distinct records | 64 | 256 | 320 | 0 | 64 | 92 |
| Replay distinct records | 1 | 67 | 131 | 0 | 1 | 4 |
| Replay one record | 64 | 256 | 320 | 0 | 64 | 80 |
| Replay one record | 1 | 67 | 131 | 0 | 1 | 5 |

The pre-change control had the same single-RPC SQL counts. Batching removed 63 grants. It removed 63 pointer writes only when all edits hit the same record. Every fresh journal entry still writes the base row and two uniqueness indexes. The distinct-record path therefore has no observed write-volume gain.

For a matched end-to-end comparison include time waiting to fill a batch, preserve arrival order, and count retries only in spend. Verify all source heads, replay and both graph directions across compaction and failures. This sample establishes no sustained capacity, billing or commit-to-query result.
