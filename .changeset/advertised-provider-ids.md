---
"digital-tools": minor
---

Every ID in `allProviders` now resolves after `registerAllProviders()`. Seven advertised IDs did not match their adapters and now use the registered IDs: `tasks.todoist`, `project-management.linear`, `development.github`, `crm.hubspot`, `ecommerce.shopify`, `forms.typeform` and `video-conferencing.zoom`. Mailchimp is now registered and advertised as `marketing.mailchimp`.

Adapters no longer offer operations they cannot perform. Google Meet and Teams drop `endMeeting`, which deleted the meeting, along with `getParticipants` and `getRecordings`, which always returned an empty list. Jitsi drops `getParticipants` and `getRecordings`. The in-memory XLSX adapter drops `export`, which returned JSON, and `import`, which ignored the file. All of these are optional in the provider interfaces, so check that an operation exists before calling it.
