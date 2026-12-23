import { expect } from 'vitest'

/** Text of a stranger may never take longer than this. CI machines are slower than ours. */
const LIMIT_MS = 10_000
/** A shorter time harms nobody, and says too little to compare it */
const COMPARED_MS = 100
/** How many times longer the long text is */
const TIMES = 16
/**
 * Between 16, for time that grows with the length, and 256, for its square. Linear work took up to twice
 * as long as that for long texts, which do not fit in the cache of the processor.
 */
const MOST_GROWTH = 64

/**
 * The processor time in milliseconds. Time by the clock also has the time in which the process waits for
 * its turn, which on a busy machine is more than the run itself.
 */
async function time(run: () => unknown): Promise<number> {
  const start = process.cpuUsage()
  await run()
  const { user, system } = process.cpuUsage(start)
  return (user + system) / 1000
}

/**
 * Checks that the time to read a text grows with its length, and not with the square of it. That can
 * still be under the limit on a fast machine.
 */
export async function expectFast<Text>(
  label: string,
  length: number,
  fill: (length: number) => Text,
  read: (text: Text) => unknown
): Promise<void> {
  const text = fill(length)
  let long = await time(() => read(text))
  expect(long, label).toBeLessThan(LIMIT_MS)
  if (long < COMPARED_MS) return

  const part = fill(length / TIMES)
  // The first runs are slower, because the code is not compiled yet
  await read(part)
  let short = Infinity
  // They take turns, so that both get the quiet moments. Other work can only add time.
  for (let i = 0; i < 5; i++) {
    short = Math.min(short, await time(() => read(part)))
    long = Math.min(long, await time(() => read(text)))
  }
  if (long < COMPARED_MS) return
  expect(long / short, `${label}: ${long} ms, and ${short} ms for a ${TIMES}th of it`).toBeLessThan(
    MOST_GROWTH
  )
}
