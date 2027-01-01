---
'ai-functions': minor
---

- **`await` in `.map()`:** `await`, `.then()`, `Promise.all()`, `.resolve()` and `.stream()` in the callback of `.map()` no longer ask the model twice. The answer that the callback asked for goes into the result. In a flex or batch run, such a request is not in the batch and costs the full price, so `.map()` warns once: return the promises instead. An error that the callback catches no longer fails the map.
- **A second run:** `resolve()` on a map that failed asks again only for what failed, and gives the new answers. The fields that had failed stayed `undefined`, without an error, and everything was asked and paid for again. What the callback itself awaited stays failed. A second `resolve()` after a success gives the same results without a request.
- **Fields of list items.** **Breaking:** an answer whose items do not have the fields that the callback reads, such as `` list`…`[0].name ``, is a failed item. The field was `undefined`. `extract` also takes a plain JSON array.
- **Code blocks.** **Breaking:** a single word in a code block counts only if the block is the whole answer, so `is` does not take an example for the answer. An object or an array in the only block still counts, with any text around it.
- **Streams.** **Breaking:** the `result` of a stream that the caller stops early rejects. It never settled. A stream in the callback of `.map()` is read to its end once it has started, unless the callback stops it. If it is aborted with `abortSignal`, the item fails.
