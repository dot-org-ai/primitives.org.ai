---
'ai-database': minor
'ai-functions': minor
'ai-workflows': minor
'digital-workers': minor
---

The default console loggers also print an error inside the data of a log, such as `{ error }`, without its other fields. An HTTP client puts the headers of the request there, and such an error was printed whole. Data that has such an error, or is more than 10 levels deep or 10,000 values large, is cut: at most 99 items of a list with more than 100, 1,000 fields of each object, 10 levels and 10,000 values are printed. The upper levels come first, so an error beside a long list is always there. A logger that you pass still gets everything.

These loggers no longer throw for a value that cannot be read, such as a proxy that throws.
