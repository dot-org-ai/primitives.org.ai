---
'ai-workflows': minor
---

A schedule with a timezone runs at the right time when the clocks go forward by other than one hour, at midnight or not at a full hour.

- **Lord Howe Island:** a job for 02:00 runs at 02:30 on that day. It ran at 03:00. A skipped time now moves by as much as the clocks do.
- **Nuuk:** a job for Saturday 23:00 runs at Sunday 00:00, because Saturday has no 23:00 on that day. It did not run.
- **Chatham Islands:** a job for 03:50 runs on the day when the clocks go back from 03:45. It did not run.
