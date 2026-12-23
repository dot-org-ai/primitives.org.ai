---
'ai-evaluate': minor
---

`ai-evaluate/node` no longer counts the time before the script starts as time of the script. A download of packages that took longer than `timeout` ended the evaluation with `Timeout: Script execution exceeded …` and replaced the local runtime, which also failed the other evaluations on it.

- **New limits:** the start of the local runtime may take 60 seconds, and so may what the runtime does before each script. After that, the downloads end, the script does not start, and `evaluate()` says so. A runtime that does not say so within a few seconds is replaced. The script may then have run, and the error says that. Before, a runtime that did not start made `evaluate()` wait for ever.
- **`timeout`:** has the same limit for the script itself. An evaluation can now take longer than `timeout` in total.
