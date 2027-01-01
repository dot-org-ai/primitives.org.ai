---
'ai-database': minor
---

**Breaking:** the records that `$context` names go into the prompt, as the README first promised. So data goes to your model provider that did not go there before: all fields of each named record, for the record itself and for those that a cascade generates. Before, only the values in `{…}` of `$instructions` were sent, and a cascade sent the names in `$context` in place of the records. Check which records your `$context` names. To send less, name single fields, such as `'Startup.name'`, or remove `$context`.

- The prompt marks the records as data, not as instructions.
- Fields that start with `$` or `_`, references, embeddings and logins in URLs stay out of the records. Of a record, about 8,000 characters are sent, and the prompt says if something was cut.
- For a reference to one of several types, the record of the stored type is sent, or else one of the first type, or none.
- There are no more calls of the model or the store. Values of the record itself that neither `$context` nor `{…}` names are not sent.
- A record that is generated for a `~>` or a required `->` field gets at most its parent, not the records that the `$context` of its parent names. This is the same in a cascade. `generateCascade()` and searches do not read `$context`.

**Breaking:** the login in a URL, such as `user:password@`, no longer goes to a model where a value comes from a record: with `{field}` in `$instructions`, in the fields of a parent, in `generateCascade()`, and in what is embedded. The stored record keeps it. A prompt that needs the login must have it in the text of `$instructions` itself.
