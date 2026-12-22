---
"digital-objects": minor
---

**Breaking:** callers can no longer choose the namespace. The HTTP handler for the
`NS` Durable Object opened whichever namespace the caller put in `?ns=`, so anyone
who could reach the Worker could read and change every namespace. It now serves
only the namespace in the new `NS_NAMESPACE` variable.

**Action required.** Until the namespace is set, every request fails with
`500 NAMESPACE_NOT_CONFIGURED`. Object names have not changed, so no data moves.

- For one namespace, set `NS_NAMESPACE` to the name you already use. If callers
  never sent `ns`, that is `default`.
- For several, authenticate each caller in your own handler and call the new
  `fetchNamespace(request, env, { namespace, authorize })` from
  `digital-objects/ns`. The `authorize` check runs on every request.

An `ns` parameter that differs from the granted namespace is refused with
`403 NAMESPACE_DENIED`. `NSClient` sends `ns` only when you give it a `namespace`,
where it used to send `default`.

`DigitalObjectsWorker` had the same fault. `open()` now serves `NS_NAMESPACE` and
refuses any other name, and `DigitalObjectsService` takes a
`{ namespace, authorize }` grant instead of a name. `digital-objects/ns` now also
exports the default handler. The README describes the upgrade.
