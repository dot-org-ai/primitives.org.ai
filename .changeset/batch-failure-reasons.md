---
'ai-functions': minor
---

A failed request of a batch shows its real reason. OpenAI and Anthropic have it deeper in the answer than the adapters looked, so it was "Unknown error" or "Request errored".

**Breaking: an OpenAI batch that expired or was cancelled resolves if it has results.** It rejected before and threw them away. You get the results that were done, and the reason for each of the others that OpenAI lists. An item that it does not list gets "The batch returned no result". Check the `status` of each result, because a batch that resolves can be incomplete.

**Breaking: an OpenAI batch that was refused rejects**, with the reason of OpenAI, such as the line of the input that it refused. It gave an empty list before. Handle the rejection of `completion`, `wait()` or `getResults()`. An expired or cancelled batch without any result still rejects, now with its reason.

A result without `usage` no longer rejects the whole batch.

If the request of an item throws something that is not an `Error`, its result says what that was instead of "Unknown error". An error with a short `code` or `status` has it in the text too. An item without any result now has its `customId` in the result that says so.

If a batch fails as a whole, its items get the status `failed` and the queue emits `error`. This no longer causes an unhandled rejection if you do not use `completion`.

A `customId` that Anthropic refuses, because it is longer than 64 characters or has other characters than letters, digits, `-` and `_`, no longer fails the batch. Anthropic gets an ID of ours for it and you still see your own. A batch adapter can name the IDs that its provider accepts in `acceptedId`.
