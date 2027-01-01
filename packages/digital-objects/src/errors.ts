/**
 * Standardized error classes for digital-objects
 *
 * These errors provide consistent error handling across all providers
 * (MemoryProvider, NS Durable Object) with proper HTTP status codes.
 */

/**
 * Base error class for all digital-objects errors
 */
export class DigitalObjectsError extends Error {
  constructor(message: string, public code: string, public statusCode: number = 500) {
    super(message)
    this.name = 'DigitalObjectsError'
  }
}

/**
 * Thrown when a resource is not found
 */
export class NotFoundError extends DigitalObjectsError {
  constructor(type: string, id: string) {
    super(`${type} not found: ${id}`, 'NOT_FOUND', 404)
    this.name = 'NotFoundError'
  }
}

/**
 * Thrown when validation fails
 */
export class ValidationError extends DigitalObjectsError {
  constructor(message: string, public errors: Array<{ field: string; message: string }>) {
    super(message, 'VALIDATION_ERROR', 400)
    this.name = 'ValidationError'
  }
}

/**
 * Thrown when there's a conflict (e.g., duplicate ID)
 */
export class ConflictError extends DigitalObjectsError {
  constructor(message: string) {
    super(message, 'CONFLICT', 409)
    this.name = 'ConflictError'
  }
}

/**
 * Thrown when a server error occurs (5xx status codes)
 */
export class ServerError extends DigitalObjectsError {
  constructor(message: string, statusCode: number = 500) {
    super(message, 'SERVER_ERROR', statusCode)
    this.name = 'ServerError'
  }
}

/**
 * Thrown by a client if the server is too old for the operation. The server has changed nothing, so
 * another way to do the same is safe.
 *
 * Check `code` instead of the class if there can be two copies of this package.
 */
export class UnsupportedError extends ServerError {
  constructor(message: string) {
    super(message, 404)
    this.code = 'UNSUPPORTED'
    this.name = 'UnsupportedError'
  }
}

/**
 * Thrown when a network error occurs (connection refused, timeout, etc.)
 */
export class NetworkError extends DigitalObjectsError {
  constructor(message: string, public override cause?: Error) {
    super(message, 'NETWORK_ERROR', 503)
    this.name = 'NetworkError'
  }
}

/**
 * Thrown by `replayWAL()` after it has replayed everything it could, if the WAL
 *
 * - changes a thing that does not exist, and no later entry deletes or replaces it, so that an entry
 *   before it is lost, or
 * - deletes an action, and it is not certain which one that is now.
 */
export class ReplayGapError extends DigitalObjectsError {
  constructor(
    /** How many entries were replayed or skipped */
    public replayed: number,
    /** The things or actions whose entries were skipped, and the WAL objects that hold them */
    public missing: Array<{ id: string; key: string }>
  ) {
    const ids = [...new Set(missing.map(({ id }) => id))]
    const shown = ids.slice(0, 10).join(', ') + (ids.length > 10 ? ', …' : '')
    super(
      `The WAL changes records that cannot be found: ${shown}. The rest is replayed.`,
      'REPLAY_GAP'
    )
    this.name = 'ReplayGapError'
  }
}

/**
 * Thrown when a mutation violates a field's TokenStratum.
 *
 * Examples:
 * - Updating a `frozen` field after creation
 * - Re-filling a `negotiable` field that already holds a value
 * - Direct assignment to a `composition` field (must use pickComposition)
 */
export class TokenStratumViolation extends DigitalObjectsError {
  constructor(
    message: string,
    public field: string,
    public stratum: 'frozen' | 'negotiable' | 'expression' | 'composition'
  ) {
    super(message, 'TOKEN_STRATUM_VIOLATION', 409)
    this.name = 'TokenStratumViolation'
  }
}

/**
 * Convert an error to an HTTP-safe JSON response body
 */
export function errorToResponse(error: unknown): { body: object; status: number } {
  if (error instanceof DigitalObjectsError) {
    return {
      body: {
        error: error.code,
        message: error.message,
        ...(error instanceof ValidationError ? { errors: error.errors } : {}),
        ...(error instanceof TokenStratumViolation
          ? { field: error.field, stratum: error.stratum }
          : {}),
      },
      status: error.statusCode,
    }
  }

  // Don't expose internal error details to clients
  return {
    body: {
      error: 'INTERNAL_ERROR',
      message: 'An internal error occurred',
    },
    status: 500,
  }
}
