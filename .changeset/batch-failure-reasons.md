---
'ai-functions': minor
---

A failed request of a batch shows its real reason. OpenAI and Anthropic have it deeper in the answer than the adapters looked, so it was "Unknown error" or "Request errored".

An OpenAI batch that expired or was cancelled gives the results that were done, and the reason for each of the others that OpenAI lists. An item that it does not list gets "The batch returned no result". It threw them away before and rejected. A batch without any result still rejects, now with the reason of OpenAI, such as the line of the input that it refused. Such a refused batch gave an empty list before. A result without `usage` no longer rejects the whole batch.

If a batch fails as a whole, its items get the status `failed` and the queue emits `error`. This no longer causes an unhandled rejection if you do not use `completion`.

A `customId` that Anthropic refuses, because it is longer than 64 characters or has other characters than letters, digits, `-` and `_`, no longer fails the batch. Anthropic gets an ID of ours for it and you still see your own. A batch adapter can name the IDs that its provider accepts in `acceptedId`.
