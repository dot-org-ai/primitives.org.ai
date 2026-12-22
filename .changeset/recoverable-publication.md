---
"services-as-software": minor
---

Recover a service publication interrupted between its two repository writes.
The runtime unit now carries the listing it was written for, and
`Service.recoverPublication(serviceRef)` finishes the listing write from any
process. Retrying a failed `service.publish()` replaces the same pair instead
of leaving an orphaned unit.

Compatibility: existing records load unchanged. A unit orphaned by an earlier
version has no stored listing, so verify and publish that service again. Each
new runtime unit is larger by one listing.
