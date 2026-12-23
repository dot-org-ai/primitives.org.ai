---
'ai-functions': minor
'@org.ai/types': minor
'digital-tools': minor
---

The default console logger of `ai-functions` and `createConsoleLogger()` of `@org.ai/types` print only the name, message, stack, code, status (or `statusCode`), cause and inner errors of an error. They printed every field, and an HTTP client puts the headers of the request there. A logger that you pass still gets the whole error.

`ai-functions` logs a thrown value that is not an `Error` as an `Error` with that value as its `cause`. The HubSpot and Mixpanel providers of `digital-tools` log to the logger of `ai-functions`, so `configureLogger()` applies to them too.
