---
'ai-functions': minor
---

`clearAsync()` of the function registry clears the other kinds of function when one kind fails. Before, it stopped at the first error.

- **More than one error:** it rejects with an `AggregateError`.
- **Limit:** it gives up on a kind after 1,000 rounds of deletions, not 10,000.
- **Message:** the error for functions that are still there says that somebody may have created them again.
