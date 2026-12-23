---
'ai-functions': minor
'@org.ai/types': minor
'digital-tools': minor
---

The default console logger of `ai-functions` and `createConsoleLogger()` of `@org.ai/types` print only the name, message, stack, code, status (or `statusCode`), cause and inner errors of an error. They printed every field, and an HTTP client puts the headers of the request there. If an address in one of the texts has a login, that is left out too. A logger that you pass still gets the whole error.

For a thrown value that is not an `Error`, `createConsoleLogger()` prints the text of `thrownMessage()`.

Of one error, at most 10 inner errors are printed, 5 levels deep and 50 errors in all. A text after them says how many are left out. `@org.ai/types` exports this as `printableError()`.

`ai-functions` and the HubSpot and Mixpanel providers of `digital-tools` log a thrown value that is not an `Error` as an `Error` with that value as its `cause`. These providers log to the logger of `ai-functions`, so `configureLogger()` applies to them too.
