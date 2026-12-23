---
'ai-functions': patch
---

A function that is stored again as another kind in `DigitalObjectsFunctionRegistry` replaces the old one. Before, both stayed in the storage, and after a restart the wrong one could come back: code that you had replaced by a `human` approval counted again.

- **Records of older versions:** if a name has several, the one that was written last counts. The others go when you store or delete the function. ai-functions 2.6.0 can still read an old one until then.
- **`deleteAsync()`** deletes all records of the function. It left those of the other kinds.
- **Several writes of one name** through one registry happen in the order of the calls. The older one could win, and a function could come back after `delete()` or `clear()`.
- **The calls of a function** stay with it when its kind changes, if the provider has `put()`. If an older version left several records, `getCallHistory()` no longer shows the calls of the extra ones after the next store. They stay in the storage. With a server that does not know `put()` yet, such as an older NS Worker, the function gets a new record, and `getCallHistory()` no longer has the older calls.
