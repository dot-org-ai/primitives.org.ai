---
'digital-tools': minor
---

**Breaking:** an error of a service is no longer an empty list or `false`. No access, a rate limit or no network looked like no records.

- **Lists:** `listMessages()`, `searchMessages()`, `listChannels()` and `listMembers()` of Slack throw, and so do `listCalendars()`, `listEvents()` and `findAvailability()` of Google Calendar.
- **`listCalendars()` and `listEvents()` of Cal.com** throw for a 404. They gave an empty list.
- **`findAvailability()` of Google Calendar** also throws if Google cannot read one of the calendars. It called that person free.
- **`listMembers({ channel })` of Slack** throws if it cannot look up a member. It left the member out.
- **`getPresence()` of Slack** throws. It said `away`.
- **`listDomains()` and `verifyDomain()` of Resend** throw. They gave an empty list and `verified: false`.
- **`list()` and `getStatus()` of Twilio** throw. They gave an empty list and the status `queued`.
- **`createDeal()` of HubSpot** links the deal to the contact and the company in the request that creates it, and throws if HubSpot refuses. It made the deal without the link and only logged a warning. The company becomes the primary one of the deal.
- **`createChannel()` of Slack** throws if it created the channel but could not set its topic or description. It said nothing. The error has the ID of the channel as `channelId`.
- **Changes that return `true` or `false`** return `false` only if the record does not exist. This is for delete, close, send, void, merge, move and similar methods of Slack, Google Calendar, Cal.com, Google Sheets, Shopify, Stripe, Todoist, Linear, Notion, Mailchimp, GitHub, Zendesk, Typeform, Cloudinary, S3, Google Meet, Teams and Zoom. `track()`, `identify()` and `alias()` of Mixpanel still return `false` for each error.

Also fixed:

- `deleteEvent()` of Google Calendar and `delete()` of Google Sheets returned `false` when they had deleted it. `deleteMeeting()` of Google Meet, Teams and Zoom, and `endMeeting()` and `updateMeeting()` of Zoom, threw when they had worked.
- `copy()` and `move()` of S3 throw if S3 answers with the status 200 and an error in the text. `move()` then deleted the source if an older file was at the destination, although nothing was copied.
- `move()` of S3 keeps a file whose source and destination are the same. It could delete the file.
- `delete()` of Cloudinary finds videos and raw files. It looked only for an image. It now makes three requests to find the type before it deletes. As before, it looks only at assets of the delivery type `upload`, so it returns `false` for private and authenticated ones.
- **Breaking:** `delete()` of Cloudinary throws and deletes nothing if assets of several types have the ID. It deleted the image.
- **Breaking:** `deleteSheet()` and `renameSheet()` of Google Sheets take a text for the name of a sheet and a number for its ID, as `getSheet()` does. A sheet with the name `2024 plan` was taken for the ID 2024. The `id` of a sheet is a text, so pass `sheet.name`, which works with `xlsx` too. For an ID, they now make one more request.
- The errors of Twilio no longer name the account SID. Twilio's text for a 404 can have it.
- If `createInvoice()` of Stripe or `createCampaign()` of Mailchimp fails after it created the record, the error has its ID as `invoiceId` or `campaignId`.
- Linear names the HTTP status if an answer has no data. The error was `Cannot read properties of undefined`.
- `react()` and `archiveChannel()` of Slack return `true` if it is already so.
- An error text that has `404` in it by chance, such as `request 8404-1`, no longer counts as a missing record. This also gave `null` for a task, an audience, a campaign, a page or a meeting, and an empty list for the participants and recordings of Zoom.
- `deleteEvent()` of Cal.com throws if the event type needs a reason for the cancellation. The method has no place for one, so cancel such a booking at Cal.com.
