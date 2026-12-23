---
"digital-tools": minor
---

Every ID in `allProviders` now resolves after `registerAllProviders()`. **Breaking:** seven advertised IDs did not match their adapters and now use the registered IDs: `tasks.todoist`, `project-management.linear`, `development.github`, `crm.hubspot`, `ecommerce.shopify`, `forms.typeform` and `video-conferencing.zoom`. Mailchimp is now registered and advertised as `marketing.mailchimp`.

**Breaking:** adapters no longer offer operations they cannot perform. Google Meet and Teams drop `endMeeting`, which deleted the meeting, along with `getParticipants` and `getRecordings`, which always returned an empty list. Jitsi drops the same three; its `endMeeting` changed only a local record. The in-memory XLSX adapter drops `export`, which returned JSON, and `import`, which ignored the file. Its description no longer claims SheetJS file support. All of these are optional in the provider interfaces, so check that an operation exists before calling it.

Signed output now carries a real signature. Cloudinary `getUrl({ signed: true })` returns a signed delivery URL, and rejects `expiration`, which such URLs cannot enforce. Jitsi issues HS256 tokens that last until an hour after the planned end of the meeting. Each token is limited to its own room and grants no moderator rights or host identity, because `joinUrl` is shared with participants. The adapter does not issue a moderator token, since `MeetingData` has no separate field for a host URL. When `jwtSecret` is set, Jitsi now requires `jwtAppId`, because the server checks it as the token issuer. `jwtAudience` and `jwtSubject` are optional and default to the app ID and the server hostname.
