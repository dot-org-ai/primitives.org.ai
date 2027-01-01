# digital-tools

## 2.7.0

### Minor Changes

- a17de3d: The Cal.com provider uses version 2 of the API. Cal.com shut down version 1 on April 8, 2026, so no call of the provider worked. Your API key stays the same. If you set `baseUrl`, it must now end in `/v2`.

  - **Breaking:** `updateEvent()` only moves a booking. It needs `start` and `end`, refuses `summary` and `description`, and returns the new booking, which has another `id`.
  - **Breaking:** `findAvailability()` throws, as version 2 gives no busy times for an event type.
  - **Breaking:** `listCalendars()`, `getCalendar()`, `listEvents()` and `getEvent()` throw if Cal.com refuses the request. They returned an empty list or `null`. For an id that does not exist, `getCalendar()` and `getEvent()` still return `null`.
  - **Breaking:** `listCalendars()` refuses a `cursor`, as Cal.com returns all event types at once. `primary` is always `false`.
  - `createEvent()` and `updateEvent()` read the event type first, and throw before they book if it does not allow the time between `start` and `end`.
  - `createEvent()` sends the `summary` and the `description` in the title and notes fields of the event type. Cal.com decides the title of the booking, so read `summary` from the result.
  - `listEvents()` returns a `nextCursor`. A booking that waits for a confirmation is `tentative`, and one that was rejected is `cancelled`.
  - `htmlLink` is only there without a `baseUrl` of your own.

- e7d1b4e: Providers send what the services require today:

  - Resend and GitHub get a `User-Agent`. They refuse a request without one, and `fetch` in Cloudflare Workers sends none.
  - Slack gets a form in place of JSON for `getChannel()`, `listChannels()`, `searchMessages()`, `getMember()`, `listMembers()` and `getPresence()`. Slack ignores JSON there, so the ID, the query and the limit did not arrive.
  - Shopify is asked for version `2026-10` of its API. It no longer serves `2023-10`, and answered with its oldest version instead.
  - `createInvoice()` of Stripe sends the price of a line as `unit_amount_decimal`. Newer versions of the Stripe API do not know `unit_amount` there.
  - Stripe is asked for version `2025-02-24.acacia` of its API, which has the fields that the provider reads. It used the version of your account, where `tax` of an invoice and `invoiceId` of a payment can be missing.
  - `createInvoice()` and `updateInvoice()` of Stripe set `collection_method` to `send_invoice` if you give a `dueDate`. Stripe refuses a due date without it. Such an invoice is sent to the customer to pay, and not charged to a stored payment method.
  - **Breaking:** `createPayment()` of Stripe does not use payment methods that send the customer to another page. They need a URL to come back to, which the provider cannot send.

- 16bb338: The default console logger of `ai-functions` and `createConsoleLogger()` of `@org.ai/types` print only the name, message, stack, code, status (or `statusCode`), cause and inner errors of an error. They printed every field, and an HTTP client puts the headers of the request there. If an address in one of the texts has a login, that is left out too. A logger that you pass still gets the whole error.

  For a thrown value that is not an `Error`, `createConsoleLogger()` prints the text of `thrownMessage()`.

  Of one error, at most 10 inner errors are printed, 5 levels deep and 50 errors in all. A text after them says how many are left out. `@org.ai/types` exports this as `printableError()`.

  `ai-functions` and the HubSpot and Mixpanel providers of `digital-tools` log a thrown value that is not an `Error` as an `Error` with that value as its `cause`. These providers log to the logger of `ai-functions`, so `configureLogger()` applies to them too.

- 9ee97e4: **Breaking:** an error of a service is no longer an empty list or `false`. No access, a rate limit or no network looked like no records.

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

- 9439d48: `logActivity()` and `listActivities()` of HubSpot use the calls, emails, meetings, notes and tasks of HubSpot. They used an object `engagements`, which the documentation of HubSpot does not have.

  - **Breaking:** the access token needs the scopes of these five objects, or `listActivities()` throws. For the text of an email, HubSpot also asks for `sales-email-read`.
  - **Breaking:** `logActivity()` needs a `dueDate` for a task, because HubSpot requires one. For the other types, it refuses a `dueDate`.
  - **Breaking:** the results have no `completedAt`, because HubSpot documents no such property.
  - `logActivity()` keeps the `body` of a call, a meeting and a task. It dropped it. A note has no subject at HubSpot, so your `subject` becomes the first line of its text.
  - `logActivity()` links the activity to the contact in the same request. When the link failed before, the activity stayed without a contact and only a warning was logged.
  - `listActivities()` gives all activities, also when there are several pages, and throws if it cannot read one. It left such an activity out.

