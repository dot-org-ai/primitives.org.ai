/** Apart from `actions.ts`, which loads the AI, so that a team does not need it */
import type { WorkerNotifyOutput } from 'digital-workers'

/** What a notification returns that went to the console. @internal */
export const ONLY_LOGGED: WorkerNotifyOutput = Object.freeze({
  sent: false,
  notes: 'only written to the console; to deliver it, use `notify` from digital-workers',
})
