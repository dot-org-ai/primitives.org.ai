// Internal, closed at construction. Only the compiled-in readers can interpret
// a row. Schema selection precedes *all* version-specific field assumptions.
export function versionReader<T>(schemas: ReadonlyMap<number, (row: unknown) => T>) {
  const readers = new Map(schemas)
  return (value: unknown): T => {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      !Object.hasOwn(value, 'schema')
    )
      throw Error('invalid_version')
    const { schema } = value as { schema: unknown }
    // A segment notice belongs to another transport and is never a mutation.
    if (schema === 'segment/ndjson-v1') throw Error('unknown_sink_schema')
    if (typeof schema !== 'number' || !Number.isSafeInteger(schema) || schema < 1)
      throw Error('invalid_version')
    const read = readers.get(schema)
    if (!read) throw Error('unknown_sink_schema')
    return read(value)
  }
}