- b32e79f: **Breaking:** a provider throws if you set an option that it does not support, before it sends anything. It ignored such an option, so that a filter gave wrong records and an `offset` the first page again. The error names the options. The types of the options are for all providers, so they still have them.

  - `offset` is refused by the providers whose lists go on with a `cursor`: Slack, Twilio, Google Sheets, Cloudinary, Stripe, Zendesk, Linear, Notion, HubSpot, Shopify, GitHub, Zoom, Google Meet, Teams, Google Calendar, Cal.com and S3, and by `getResponses()` of Typeform. `cursor` is refused by those that take an `offset`: Mailchimp, Todoist, XLSX and the search of Slack.
  - Filters: `status` of Stripe payments, `ownerId` and `company` of HubSpot contacts, `stage`, `ownerId`, `minValue` and `maxValue` of HubSpot deals, `type` of Linear issues and Teams meetings, `sprintId` of a Linear search, `channels`, `users`, `since` and `until` of a Slack search, `filters` and `orderBy` of a Mixpanel query.
  - Data: `metadata`, `trackOpens` and `trackClicks` of Resend, and in a batch also `attachments`; `attachments` of Slack; `invoiceId` of a Stripe payment; `templateId` of Mailchimp; `duration` of a HubSpot activity; `compareAtPrice` and `inventory` of a Shopify product with `variants`; `description`, `submitOnce` and `validation` of a Typeform form; `locale`, `timeZone`, `rowCount` and `columnCount` of XLSX.
  - Cal.com: `reminders`, `recurrence` and `conferenceData` of an event, `singleEvents` and `orderBy` of a list, and in an update also `location` and `attendees`. An update needs `start` and `end` together.
  - Updates of what a provider only takes at the creation: `price`, `compareAtPrice`, `sku`, `inventory` and `variants` of a Shopify product; `customerId`, `lineItems` and `currency` of a Stripe invoice; `contactId` and `companyId` of a HubSpot deal; `templateId` of Mailchimp; `content`, `parentId` and `spaceId` of a Notion page; `projectId` and `parentId` of a Todoist task; `type` of a Linear issue.
  - Meetings: `settings` of Google Meet, Teams and Jitsi, `password` of Google Meet and Teams, `agenda` and `timezone` of Teams.
  - A tag of Resend with anything but ASCII letters, digits, `_` and `-`, because Resend refuses the email.

  These options now work: `tags` of Resend, which it refused because they had no value (it is now `true`), `sendAt` of a Resend batch, `sprintId`, `parentId` and `labels` of `updateIssue()` of Linear, `requesterId` of `updateTicket()` of Zendesk, `duration` without `startTime` in an update of a Google Meet or Teams meeting, `since` and `until` of Stripe invoices and payments, `mediaUrls` of `send()` and the `cursor` of Twilio, `inclusive` of Slack messages, `sprintId` of Linear issues, `compareAtPrice` and `collection` of Shopify, `headers` of SendGrid, `headers` and `tags` of a Resend batch, `recursive: false` of S3, `offset` of Jitsi, and the `cursor` of Typeform forms, whose `nextCursor` skipped a page. The lists of Shopify give a `nextCursor`.

  The tool `web.parse-html` has no `selector` any more, and `communication.slack.send` no `unfurlLinks`. Both had no effect. `parseHtml` throws if it gets a `selector`.

- 4b5fad5: Breaking: `defineTool()` takes more schemas as an object, so the handler gets the object itself and no longer `{ input }`. These are schemas with `properties` but no `type`, an object with `type: ['object']`, a `$ref` to an object, an `allOf` of objects, a choice (`anyOf`, `oneOf`, a Zod union) between objects, and an object that allows no properties. If a handler of such a tool reads `input.input`, read `input`. The parameters of a choice are the fields of all its objects, and only those that each of them requires are required.

  Any other input, such as a list, is still the parameter `input`. So is a dictionary, and any of the schemas above if an object in it can have names that the schema does not list, because `additionalProperties` or `patternProperties` allows them or it has no `properties`. As before, a schema with `type: 'object'` and `properties` gives only those properties as parameters.

  A schema also stays `input` if its `$ref`, `allOf` and choices are more than 200 levels deep, or if there are more than 10,000 of them to read. Levels of properties do not count.

  References in the parameter `input` such as `#` and `#/items` now point to that parameter. `$recursiveRef` there throws; use `$ref`. In a schema whose `$schema` is draft 7 or older, what stands beside a `$ref` does not count.

- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

- 8156d9e: These providers send no value in place of one that you did not give:

  - **Breaking:** `createEvent()` of Cal.com throws before the request if there are no `attendees`. It booked for `guest@example.com`. It now also sends the attendees after the first, as guests.
  - `track()` and `page()` of Mixpanel send an event without `userId` and `anonymousId` as an event of no user. They sent the user `unknown`, which Mixpanel does not allow.
  - `createProduct()` of Shopify leaves the vendor to Shopify. It sent `Default`.
  - **Breaking:** `createInvoice()` of Stripe throws before the request without a `currency`, and the type needs one. It billed in US dollars.
  - `createEvent()` of Cal.com sends the address of the first attendee as their name. It sent the `summary` as the name.
  - **Breaking:** `logActivity()` of HubSpot throws for a missing or unknown `type`. It stored a note.
  - Google Meet sends a time zone only if you give one or the meeting has one. It sent `UTC`.

  These results no longer have a value that the service did not give, so the fields are now optional in the types:

  - **Breaking:** `paymentMethod` of a payment. Stripe returned `unknown`.
  - **Breaking:** `createdAt` of a CRM contact, deal and activity, and `updatedAt` of a contact and deal. HubSpot returned the time of the call.
  - **Breaking:** `hostId` of a meeting. Jitsi returned `default-host` if you configured none, and Teams and Google Meet an empty text if the service named none.
  - **Breaking:** `type` of a CRM activity. HubSpot returned `note`.
  - **Breaking:** `timeZone` of a calendar. Cal.com returned `UTC`.
  - **Breaking:** `currency` of an order. Shopify returned `USD`.
  - **Breaking:** `lastModified` of a file. S3 returned the time of the call, and always did for `upload()` and for folders.
  - **Breaking:** `createdAt` of a comment on a ticket, and `createdAt` and `updatedAt` of a report. Zendesk and Mixpanel returned the time of the call.

  A date that is empty at the service is now missing in the result:

  - `dueDate` and `paidAt` of a Stripe invoice were in 1970, so a draft looked paid. `tax` was 0.
  - `closeDate`, `wonAt` and `lostAt` of a HubSpot deal were in 1970, so an open deal looked won and lost. So were `dueDate` and `completedAt` of an activity. `value` and `probability` of a deal were `NaN`.
  - `startTime` of a Zoom meeting was in 1970. `leaveTime` of a participant, and `solvedAt` of a Zendesk ticket, were no valid date.

- db0417d: `toMCP()` and `listMCPTools()` keep what a JSON Schema for the input of a tool says beside its `properties` and `required`, such as `anyOf`, `additionalProperties` or `$defs`. They dropped it, so a client did not know the rule, or got a `$ref` to nothing. `fromMCP()` keeps it too. A tool has it in the new field `inputRules`. The input of a tool with a Zod schema does not change. Nothing checks these rules when a tool runs: check them in its handler.

  `toolInputSchema()`, which is for a model, now has these too, except two kinds. A choice at the top, such as `anyOf`, is left out because some model providers refuse a tool with it. What allows or can require fields that are no parameter, such as `patternProperties` or a `$ref` beside the properties, is left out because these fields do not reach the tool. If you give the tools of `toMCP()` to a model yourself, use `toolInputSchema()` instead, and say the rule in the description of the tool.

