---
'@org.ai/types': minor
---

`printableError()` keeps the first 10,000 characters of each text and says how many it left out. It printed a message of many megabytes whole. Of the stack, the calls after a long message are kept.

`createConsoleLogger()` prints an error in the attributes, also inside objects and lists such as `{ ctx: { error } }`, without its other fields, which can hold the headers of a request. If the attributes of a log have such an error, or are very deep or large (more than about 10 levels or 10,000 values), they are cut: at most 99 items of a list with more than 100, 1,000 fields of each object, 10 levels and 10,000 values are printed, and a text says what is left out. The upper levels come first, so an error beside a long list is always there. A getter that throws no longer makes the logger throw.

The new `printableValue()` does this for a logger of your own.

`createConsoleTracer().withSpan()` and `instrument()` always throw what the function threw. If that could not be read, such as a proxy that throws, they threw another error. The status of the span has the text of `thrownMessage()`.
