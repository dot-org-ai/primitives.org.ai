---
'ai-evaluate': minor
---

Fixes in the sandbox:

- An `Error` in the `logs` is its name and message, also inside an object. It was `{}`, so a failed handler of `on` or `every` gave no reason.
- Logging an object that contains itself, a `BigInt` in an object, or an object whose `toJSON()` throws no longer fails the script.
- With `sdk`, a promise that is rejected and that nobody handles is an error in the `logs`, if that happens before the script ends. One in the code of `module` is not reported. A call such as `ai('hi')` without `await` failed without a trace.
- **Breaking:** the methods of `ai` throw when the AI Gateway gives no usable answer, such as `{}` or a page of HTML. They returned an empty text or an object, or threw a `TypeError`. `ai.embed()` throws when the embedding is not a list of numbers.
- The answer of a model that also gives its reasoning is its text. It was empty.
- **Breaking:** `ai.classify()` takes the label that is the answer, or else a label that is in it as a whole word. In a language without spaces between words, such as Chinese or Japanese, any place in the text counts. With the labels "happy" and "unhappy", the answer "unhappy" gave "happy". It throws when more than one label fits.
- `ai.extract()` finds the JSON in a code block with text around it, or with the language `JSON` in capitals. It throws when more than one block is JSON.
- **Breaking:** an `sdk.aiGatewayUrl` that is not an http(s) URL is a `ValidationError`. The error does not repeat it.
- A quote or a backslash in an option of `sdk` no longer breaks the script.
- A semantic search compares the present content of a thing. After a change it compared the old content.
- `unsubscribe()` of `events.subscribe()` and `off()` of `on.once()` work. They did nothing. `off()` of `on` removes only its own listener when the same function listens twice.
- `stop()` and `cancel()` of a job of `every` remove the job. For `every.hour`, `every.Monday.at9am` and the like they did nothing. Such a job is only registered, and never runs.