- 6d8fe04: The Mixpanel provider reads the answers of Mixpanel:

  - `track()`, `page()`, `identify()` and `alias()` return `true` when Mixpanel accepts the record. They always returned `false`, and `healthCheck()` was never healthy, because Mixpanel answers with a bare `1` unless it is asked for details.
  - `runQuery()` returns the counts of each event by day, and by the property in `dimensions`. It sent the events in a form that Mixpanel does not take, did not send the dimension, and read the answer wrongly.
  - **Breaking:** `runQuery()` throws without `metrics`, and with more than one dimension.
  - `getReport()` reads the saved Insights report with that ID. It called an address that is not in the documentation of Mixpanel.
  - **Breaking:** `createdAt` and `updatedAt` of a report are optional in the types. Mixpanel does not give them, and the provider returned the time of the call.

- 76ed8c6: **Breaking:** `getReport()` of the Mixpanel provider has one row for each combination of segments if the report has breakdowns, with a column for each breakdown and each date. `query.dimensions` names the breakdowns. Before, a row had nested objects in place of counts, and `totals` was empty.

  **Breaking:** With a breakdown by a property named `metric`, the segment is in the column `properties.metric`, also in `runQuery()`. It replaced the name of the event in `metric`.

  A row of Mixpanel with the sum of all segments, `$overall`, counts in `totals` only if there are no other segments.

- 7c5db78: `healthCheck()` of Mixpanel no longer tracks a `health_check` event, which counted in your reports. With an `apiSecret`, it makes one query, which counts toward the limit of 200 per hour. Without one, it only sees whether Mixpanel answers and says so in `message`, because Mixpanel has no way to check a `projectToken`.
- 5061ac3: **Breaking:** `joinUrl` of a meeting is missing if Google Meet or Teams gives no link, such as for a calendar event without a call. It was an empty text. It is optional in the types.
- c856c84: The Notion provider works with data sources. It uses version `2026-12-01` of the Notion API instead of `2022-06-28`, with which Notion refuses to read, query or fill a database as soon as someone adds a second data source to it.

  You can keep passing the ID of a database. The provider looks up its data source, so `listPages()`, and `createPage()` in a database, make one more request. For a database ID with dashes as `parentId`, `createPage()` makes two.

  **Breaking:** an integration that may only insert content must pass the ID of the data source to `createPage()` instead of the ID of the database, or get the capability "Read content". It cannot look up the data source of a database. The error says so. Pages as the parent work as before.

  - **Several data sources:** `createPage()` and `listPages()` throw an error with the name and ID of each. Pass one of these IDs as `parentId`, `spaceId` or `defaultDatabaseId`.
  - **`listSpaces()`** gives one space for each data source if a database has several, with the ID of the data source. A database with one keeps its own ID. The name, description, icon and URL are those of the data source, which can differ from those of the database. `getSpace()` gives those of the database. The list is now complete. It ended after 100.
  - **`getSpace()`** also takes the ID of a data source.
  - **`createPage()`** finds out whether the parent is a page or a database. It took each ID with dashes for a page and each one without for a database, so the IDs of `listSpaces()` did not work, nor did the ID in the address of a page.

- 73cab10: **Breaking:** a provider returns `null` only if the service does not have the record. Any other fault throws: no access, a rate limit, no network or an answer that cannot be read. It was `null` too, so a real order or ticket looked as if it did not exist. This is for:

  - `getInvoice()`, `getPayment()` and `getCustomer()` of Stripe
  - `getProduct()`, `getOrder()` and `getEcommerceCustomer()` of Shopify
  - `getTicket()` and `getUser()` of Zendesk
  - `getCalendar()` and `getEvent()` of Google Calendar, and `get()` and `getSheet()` of Google Sheets
  - `getProject()` and `getIssue()` of Linear
  - `getMessage()`, `getChannel()` and `getMember()` of Slack. `getMessage()` also returns `null` if there is no message with this `ts` in the channel. It returned the one before it.
  - `get()` of Resend and Cloudinary, and `getReport()` of Mixpanel

  A field that is `null` at the service is now missing in the result, as the types say:

  - `getOrder()` of Shopify failed for an order whose variant no longer exists, and `getTicket()` of Zendesk for a ticket without a requester or an assignee.
  - Texts and numbers such as the `currency` of a HubSpot deal, the `description` of a Linear issue or the `sku` of a Shopify product were `null`.
  - **Breaking:** the `price` of a variant and of a line of an order is optional in the types. Shopify gave `NaN` without one.
  - `listCustomers()` of Stripe keeps a `balance` of 0.

- 980da09: `toMCP()` and `listMCPTools()` give a schema that is valid in JSON Schema 2020-12, which MCP expects. A tuple, such as `z.tuple([z.string(), z.number()])` of Zod 3, has its schemas in `prefixItems` and no longer in `items`. A JSON Schema that names an older draft in `$schema` stays the same. A property with the schema `false` becomes `{ not: {} }`, and no longer allows anything. `toolInputSchema()`, which is for a model, does not change.

  **Breaking:** the lists of the Shopify provider throw if `limit` is not a whole number above 0. With a vendor, `-1` or `2.5` gave a wrong list. `0` and no limit still mean 50, and more than 250 still means 250.

- 9e5531c: `toMCP()` keeps `$schema`, and the names in `required` that are not in `properties`. If the input of `defineTool()` is no object with properties, its `$defs` and `definitions` are now at the top, where its references point, unless it has an `$id` of its own. `toolInputSchema()` leaves out a `const` at the top, because some providers refuse it.
- e138fc3: Shopify, by its documentation of version `2026-10`:

  - **Breaking:** `price` of a product, `subtotal`, `tax`, `shipping` and `total` of an order, and `totalSpent` and `ordersCount` of a customer are missing if Shopify does not give them. They were 0. They are optional in the types.

