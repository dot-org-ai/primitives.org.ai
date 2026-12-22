---
"ai-workflows": minor
---

Workflows registered with `registerWorkflow()` now run at the time they declare. `.at()` and `.timezone()` were ignored, so `.every('day').at('9am').timezone('America/New_York')` ran at midnight in the host's timezone. `.every(2).days()` ran every day, and "2 weeks" every week.

`.at()` works on schedules that name a day, such as `day`, `weekday` or `Monday`. `.timezone()` works on those and on cron expressions, and follows daylight saving changes. Without a timezone, schedules use the host's clock, which is UTC on Cloudflare Workers.

`registerWorkflow()` now throws for a schedule that it cannot honor: a time or timezone on an interval or on natural language, an unknown timezone, an unclear time such as `at('9')`, an interval that is not a positive whole number, or an invalid cron expression.

Cron intervals and `createCronJob()` accept an optional `timezone`.
