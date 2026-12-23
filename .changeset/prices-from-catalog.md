---
'ai-functions': minor
---

`findModelPricing()` takes a price from the model list wherever it can. `claude-3-5-haiku-latest` costs $0.80/$4 per million tokens instead of $0.25/$1.25, and `claude-3-5-sonnet-latest` $6/$30 instead of $3/$15, so a `maxCost` stops them earlier.

Bedrock ARNs and IDs with a context size (`...-v1:0:48k`) of Claude and Nova have a price. Claude 4.5 and later cost 10% more on Bedrock outside its global endpoint, and that is now counted.
