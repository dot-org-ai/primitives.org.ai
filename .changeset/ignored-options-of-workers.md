---
'digital-workers': minor
---

These options now work. They were accepted and had no effect:

- `timeout` of `fanIn()`.
- `maxTokens` and `temperature` of `generate()`, and `language` for the type `code`, unless the target has a `generate` of its own.
- `primaryColor` of the email templates, in the default styles. A color with `<`, `>`, `{`, `}`, `;` or `\` throws, because it could add HTML to the email, and so does one with `url(` or an image function, which could load an image from outside.
- `threadId` of a message with the Slack transport, for the `ts` of the message to answer to. `sendApprovalRequest()` has `threadTs` too.
- `attachments` of an email with the Resend provider.

**Breaking:** the Slack transport sends nothing and gives a failed result for a `threadId` that is not the `ts` of a Slack message. It ignored it and sent the message. The ID of the request, which `ask()` and `approve()` use, is still fine. A `ts` belongs to one channel, so with several recipients it gives a failed result too.

**Breaking:** `footerText` of the email templates is text: HTML in it is shown and not interpreted. `styles` still goes into the email as it is, so it must come from someone you trust.

**Breaking:** `EmailTransport` throws if `provider` is `sendgrid`, `ses`, `smtp` or `custom` and there is no `customProvider`. It sent the email with Resend. The types no longer have options which did nothing: `correlationId` of `requestFromAgent()`, which finds the response by the ID of the request, `timeout` of `spawn()`, `logoUrl` of the email templates, and `appId` and `defaultChannel` of the Slack transport.
