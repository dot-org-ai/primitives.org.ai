/**
 * Shared utility functions for worker template generation
 */

/**
 * Extract export names from module code
 * Supports both CommonJS (exports.foo) and ES module (export const foo) syntax
 */
export function getExportNames(moduleCode: string): string {
  const names = new Set<string>()

  // Match exports.name = ...
  const dotPattern = /exports\.(\w+)\s*=/g
  let match
  while ((match = dotPattern.exec(moduleCode)) !== null) {
    if (match[1]) names.add(match[1])
  }

  // Match exports['name'] = ... or exports["name"] = ...
  const bracketPattern = /exports\[['"](\w+)['"]\]\s*=/g
  while ((match = bracketPattern.exec(moduleCode)) !== null) {
    if (match[1]) names.add(match[1])
  }

  // Match export const name = ... or export let name = ... or export var name = ...
  const esConstPattern = /export\s+(?:const|let|var)\s+(\w+)\s*=/g
  while ((match = esConstPattern.exec(moduleCode)) !== null) {
    if (match[1]) names.add(match[1])
  }

  // Match export function name(...) or export async function name(...) or export async function* name(...)
  const esFunctionPattern = /export\s+(?:async\s+)?function\*?\s+(\w+)\s*\(/g
  while ((match = esFunctionPattern.exec(moduleCode)) !== null) {
    if (match[1]) names.add(match[1])
  }

  // Match export class name
  const esClassPattern = /export\s+class\s+(\w+)/g
  while ((match = esClassPattern.exec(moduleCode)) !== null) {
    if (match[1]) names.add(match[1])
  }

  return Array.from(names).join(', ') || '_unused'
}

/**
 * Wrap script to auto-return the last expression
 * Converts: `add(1, 2)` -> `return add(1, 2)`
 */
export function wrapScriptForReturn(script: string): string {
  const trimmed = script.trim()
  if (!trimmed) return script

  // If script already contains a return statement anywhere, don't modify
  if (/\breturn\b/.test(trimmed)) return script

  // If script starts with throw, don't modify
  if (/^\s*throw\b/.test(trimmed)) return script

  // If it's a single expression (no newlines, no semicolons except at end), wrap it
  const withoutTrailingSemi = trimmed.replace(/;?\s*$/, '')
  const isSingleLine = !withoutTrailingSemi.includes('\n')

  // Check if it looks like a single expression (no control flow, no declarations)
  const startsWithKeyword =
    /^\s*(const|let|var|if|for|while|switch|try|class|function|async\s+function)\b/.test(
      withoutTrailingSemi
    )

  if (isSingleLine && !startsWithKeyword) {
    return `return ${withoutTrailingSemi}`
  }

  // For multi-statement scripts, try to return the last expression
  const lines = trimmed.split('\n')
  const lastLineRaw = lines[lines.length - 1]
  if (!lastLineRaw) return script
  const lastLine = lastLineRaw.trim()

  // If last line is an expression (not a declaration, control flow, or throw)
  if (
    lastLine &&
    !/^\s*(const|let|var|if|for|while|switch|try|class|function|return|throw)\b/.test(lastLine)
  ) {
    lines[lines.length - 1] = `return ${lastLine.replace(/;?\s*$/, '')}`
    return lines.join('\n')
  }

  return script
}

/** Code of the sandbox that copies what the console gets to `logs` */
export const CONSOLE_CAPTURE = `// Capture console output
const originalConsole = { ...console };
// An Error is its name and message: its own fields are none of them, and can hold secrets
const __errorText__ = (error) => {
  const read = (field) => {
    try { return String(error[field] ?? ''); } catch { return ''; }
  };
  return [read('name'), read('message')].filter(Boolean).join(': ');
};
// Never throws: a log must not end the script
const __logText__ = (value) => {
  try {
    if (value instanceof Error) return __errorText__(value);
    if (typeof value !== 'object') return String(value);
    // The objects that the present one is in
    const parents = [];
    return JSON.stringify(value, function (key, inner) {
      // Not the second argument, which is what toJSON() gave
      if (this[key] instanceof Error) return __errorText__(this[key]);
      if (typeof inner === 'bigint') return String(inner);
      if (typeof inner !== 'object' || inner === null) return inner;
      while (parents.length > 0 && parents.at(-1) !== this) parents.pop();
      if (parents.includes(inner)) return '[Circular]';
      parents.push(inner);
      return inner;
    });
  } catch {
    return '[a value without a text]';
  }
};
// A text without the logins of addresses. A password that is not encoded can have an '@', '/' or space
// in it, so without a port, all up to the last '@' within 500 characters of the line goes.
// An address in quotes or <> ends at the same quote, if a comma, a bracket or the like follows. If a
// login has exactly that in it, the rest stays: "https://me:12",secret@host" cannot be told from
// "https://localhost:80","me@host".
const __logins__ = new RegExp([
  // In quotes, also without a login, so that the last form does not look behind the quote
  /(?<=(?<!\\\\)(\\\\{0,9})(["'\\x60])[\\w+.-]{0,30}:?)\\/\\/(?:[^\\s/"'\\x60<>\\\\]*@)?(?=[^\\s/?#@:"'\\x60<>\\\\]+(?::\\d+)?(?:[/?#][^\\s@"'\\x60<>\\\\]*)?\\1\\2(?:[\\s,;:)\\]}]|$))/,
  /(?<=<[\\w+.-]{0,30}:?)\\/\\/(?:[^\\s/"'\\x60<>\\\\]*@)?(?=[^\\s/?#@:"'\\x60<>\\\\]+(?::\\d+)?(?:[/?#][^\\s@"'\\x60<>\\\\]*)?>(?:[\\s,;:)\\]}]|$))/,
  // The address of a repository. Any other path after the colon can be a password.
  /(?<=ssh:)\\/\\/git@(?=[^\\s/:@\\\\]+:[^\\s/@]+\\/[^\\s@]{1,300}?\\.git(?:#[^\\s@]{0,100})?(?:\\s|$))/,
  /\\/\\/(?:[^\\s/:[]*:(?!\\d*(?:[/?#\\s]|$))[^\\n]{0,500}@|[^\\s/]+@)/,
].map((form) => form.source).join('|'), 'g');
const __withoutLogins__ = (text) => text.replace(__logins__, '//');
// The code and message of the cause of an Error, or ''
const __causeText__ = (error) => {
  try {
    const { cause } = error;
    const texts = typeof cause === 'object' && cause !== null ? [cause.code, cause.message] : [cause];
    return texts.filter((text) => typeof text === 'string' && text).map(__withoutLogins__).join(': ');
  } catch {
    return '';
  }
};
// What the console of the host gets of an Error: its stack, and the text of its cause
const __hostError__ = (error) => {
  let stack;
  try { stack = error.stack; } catch {}
  const text = __withoutLogins__(typeof stack === 'string' && stack ? stack : __errorText__(error));
  const cause = __causeText__(error);
  return cause ? text + '\\nCause: ' + cause : text;
};
// What it gets of another object that a handler threw. The other fields can hold secrets.
const __hostThrown__ = (thrown) => {
  const read = (object, field) => {
    try { return object[field]; } catch { return undefined; }
  };
  const inner = read(thrown, 'error');
  const texts = [read(thrown, 'message'), inner, read(inner, 'message')];
  const found = texts.find((value) => typeof value === 'string' && value);
  const text = found ? __withoutLogins__(found) : 'an object without a message';
  const details = ['code', 'status'].flatMap((field) => {
    const value = read(thrown, field);
    const isShort = typeof value === 'number' || (typeof value === 'string' && value && value.length <= 50);
    return isShort ? [field + ' ' + value] : [];
  });
  return details.length > 0 ? text + ' (' + details.join(', ') + ')' : text;
};
// What the console of the host gets: each Error, also one inside objects and lists, without its own
// fields. A value without an Error stays as it is. Of the others, 10 levels are looked at.
const __hostValue__ = (value) => {
  const isObject = (item) => typeof item === 'object' && item !== null;
  const isData = (item) => {
    const prototype = Object.getPrototypeOf(item);
    return Array.isArray(item) || prototype === null || Object.hasOwn(prototype, 'hasOwnProperty');
  };
  // Not the values themselves, which would call a getter
  const fieldsOf = (item) => Object.getOwnPropertyDescriptors(item);
  const seen = new Set();
  const hasError = (item, level) => {
    if (!isObject(item) || seen.has(item)) return false;
    seen.add(item);
    if (item instanceof Error) return true;
    if (!isData(item)) return false;
    if (level > 10) return true;
    const fields = fieldsOf(item);
    // Also the symbols, which the console prints
    return Reflect.ownKeys(fields).some((key) => hasError(fields[key].value, level + 1));
  };
  const copies = new Map();
  const copy = (item, level) => {
    if (!isObject(item)) return item;
    if (item instanceof Error) return __hostError__(item);
    if (copies.has(item)) return copies.get(item);
    if (!isData(item)) return item;
    if (level > 10) return '[nested too deeply]';
    const result = Array.isArray(item) ? [] : Object.create(Object.getPrototypeOf(item));
    copies.set(item, result);
    const fields = fieldsOf(item);
    for (const key of Reflect.ownKeys(fields)) {
      if ('value' in fields[key]) fields[key].value = copy(fields[key].value, level + 1);
    }
    return Object.defineProperties(result, fields);
  };
  try {
    // Only the SDK marks what was thrown
    if (typeof __thrownObjects__ !== 'undefined' && __thrownObjects__.has(value) && !(value instanceof Error)) {
      return __hostThrown__(value);
    }
    return hasError(value, 1) ? copy(value, 1) : value;
  } catch {
    return __logText__(value);
  }
};
const captureConsole = (level) => (...args) => {
  logs.push({ level, message: args.map(__logText__).join(' '), timestamp: Date.now() });
  originalConsole[level](...args.map(__hostValue__));
};
console.log = captureConsole('log');
console.warn = captureConsole('warn');
console.error = captureConsole('error');
console.info = captureConsole('info');
console.debug = captureConsole('debug');
`
