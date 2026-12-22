---
'digital-workers': minor
---

**Action required if one process serves several customers.** Pass each customer's transports to
every call: `notify(target, message, { transports })`. If you do not, nothing fails, but
messages keep going out through the transport that was registered last, which can be the email
or Slack account of another customer. Processes with a single tenant need no change.

`notify`, `ask`, `approve` and their variants accept `transports`, a map of handlers. They then
use nothing else, and throw if it is `undefined`. To fill one, pass a registry to
`transport.register(registry)`, `registerSlackTransport(config, registry)` or
`registerTransport(name, handler, registry)`. `getTransportHandler`, `hasTransport`,
`listTransports`, `sendViaTransport` and `sendToMultipleTransports` take a registry as their
last argument. If you leave it out, all of these use the registry shared by the process, as
before. If you pass `undefined`, they throw.
