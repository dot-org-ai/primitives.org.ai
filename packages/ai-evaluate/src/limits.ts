/** The limits of `ai-evaluate/node` that are not options. In a file of their own for the tests. */

/**
 * The limit for each thing that comes before the script and is not its time: the start of the
 * local host, and what the host does for one evaluation, such as the download of packages.
 */
export const START_LIMIT_MS = 60_000

/** How long the host may take past its own limits to tell the result of an evaluation */
export const CONFIRM_MS = 5000