- 1cd0743: The Shopify provider uses the GraphQL Admin API, version `2026-10`. Shopify calls its REST Admin API legacy. Only `createProduct()` still uses REST.

  **Breaking:** `getOrder()`, `listOrders()` and `updateOrderStatus()` need an access token that also has the scopes `read_customers` and `read_products`. An order has the IDs of its customer and products, and GraphQL gives them only with these scopes. Add them to the app in Shopify and install it again. Without them the methods throw an error of Shopify that names the scope. `updateOrderStatus()` may have set the tags even so, and the error says this.

  **Breaking:** a `nextCursor` that you stored before this version no longer works. The list throws, so start it again without a cursor. A new cursor has the filters of its list in it, so you can still pass it alone.

  What works now:

  - `inventory` in `createProduct()`, also in `variants`. It is set at the primary location of the shop, and the token needs the scope `write_inventory`. If this step fails, the product exists without its stock: the error says so and has its `productId`.
  - `createProduct()` with several `variants`. Their titles are the values of the option `Title`.
  - Orders, products and customers of a page are complete, also with many lines, variants or images.

  What is different:

  - The provider waits up to 10 seconds and tries again, at most twice, if Shopify has no room for a request. It never sends a change again if Shopify may have made it. The error then says that you must look first.
  - `updateProduct()` with `images` adds the new images, waits up to about 30 seconds until Shopify has loaded them, and then removes the old ones that are not in the list. An old image stays if its URL is in the list exactly as `getProduct()` gives it. The images get the order of the list, for which the method can wait up to 30 seconds more. If an image cannot be loaded or a later step fails, the old ones may still be there beside the new ones, and the error says so. If no old image goes and the order stays, the method does not wait, and a new image is missing in `images` until Shopify has loaded it.
  - `createProduct()` says that the product may exist if there was no clear answer, such as after a network error.
  - A product can have the status `unlisted`, and an order the financial status `expired`.
  - A product without a description has no `description`, also if the text is empty.
  - `updateInventory()` throws for a variant whose inventory Shopify does not track.
  - An ID that is not a number is a record that does not exist.
  - A wrong `shopDomain` is an error for all methods. The methods that read one record gave `null`, and `deleteProduct()` and `updateInventory()` gave `false`.
  - A `limit` over 250 is 250.

- 681afa5: The Slack provider waits as long as Slack says in `Retry-After` when it gets too many requests, and then sends again. One call to Slack waits 30 seconds at most in all. If Slack asks for more, the method throws and the error says how long.
- 2b81e90: **Breaking:** the Stripe provider converts an amount by its currency, in both directions: payments, refunds, invoices, their lines and the balance of a customer. It multiplied and divided by 100 for every currency.

  - Currencies without decimals, such as JPY, KRW and VND, are sent as they are. A payment of 500 JPY charged 50,000 JPY.
  - Currencies with three decimals (BHD, JOD, KWD, OMR and TND) are multiplied by 1000. A payment of 5 KWD charged 0.5 KWD.
  - ISK and UGX are still multiplied by 100, as Stripe requires.

  If you corrected the amounts for these currencies yourself, remove the correction.

  `refundPayment()` with an amount first reads the payment, to know its currency. A customer without a currency has no `balance`, unless it is 0.

- f2a9d3d: If a tool or a provider of the host throws an object that is not an `Error`, `createToolExecutor()`, `wrapTool()` and `communication.notify` say what went wrong instead of `[object Object]`: its message or `error` text, with a short `code` and `status`. No other field is shown, because it can hold a secret. An `Error` without a message no longer gives an empty text.

  `@org.ai/types` and `ai-functions` export this as `thrownMessage()`. It leaves out the login of an address in the text, where it can be recognised, and a code or status that the text has already. `@org.ai/types` also exports `thrownError()`, which gives an `Error` for anything that was thrown.

- 0461e02: The Todoist provider sends `assigneeId` as a number, as Todoist asks for. **Breaking:** `assigneeId` must be the number of a user, such as `'1234567'`. With any other text, `createTask()` and `updateTask()` throw. Only an empty text in `createTask()` still makes a task without an assignee.

  `updateTask()` still takes the assignee away with `assigneeId: null`.

- 7fed990: The Todoist provider uses version 1 of the Todoist API. Todoist has shut down the REST API v2, so no call of the provider worked. Your API token stays the same. The new API does not take the numeric IDs of the old one, so read stored IDs of tasks and projects again.

  - **Breaking:** `listTasks()` pages with `cursor` and `nextCursor`. It refuses an `offset`, and gives no `total`. One page has at most 200 tasks.
  - **Breaking:** `listTasks({ completed: true })` throws, as Todoist lists only open tasks here. It returned an empty list.
  - **Breaking:** `createdAt` of a task, and `authorId` and `createdAt` of a comment, are optional in the types, as Todoist does not always know them. `authorId` was always empty, and now names the author.
  - A completed task has `completedAt`.

- fed0cca: **Security, Breaking:** a provider sends its credentials only to its own host.

  - **Teams:** `listMeetings()` sent the access token to any address given as `cursor`. It now throws unless the cursor is a `nextCursor` that it gave.
  - **Shopify, Zendesk and Mailchimp:** `initialize()` throws if `shopDomain`, `subdomain` or `serverPrefix` leads to a host outside `myshopify.com`, `zendesk.com` or `api.mailchimp.com`, such as `shop.myshopify.com.example.com`.
  - **Shopify redirects:** a call that Shopify redirects to another host, such as that of a renamed shop, now throws an error that names the new host. `fetch()` would send `X-Shopify-Access-Token` along. This is also so for `getProduct()`, `getOrder()`, `getEcommerceCustomer()`, `deleteProduct()` and `updateInventory()`. The last two answer other errors with `false`.
  - **Cal.com:** the errors no longer contain the API key. An error of `fetch()` or an answer of the service can quote it.

  You must change something only if you pass such a cursor or host, or if your shop was renamed: then set `shopDomain` to its new or permanent `myshopify.com` name.

