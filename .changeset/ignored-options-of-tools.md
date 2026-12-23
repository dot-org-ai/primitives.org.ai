---
'digital-tools': minor
---

**Breaking:** a provider throws if you set an option that it does not support, before it sends anything. It ignored such an option, so that a filter gave wrong records and an `offset` the first page again. The error names the options. The types of the options are for all providers, so they still have them.

- `offset` is refused by the providers whose lists go on with a `cursor`: Slack, Twilio, Google Sheets, Cloudinary, Stripe, Zendesk, Linear, Notion, HubSpot, Shopify, GitHub, Zoom, Google Meet, Teams, Google Calendar, Cal.com and S3, and by `getResponses()` of Typeform. `cursor` is refused by those that take an `offset`: Mailchimp, Todoist, XLSX and the search of Slack.
- Filters: `status` of Stripe payments, `ownerId` and `company` of HubSpot contacts, `stage`, `ownerId`, `minValue` and `maxValue` of HubSpot deals, `type` of Linear issues and Teams meetings, `sprintId` of a Linear search, `channels`, `users`, `since` and `until` of a Slack search, `filters` and `orderBy` of a Mixpanel query.
- Data: `metadata`, `trackOpens` and `trackClicks` of Resend, and in a batch also `attachments`; `attachments` of Slack; `invoiceId` of a Stripe payment; `templateId` of Mailchimp; `duration` of a HubSpot activity; `compareAtPrice` of a Shopify product with `variants`; `description`, `submitOnce` and `validation` of a Typeform form; `locale`, `timeZone`, `rowCount` and `columnCount` of XLSX.
- Cal.com: `reminders`, `recurrence` and `conferenceData` of an event, `singleEvents` and `orderBy` of a list, and in an update also `location` and `attendees`. An update needs `start` and `end` together.
- Updates of what a provider only takes at the creation: `price`, `compareAtPrice`, `sku`, `inventory` and `variants` of a Shopify product; `customerId`, `lineItems` and `currency` of a Stripe invoice; `contactId` and `companyId` of a HubSpot deal; `templateId` of Mailchimp; `content`, `parentId` and `spaceId` of a Notion page; `projectId` and `parentId` of a Todoist task; `type` of a Linear issue.
- Meetings: `settings` of Google Meet, Teams and Jitsi, `password` of Google Meet and Teams, `agenda` and `timezone` of Teams.
- A tag of Resend with anything but ASCII letters, digits, `_` and `-`, because Resend refuses the email.

These options now work: `tags` of Resend, which it refused because they had no value (it is now `true`), `sendAt` of a Resend batch, `sprintId`, `parentId` and `labels` of `updateIssue()` of Linear, `requesterId` of `updateTicket()` of Zendesk, `duration` without `startTime` in an update of a Google Meet or Teams meeting, `since` and `until` of Stripe invoices and payments, `mediaUrls` of `send()` and the `cursor` of Twilio, `inclusive` of Slack messages, `sprintId` of Linear issues, `compareAtPrice` and `collection` of Shopify, `headers` of SendGrid, `headers` and `tags` of a Resend batch, `recursive: false` of S3, `offset` of Jitsi, and the `cursor` of Typeform forms, whose `nextCursor` skipped a page. The lists of Shopify give a `nextCursor`, and send it without the filters, which Shopify refuses beside it.

The tool `web.parse-html` has no `selector` any more, and `communication.slack.send` no `unfurlLinks`. Both had no effect. `parseHtml` throws if it gets a `selector`.
