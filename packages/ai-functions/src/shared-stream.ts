/**
 * One stream for several readers.
 *
 * @packageDocumentation
 */

export interface SharedStreamOptions {
  /** Once somebody reads, read the source to its end, however slow or often the readers are */
  isEager: boolean
  /** The last reader stopped before the end. Later readers get this error too. */
  onStop: (error: Error) => void
}

/**
 * Readers of the source that `start` gives, which is started once, by the first of them. Each reader
 * gets every chunk from the start, however late it comes, and then the end or the error of the source.
 * The source is stopped when all readers stopped before its end.
 */
export function shareStream<C>(
  start: () => AsyncGenerator<C>,
  { isEager, onStop }: SharedStreamOptions
): () => AsyncGenerator<C> {
  const chunks: C[] = []
  let source: AsyncGenerator<C> | undefined
  let end: { error?: unknown } | undefined
  let readers = 0

  /** The next chunk or the end is on its way, for all readers that wait for it */
  let pulling: Promise<void> | undefined
  const pull = (from: AsyncGenerator<C>): Promise<void> =>
    (pulling ??= from.next().then(
      ({ done, value }) => {
        pulling = undefined
        if (done) end ??= {}
        else if (!end) chunks.push(value)
      },
      (error: unknown) => {
        pulling = undefined
        end ??= { error }
      }
    ))
  const readToEnd = async (from: AsyncGenerator<C>): Promise<void> => {
    while (!end) await pull(from)
  }

  return async function* () {
    if (!source) {
      source = start()
      if (isEager) void readToEnd(source)
    }
    readers++
    try {
      for (let i = 0; ; ) {
        if (i < chunks.length) yield chunks[i++]!
        else if (end) break
        else await pull(source)
      }
      if ('error' in end) throw end.error
    } finally {
      readers--
      if (!end && readers === 0) {
        const error = new Error('The stream was stopped before the end of the answer')
        end = { error }
        onStop(error)
        const stopping = source.return(undefined)
        // The provider can refuse to cancel. If it was read ahead, nobody waits for that.
        if (isEager) stopping.catch(() => {})
        else await stopping
      }
    }
  }
}
