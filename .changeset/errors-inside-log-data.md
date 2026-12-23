---
'@org.ai/types': minor
'ai-database': minor
'ai-functions': minor
'ai-workflows': minor
'digital-workers': minor
---

The default console loggers also print an error inside the data of a log, such as `{ error }`, without its other fields. An HTTP client puts the headers of the request there, and such an error was printed whole. In data that has such an error, what is more than 10 levels deep is left out. A logger that you pass still gets everything.

These loggers no longer throw for a value that cannot be read, such as a proxy that throws.

`@org.ai/types` exports this as `printableValue()`, for a logger of your own.
