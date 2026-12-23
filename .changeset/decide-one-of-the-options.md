---
'digital-workers': minor
---

**Breaking:** `decide()` throws when the model chooses something that is not one of the options, also when an AI agent decides. It returned whatever the model wrote.

`choice` is now the option itself. Before, an object came back as text. The model may change the case of an option or add its number in the list. `alternatives` leaves out what was not offered. A person may still answer in their own words.
