---
'ai-database': minor
---

With generation off, a record that an optional or a list `~>` reference creates now gets placeholder text for its prompt fields too, such as `about: 'What is it about?'`. They were left out, although records that other references create had them. `$placeholderFields` lists them. The placeholder text of the other fields can differ from before.