- a0e3cbd: The JSON Schema of a tool no longer loses parts of what it was made from.

  **Breaking:** `asTool().parameters` and `convertArgsToJSONSchema()` of `ai-functions` give another result for these `args`:

  - A Zod schema, also as one of the fields, is converted. Before, the result described the Zod object itself.
  - A JSON Schema without a `type`, such as `{ anyOf: [...] }`, `{ $ref: '...' }` or `{ properties, required }`, stays the same, also as one of the fields. So does a field such as `{ enum: ['a', 'b'] }` or `{ const: 1 }`. Before, each keyword became a field. So short forms are now read as a JSON Schema if they have a field `$ref` with one word, a field `anyOf`, `oneOf` or `allOf` with a list of objects, or the fields `properties` with only objects in it and `required` with a list.
  - `{ type: 'The type of the order', id: 'The ID' }` has the fields `type` and `id`. Before, it was taken for a JSON Schema with an unknown type.

  `asTool().parameters` always has `type: 'object'` if the schema has no type. A function that was loaded from storage has its arguments there. Before, it had none.

  `ai-functions` needs `zod` 3.25.76 or later of version 3, as the AI SDK does, because older ones have no `zod/v4`. The schemas can be of Zod 3 or Zod 4, also of another copy of Zod than its own.

  `toMCP()`, `listMCPTools()` and `toolInputSchema()` of `digital-tools` keep the `default` and the `examples` of a parameter. Of a Zod object they keep the description, the default and `.strict()`. `toMCP()` and `listMCPTools()` also keep `.catchall()`.

  `defineTool()` of `digital-tools` no longer calls the functions in a Zod 3 schema, such as those of `refine()` or `transform()`. It called them with `undefined`, and an async one that threw then ended the process. **Breaking:** two kinds of fields change with this. `z.coerce.string()` is required now, and `z.string().optional().refine((value) => value !== undefined)` is optional. `ai-functions/zod3-json-schema` is new and exports `zod3ToJSONSchema()`, which both packages use.

- b3cfd42: The in-memory `xlsx` provider no longer loses data without an error.

  - **Breaking:** `renameSheet()` throws if another sheet has the new name. It replaced that sheet.
  - **Breaking:** `create()`, `addSheet()` and `renameSheet()` throw for a sheet name that Excel refuses: an empty one, one with more than 31 characters, with one of `[]:*?/\` or with `'` at its start or end, and `History`. For Excel, `Data` and `data` are the same name, so a workbook cannot have both. If `create()` got a name twice, it made one sheet.
  - **Breaking:** `writeRange()` and `batchWrite()` throw if the values do not fit into a range with an end, such as `A1:B2`. They wrote over the cells beside it. A range with only a start, such as `A1`, still takes values of any size.
  - `batchWrite()` checks all ranges before it writes. An error in a later range left the earlier ones written.
  - **Breaking:** With an `index` that is taken, the sheets from there on move by one. A range without a sheet name means the first sheet, which can now be the new one. An `index` that is not a whole number from 0 throws.
  - No two sheets of a workbook have the same number. After a deletion, a new sheet could have the number of another one, and `deleteSheet()` with that number deleted the wrong sheet.
  - A renamed sheet keeps its place. It moved to the end, so a range without a sheet name meant another sheet.
  - A cell in row 0 throws. A write to it was lost.
  - A range can name a sheet with `!` in its name, and one with `'` as Excel writes it: `'it''s'!A1`.
  - **Breaking:** A range such as `!A1`, with an empty name, throws. It meant the first sheet.
  - **Breaking:** `B2:A1` is the range `A1:B2`, as in Excel. A write or an append started at column B, a read gave nothing and `clearRange()` did nothing. `a1:b2` and `$A$1:$B$2` work too; they threw.

- ea92d94: The Zendesk provider takes an `accessToken` of OAuth in place of `email` and `apiKey`. Zendesk ends all API tokens on April 30, 2027, so change to an access token before that day. `requiredConfig` of the provider only names `subdomain`, as either kind of credentials will do.

### Patch Changes

- 3fbf013: The finance entities, such as `Invoice` and `PaymentIntent`, describe their amounts as in the minor unit of the currency. They said cents, which is wrong for currencies such as JPY and KWD. A model reads these descriptions, so it could send a hundred times too much.
- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

