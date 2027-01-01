---
'digital-tools': minor
---

The Todoist provider sends `assigneeId` as a number, as Todoist asks for. **Breaking:** `assigneeId` must be the number of a user, such as `'1234567'`. With any other text, `createTask()` and `updateTask()` throw. Only an empty text in `createTask()` still makes a task without an assignee.

`updateTask()` still takes the assignee away with `assigneeId: null`.
