---
'autonomous-startups': minor
---

Reopen a long startup history from a snapshot and read only the events after it. `sqliteJournal` stores one every 256 events by default, bound to the exact revision and history digest. Unreadable snapshots fall back to a full replay, and an intact one that contradicts the history refuses to open. Existing journals upgrade on their next open. `verifyOrganization` replays every event and checks the stored snapshots. The franchise entry point now needs a runtime with `node:crypto`.