- 6b0c160: `createPayment()` of Stripe says that it needs a currency if you give none. It threw `Cannot read properties of undefined`. The provider sends the code of a currency in lower case, as Stripe asks.
- 28f2bc6: `getCustomer()` of Stripe returns `null` for a deleted customer. It returned a customer without a name and with an invalid date.
- Updated dependencies [69e731d]
- Updated dependencies [31eb311]
- Updated dependencies [bd67d2e]
- Updated dependencies [3aec7e4]
- Updated dependencies [03aae53]
- Updated dependencies [5b7f504]
- Updated dependencies [1a55b0f]
- Updated dependencies [afc05cc]
- Updated dependencies [fa4a4ea]
- Updated dependencies [c1e64cd]
- Updated dependencies [8d4a8de]
- Updated dependencies [fba01b7]
- Updated dependencies [3ad8bcd]
- Updated dependencies [c7b9367]
- Updated dependencies [536d4fd]
- Updated dependencies [1289fbe]
- Updated dependencies [00ba322]
- Updated dependencies [71f91d0]
- Updated dependencies [4f6bba4]
- Updated dependencies [4a10c75]
- Updated dependencies [40f577f]
- Updated dependencies [04594b4]
- Updated dependencies [d5f0e5b]
- Updated dependencies [542c096]
- Updated dependencies [8c80209]
- Updated dependencies [05a7f45]
- Updated dependencies [563c489]
- Updated dependencies [2b4e98c]
- Updated dependencies [a5687ba]
- Updated dependencies [32d94e3]
- Updated dependencies [b022c6e]
- Updated dependencies [e77c6bb]
- Updated dependencies [8bb1c60]
- Updated dependencies [f839a62]
- Updated dependencies [fc36887]
- Updated dependencies [b4d8f2b]
- Updated dependencies [8833024]
- Updated dependencies [f17743c]
- Updated dependencies [5c25cb8]
- Updated dependencies [9d7131e]
- Updated dependencies [bc17102]
- Updated dependencies [dcc6135]
- Updated dependencies [9b5141c]
- Updated dependencies [abcf6e9]
- Updated dependencies [83ccdd8]
- Updated dependencies [301e07f]
- Updated dependencies [74b937a]
- Updated dependencies [fa5116a]
- Updated dependencies [52a49f2]
- Updated dependencies [dae4bd5]
- Updated dependencies [60eea1f]
- Updated dependencies [7072592]
- Updated dependencies
- Updated dependencies [1b77478]
- Updated dependencies [7da42f1]
- Updated dependencies [56d5bf4]
- Updated dependencies [b8b8a00]
- Updated dependencies [dc62038]
- Updated dependencies [0cad164]
- Updated dependencies [05c8505]
- Updated dependencies [72fd2de]
- Updated dependencies [77bd56d]
- Updated dependencies [c393505]
- Updated dependencies [8cb97aa]
- Updated dependencies [16bb338]
- Updated dependencies [227c7ae]
- Updated dependencies [e78c1c4]
- Updated dependencies [570eaf2]
- Updated dependencies [fd965fb]
- Updated dependencies [073d428]
- Updated dependencies [51fdf3f]
- Updated dependencies [5d5fb72]
- Updated dependencies [3ff3c7d]
- Updated dependencies [f2f0ba4]
- Updated dependencies [b32e79f]
- Updated dependencies [68097d1]
- Updated dependencies [bdc75a4]
- Updated dependencies [f4ce9bc]
- Updated dependencies [073d428]
- Updated dependencies [0e02932]
- Updated dependencies [7c7d718]
- Updated dependencies [2bf251b]
- Updated dependencies [db365a1]
- Updated dependencies [18c496e]
- Updated dependencies [1e3aecf]
- Updated dependencies [85aa6ea]
- Updated dependencies [54adeb5]
- Updated dependencies [5428dc7]
- Updated dependencies [0793b08]
- Updated dependencies [5e169b0]
- Updated dependencies [7b8be8e]
- Updated dependencies [ffe2dd0]
- Updated dependencies [540708d]
- Updated dependencies [16fd3fb]
- Updated dependencies [c803ffd]
- Updated dependencies [9e74328]
- Updated dependencies [d827924]
- Updated dependencies [1ee2a05]
- Updated dependencies [9626891]
- Updated dependencies [17a53ae]
- Updated dependencies [1f33c19]
- Updated dependencies [8ae76e0]
- Updated dependencies [bbc78c4]
- Updated dependencies [a1d9639]
- Updated dependencies [c0667d9]
- Updated dependencies [de4cb0e]
- Updated dependencies [613fe96]
- Updated dependencies [c08769b]
- Updated dependencies [9014757]
- Updated dependencies [883c48d]
- Updated dependencies [5da7e13]
- Updated dependencies [1ed9f71]
- Updated dependencies [7056f42]
- Updated dependencies [e2f0fc3]
- Updated dependencies [2f41a24]
- Updated dependencies [efe8c41]
- Updated dependencies [87f9c73]
- Updated dependencies [42ec601]
- Updated dependencies [df65609]
- Updated dependencies [ac33182]
- Updated dependencies [da1ac88]
- Updated dependencies [d4eb768]
- Updated dependencies [021755c]
- Updated dependencies [141a6bb]
- Updated dependencies [516ac01]
- Updated dependencies [f2a9d3d]
- Updated dependencies [e6ca9d8]
- Updated dependencies [fcd2b11]
- Updated dependencies [a0e3cbd]
- Updated dependencies [ab74d38]
- Updated dependencies [56d805d]
- Updated dependencies [8a7e1f6]
- Updated dependencies [177c6df]
- Updated dependencies [6d1b4d3]
- Updated dependencies [b9291b8]
- Updated dependencies [2b2f098]
- Updated dependencies [9061b02]
- Updated dependencies [0cbc01e]
- Updated dependencies [c91b49c]
- Updated dependencies [eb479ad]
- Updated dependencies [a5dc17a]
- Updated dependencies [983d8e3]
- Updated dependencies [19128e2]
- Updated dependencies [e8d2db4]
  - ai-functions@2.7.0
  - ai-database@2.7.0
  - digital-objects@1.3.0
  - @org.ai/types@2.7.0
  - business-as-code@2.7.0

## 2.6.0

Version 2.6.0 was not published to npm. Its changes are first available in version 2.7.0.

### Minor Changes

- 8d48d2b: Every ID in `allProviders` now resolves after `registerAllProviders()`. **Breaking:** seven advertised IDs did not match their adapters and now use the registered IDs: `tasks.todoist`, `project-management.linear`, `development.github`, `crm.hubspot`, `ecommerce.shopify`, `forms.typeform` and `video-conferencing.zoom`. Mailchimp is now registered and advertised as `marketing.mailchimp`.

  **Breaking:** adapters no longer offer operations they cannot perform. Google Meet and Teams drop `endMeeting`, which deleted the meeting, along with `getParticipants` and `getRecordings`, which always returned an empty list. Jitsi drops the same three; its `endMeeting` changed only a local record. The in-memory XLSX adapter drops `export`, which returned JSON, and `import`, which ignored the file. Its description no longer claims SheetJS file support. All of these are optional in the provider interfaces, so check that an operation exists before calling it.

  Signed output now carries a real signature. Cloudinary `getUrl({ signed: true })` returns a signed delivery URL, and rejects `expiration`, which such URLs cannot enforce. Jitsi issues HS256 tokens that last until an hour after the planned end of the meeting. Each token is limited to its own room and grants no moderator rights or host identity, because `joinUrl` is shared with participants. The adapter does not issue a moderator token, since `MeetingData` has no separate field for a host URL. When `jwtSecret` is set, Jitsi now requires `jwtAppId`, because the server checks it as the token issuer. `jwtAudience` and `jwtSubject` are optional and default to the app ID and the server hostname.

