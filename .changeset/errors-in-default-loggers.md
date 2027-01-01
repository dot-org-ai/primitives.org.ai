---
'ai-database': minor
'ai-workflows': minor
'digital-workers': minor
---

The console loggers of `ai-database`, `ai-workflows` and `digital-workers` print only the name, message, stack, code, status, cause and inner errors of an error, as the one of `ai-functions` does. They printed every field, and an HTTP client puts the headers of the request there. The same applies to the errors that `ai-database` prints without a logger. A logger that you pass still gets the whole error.

A thrown value that is not an `Error` is logged as an `Error` with that value as its `cause`.
