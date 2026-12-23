---
'digital-tools': minor
---

**Breaking:** the communication, file, git and shell tools no longer invent results. They reported emails, messages, writes, commits and pushes as successful that never happened, and returned made-up file contents and command output.

- `sendEmail`, `sendSlackMessage`, `sendNotification`, `sendSms` and all tools of `systemTools` except `bashAnalyze` now **throw a `ToolNotConfiguredError`** when the host gives them nothing to work with. That includes the tools from `registerBuiltinTools()` without arguments. `createToolExecutor` returns the error code `TOOL_NOT_CONFIGURED`.
- `createCommunicationTools({ email, slack, sms, push, webhook })` makes tools that send with your providers, such as the ones from `createProvider('email.resend', …)`. What a provider refuses comes back as `success: false` with its error.
- `createSystemTools({ fsRead, bashExec, … })` makes tools that call your handlers. This package runs no commands.
- `registerBuiltinTools()` and `getBuiltinTools()` take both as `{ communication, system }`.
- `sendNotification` sends to each recipient alone and lists in `failed` those it did not reach.
- `bashAnalyze` never returns `safe: true`. It only searches for a few patterns, so a command without a match now has the risk level `medium` and a warning that it was not analyzed.

The names, IDs and schemas of the tools are the same.

The email tool passes on only the fields that it describes, so an agent cannot set `from`. It throws when `attachments` is no list of files, each with a `filename` and `content`. The handlers of `createSystemTools()` also get only the described fields, and a call without a needed input throws. A communication tool also throws when its input is no object, and names the fields it needs. A list is no such object. Where a tool takes a list of recipients, a single text is one recipient.