- a31086f: Google Calendar refuses the conference types `zoom` and `teams`, which it cannot create. It made a Google Meet instead. `updateEvent()` adds a Google Meet if you ask for one; it ignored `conferenceData` before.

  Zendesk gets `customFields` as the list that its API takes. The keys are the numeric IDs of the fields, and another key is refused.

- 9a457fa: `PaymentRail` and `ToolHandlerContext.payment` are deprecated. Use `paymentReceipt`, which carries the rail as `id.org.ai` defines it. Both keep working.
- 93fdf54: The result of `createToolExecutor().execute()` no longer has `error.details` in its JSON or in copies, such as `{ ...result.error }`, `structuredClone(result)` or a result that is sent over RPC. It is the whole value that the tool threw, which can hold secrets such as request headers. You can still read `result.error.details` on the result itself.
- bff78ee: The Google Calendar provider uses its `calendarId` setting. Pass an empty calendar ID to a method, or no IDs to `findAvailability()`, to use that calendar, or the primary one if none is set. The setting had no effect before.
- e587d24: Use `digital-tools/client/core` or `digital-objects/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `./transports/rpc`. Existing `./client` imports retain their default client and URL-first factory.
- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- f1eef26: The token that you pass to `initialize()` of the Slack provider comes before the one of its factory, also if one is an `accessToken` and the other a `botToken`. `findAvailability([''])` of Google Calendar looks up the configured calendar.
- 7faccfa: Provider factories such as `createStripeProvider(config)` use their config: `initialize({})` takes every setting that it does not get from there. They ignored it before. A setting that you pass to `initialize()` comes first.
- 300b616: The S3 provider refuses an empty key in every call that takes one. `delete('')` sent a DELETE for the bucket itself, and `createFolder('')` made an object named `/`.

  Requests to a custom `endpoint` with `+` or another special character in its path are signed correctly. An `endpoint` that is not a URL now fails in `initialize()`, not at the first request.

- ea4d46d: The S3 provider signs its requests and URLs as AWS checks them:

  - `getSignedUrl()` returned URLs that AWS refused, for every key.
  - Keys with spaces or other special characters work in all methods, and `list()` returns them without XML escapes. The `url` of a file is encoded. A key with a `.` or `..` part is refused, because a URL cannot express it.
  - Binary uploads carry the hash of their bytes.
  - A custom `endpoint` is signed with its own host and path instead of the AWS host.
  - The new optional setting `sessionToken` allows temporary credentials.

- 3c74438: Add nouns, products, tools, providers and verifiers to one `$` instead of the whole process: `$.extend(nouns([...]))`, `products([...])`, `tools([...])`, `providers([...])` and `verifiers([...])`. Each adds a read-only set of the same name to the new `$`. The existing `register*` functions and shared registries work as before.

  `createToolExecutor`, `executeTool` and `listMCPTools` accept a set of tools such as `$.tools`, and `service.verify()` accepts `verifiers`. Given a set, they use nothing else.

  Also new: `defineNoun` builds a noun schema without registering it, `builtinProviders` and the category arrays list the built-in providers, and `digital-products` exports `createRegistry`.

- bbe3539: New: `toolInputSchema(tool)` gives the input of a tool as JSON Schema, with the type of each parameter. `toMCP()` and `listMCPTools()` use it, so they keep what a parameter declares without `type`, such as `enum`, `anyOf` or a Zod schema. Of a parameter with a schema of Zod 4 only the description is left. Declare `z.toJSONSchema(schema, { io: 'input' })` to keep its type.

  `defineTool()` with an optional Zod object as its input now gives the parameters of the object, and no longer a single one named `input`.

- 5aae2fe: **Breaking:** the communication, file, git and shell tools no longer invent results. They reported emails, messages, writes, commits and pushes as successful that never happened, and returned made-up file contents and command output.

  - `sendEmail`, `sendSlackMessage`, `sendNotification`, `sendSms` and all tools of `systemTools` except `bashAnalyze` now **throw a `ToolNotConfiguredError`** when the host gives them nothing to work with. That includes the tools from `registerBuiltinTools()` without arguments. `createToolExecutor` returns the error code `TOOL_NOT_CONFIGURED`.
  - `createCommunicationTools({ email, slack, sms, push, webhook })` makes tools that send with your providers, such as the ones from `createProvider('email.resend', …)`. What a provider refuses comes back as `success: false` with its error.
  - `createSystemTools({ fsRead, bashExec, … })` makes tools that call your handlers. This package runs no commands.
  - `registerBuiltinTools()` and `getBuiltinTools()` take both as `{ communication, system }`.
  - `sendNotification` sends to each recipient alone and lists in `failed` those it did not reach.
  - `bashAnalyze` never returns `safe: true`. It only searches for a few patterns, so a command without a match now has the risk level `medium` and a warning that it was not analyzed.

  The names, IDs and schemas of the tools are the same.

  The email tool passes on only the fields that it describes, so an agent cannot set `from`. It throws when `attachments` is no list of files, each with a `filename` and `content`. The handlers of `createSystemTools()` also get only the described fields, and a call without a needed input throws. A communication tool also throws when its input is no object, and names the fields it needs. A list is no such object. Where a tool takes a list of recipients, a single text is one recipient.

- 1db6c37: `updateTicket()` of the Zendesk provider refuses a new `description`. Zendesk cannot change it, and the provider sent the text to the customer as a public comment instead. Use `addTicketComment()` for a comment.
- c3a0cfd: `defineTool()` with a Zod schema now describes the real input. It gave agents, MCP clients and catalogues one parameter `input` with an empty schema. A Zod object now has one parameter for each property, with its type, description, default and whether it is required.

  **Breaking:** a schema of Zod 4 throws. Pass `z.toJSONSchema(schema, { io: 'input' })` instead. Code that reads the single `input` parameter of a tool with a Zod object must read the parameters by name. The handler still gets its input as before, and the schema is not used to validate it.

### Patch Changes

- cf1a6e4: Route expenses to the smallest inclusive approval limit that covers them.
  An omitted amount or one above every limit goes to the highest authority.

  Reject malformed JSON, including structured +json bodies, with HTTP 400
  after authorization and before payment.
  Keep the original request available to payment brokers that read the body.

  Require boolean `true` for a successful external verification, including
  cached results. Strings and numbers cannot satisfy the proof requirement.

  Use stored workflow deadlines when processing reads, decisions and alarms.
  An early wakeup re-arms the timer. A decision at or after the deadline
  cannot win while the alarm is delayed.

  Workflow runs now isolate step results. Concurrent calls to the same step
  share one execution and action record. Standalone calls execute independently.
  Scheduled workflows dispatch through the current registration.

  Service verification requires the service predicate on every fixture and
  real panel evidence for evaluator predicates. Publication checks the verified
  behavior and lifecycle before writing, and records passing fixture references.

- Updated dependencies [ae7d428]
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [cf1a6e4]
- Updated dependencies [65d47e5]
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [cc04d88]
- Updated dependencies [e5cb12d]
- Updated dependencies [70363e7]
- Updated dependencies [e3d7b90]
- Updated dependencies [0b6cc3d]
- Updated dependencies [f447d4f]
- Updated dependencies [fabf273]
- Updated dependencies [4651296]
- Updated dependencies [43fe789]
- Updated dependencies [3d6c270]
- Updated dependencies [7e2f778]
- Updated dependencies [97d8ad8]
- Updated dependencies [b786a06]
- Updated dependencies [38a1ab5]
- Updated dependencies [efcabe5]
- Updated dependencies [cfd423f]
- Updated dependencies [3067949]
- Updated dependencies [8038359]
- Updated dependencies [6324841]
- Updated dependencies [93c6b60]
- Updated dependencies [f1402ec]
- Updated dependencies [50d96b6]
- Updated dependencies [d86cddb]
- Updated dependencies [9d2843c]
- Updated dependencies [56f27f6]
- Updated dependencies [c468648]
- Updated dependencies [2d9b631]
- Updated dependencies [122909e]
- Updated dependencies [b60f4ce]
- Updated dependencies [a55f388]
- Updated dependencies [7eefb5c]
- Updated dependencies [2371dbb]
- Updated dependencies [9f17f52]
- Updated dependencies [4855345]
- Updated dependencies [4b52821]
- Updated dependencies [396463e]
- Updated dependencies [a22376f]
- Updated dependencies [1fc2f11]
- Updated dependencies [09ff18a]
- Updated dependencies [0a595ce]
- Updated dependencies [8dc5bf7]
- Updated dependencies [93efbfd]
- Updated dependencies [d0d8f38]
- Updated dependencies [69a223f]
- Updated dependencies [e160316]
- Updated dependencies [bd7cdcc]
- Updated dependencies [eef4ee5]
- Updated dependencies [9ad0290]
- Updated dependencies [5eb3335]
- Updated dependencies [2d75655]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [e73d76a]
- Updated dependencies [32380d5]
- Updated dependencies [62b6d20]
- Updated dependencies [62b7fd8]
- Updated dependencies [a1f74bb]
- Updated dependencies [863b625]
- Updated dependencies [8c0eec4]
- Updated dependencies [48226db]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [c770190]
- Updated dependencies [6865a56]
- Updated dependencies [aeb7af9]
- Updated dependencies [229613c]
- Updated dependencies [34dfc81]
- Updated dependencies [9c24bfc]
- Updated dependencies [ce597e1]
- Updated dependencies [dd7db83]
- Updated dependencies [2ff0609]
- Updated dependencies [57e1923]
- Updated dependencies [5625e7f]
- Updated dependencies [51a7103]
- Updated dependencies [044f464]
- Updated dependencies [4b60871]
- Updated dependencies [4002b59]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [09f2686]
- Updated dependencies [a22e2fc]
- Updated dependencies [d4fb951]
- Updated dependencies [42f1346]
- Updated dependencies [0668de3]
- Updated dependencies [a327795]
- Updated dependencies [f5a9460]
- Updated dependencies [4c44614]
- Updated dependencies [c8f9fc1]
- Updated dependencies [a1febeb]
- Updated dependencies [59fcb3b]
- Updated dependencies [8a9fd9c]
- Updated dependencies [5107379]
- Updated dependencies [e9da03f]
- Updated dependencies [586409b]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3c74438]
- Updated dependencies [ccb9d2f]
- Updated dependencies [a752638]
- Updated dependencies [65e9d93]
- Updated dependencies [98bfc10]
- Updated dependencies [7cd5b8d]
- Updated dependencies [4b19a21]
- Updated dependencies [6484890]
- Updated dependencies [044ec6a]
- Updated dependencies [9da2177]
- Updated dependencies [45cd3a0]
- Updated dependencies [07f4749]
- Updated dependencies [48ac640]
- Updated dependencies [83ab7a0]
- Updated dependencies [73342ed]
- Updated dependencies [6b84503]
- Updated dependencies [ba3156f]
- Updated dependencies [60c88dc]
- Updated dependencies [c965add]
- Updated dependencies [1db5b80]
- Updated dependencies [ba4d60e]
- Updated dependencies [2cf4489]
- Updated dependencies [0abd67f]
  - digital-objects@1.2.0
  - ai-functions@2.6.0
  - business-as-code@2.6.0
  - @org.ai/types@2.6.0
  - ai-database@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - ai-database@2.5.0
  - business-as-code@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
- Updated dependencies [d30c2e8]
  - ai-functions@2.4.0
  - business-as-code@2.4.0
  - ai-database@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
- Updated dependencies [b7c7c57]
  - ai-functions@2.3.0
  - ai-database@2.3.0

## 2.1.3

### Patch Changes

- Updated dependencies
  - ai-functions@2.1.3
  - ai-database@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1
  - ai-database@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-database@2.0.3
  - ai-functions@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2
  - ai-database@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-database@2.0.1
  - ai-functions@2.0.1
