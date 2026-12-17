/** Keep the executable contract identical to the data carried over JSON. */
function dataField(value: object, key: PropertyKey): boolean {
  const field = Object.getOwnPropertyDescriptor(value, key)
  return !!field?.enumerable && 'value' in field && field.value !== undefined
}

export function record(
  value: object,
  label: string,
  fields?: readonly string[],
  optional: readonly string[] = []
): void {
  if (
    !value ||
    typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    throw Error(`Expected a plain record at ${label}`)
  }
  for (const key of Reflect.ownKeys(value)) {
    if (
      typeof key !== 'string' ||
      !dataField(value, key) ||
      (fields && !fields.includes(key) && !optional.includes(key))
    ) {
      throw Error(`Invalid field ${label}.${String(key)}`)
    }
  }
  for (const key of fields ?? []) {
    if (!Object.hasOwn(value, key)) throw Error(`Missing field ${label}.${key}`)
  }
}

export function id(name: string, label: string): void {
  if (typeof name !== 'string' || !/^[A-Za-z][\w.-]*$/.test(name)) {
    throw Error(`Invalid ID at ${label}`)
  }
}

export function list(values: readonly unknown[], label: string, allowEmpty = false): void {
  if (
    !Array.isArray(values) ||
    Object.getPrototypeOf(values) !== Array.prototype ||
    (!allowEmpty && !values.length) ||
    Reflect.ownKeys(values).length !== values.length + 1
  ) {
    throw Error(`Expected a ${allowEmpty ? 'plain' : 'nonempty'} array at ${label}`)
  }
  for (let index = 0; index < values.length; index++) {
    if (!dataField(values, index)) throw Error(`Invalid entry ${label}[${index}]`)
  }
}
