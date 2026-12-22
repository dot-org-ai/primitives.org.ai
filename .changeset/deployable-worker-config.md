---
"digital-objects": minor
---

Export `NS` from `digital-objects/worker`, so that one import supplies both the RPC
service and the Durable Object class. The package's own `wrangler.jsonc` now
deploys. It bound a class that its entry point did not export, and it bound
`DigitalObjectsWorker`, which is not a Durable Object.

**Check your own migration.** Earlier documentation and the package's configuration
registered `NS` under `new_classes`. `NS` needs `new_sqlite_classes`: without it,
every request fails, so such a deployment never stored any data. Changing the entry
of a migration that is already applied has no effect, and Cloudflare cannot convert
a class. If `NS` is the Worker's only class, delete the Worker and deploy it again.
Otherwise export it under a new name, `export { NS as Namespace }`, and register
that name in a new migration under `new_sqlite_classes`.

Deployments that already use `new_sqlite_classes` are not affected. Keep your
existing migration tags.
