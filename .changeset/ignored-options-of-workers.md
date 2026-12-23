---
'digital-workers': minor
---

These options now work. They were accepted and had no effect:

- `timeout` of `fanIn()`.
- `maxTokens` and `temperature` of `generate()`, and `language` for the type `code`.
- `primaryColor` of the email templates, in the default styles.
- `attachments` of an email with the Resend provider.

**Breaking:** `EmailTransport` throws if `provider` is `sendgrid`, `ses`, `smtp` or `custom` and there is no `customProvider`. It sent the email with Resend. The types no longer have options which did nothing: `correlationId` of `requestFromAgent()`, which finds the response by the ID of the request, `timeout` of `spawn()`, `logoUrl` of the email templates, and `appId` and `defaultChannel` of the Slack transport.
