---
'digital-tools': minor
---

The Todoist provider sends `assigneeId` as a number, as Todoist asks for. **Breaking:** `createTask()` and `updateTask()` throw for an `assigneeId` that is not the number of a user, such as a name, and send nothing.

`updateTask()` still takes the assignee away with `assigneeId: null`.
