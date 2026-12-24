/**
 * Makes a field with the name `__proto__` one of these fields again. Whoever sets it by assignment,
 * as Zod does, sets the prototype of the object instead, so the field is gone from its JSON.
 */
export function restoreProtoField(fields: object): void {
  const value: unknown = Object.getPrototypeOf(fields)
  if (value === Object.prototype || value === null) return
  Object.setPrototypeOf(fields, Object.prototype)
  Object.defineProperty(fields, '__proto__', {
    value,
    configurable: true,
    enumerable: true,
    writable: true,
  })
}
