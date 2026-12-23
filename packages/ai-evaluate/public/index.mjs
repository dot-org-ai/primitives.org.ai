/**
 * ai-evaluate v3.1.0
 * Static worker template for evaluate.workers.do
 * Generated: 2026-12-23T13:27:23.109Z
 *
 * @license MIT
 */

// Full worker template with capnweb RPC support
// Import capnweb from the capnweb.js module

import { RpcTarget, newWorkersRpcResponse } from 'capnweb.js';

const logs = [];


// ============================================================
// Global .should Chainable Assertions
// ============================================================

const __createShouldChain__ = (actual, negated = false) => {
  const check = (condition, message) => {
    const passes = negated ? !condition : condition;
    if (!passes) throw new Error(negated ? 'Expected NOT: ' + message : message);
  };

  const stringify = (val) => {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  };

  // Create a lazy chain getter - returns 'this' assertion for chaining
  const assertion = {};

  // Core assertion methods
  assertion.equal = (expected) => {
    check(actual === expected, 'Expected ' + stringify(actual) + ' to equal ' + stringify(expected));
    return assertion;
  };
  assertion.deep = {
    equal: (expected) => {
      check(stringify(actual) === stringify(expected), 'Expected deep equal to ' + stringify(expected));
      return assertion;
    },
    include: (expected) => {
      const actualStr = stringify(actual);
      const expectedStr = stringify(expected);
      // Check if expected properties exist with same values
      const matches = Object.entries(expected || {}).every(([k, v]) =>
        actual && stringify(actual[k]) === stringify(v)
      );
      check(matches, 'Expected ' + actualStr + ' to deeply include ' + expectedStr);
      return assertion;
    }
  };
  assertion.include = (value) => {
    if (typeof actual === 'string') check(actual.includes(String(value)), 'Expected "' + actual + '" to include "' + value + '"');
    else if (Array.isArray(actual)) check(actual.includes(value), 'Expected array to include ' + stringify(value));
    return assertion;
  };
  assertion.contain = assertion.include;
  assertion.lengthOf = (n) => {
    check(actual?.length === n, 'Expected length ' + n + ', got ' + actual?.length);
    return assertion;
  };
  assertion.match = (regex) => {
    const str = String(actual);
    check(regex.test(str), 'Expected "' + str + '" to match ' + regex);
    return assertion;
  };
  assertion.matches = assertion.match;

  // .be accessor with type checks
  Object.defineProperty(assertion, 'be', {
    get: () => {
      const beObj = {
        a: (type) => {
          const actualType = actual === null ? 'null' : Array.isArray(actual) ? 'array' : actual instanceof Date ? 'date' : typeof actual;
          check(actualType === type.toLowerCase(), 'Expected ' + stringify(actual) + ' to be a ' + type);
          return assertion;
        },
        above: (n) => { check(actual > n, 'Expected ' + actual + ' to be above ' + n); return assertion; },
        below: (n) => { check(actual < n, 'Expected ' + actual + ' to be below ' + n); return assertion; },
        within: (min, max) => { check(actual >= min && actual <= max, 'Expected ' + actual + ' to be within ' + min + '..' + max); return assertion; },
        oneOf: (arr) => { check(Array.isArray(arr) && arr.includes(actual), 'Expected ' + stringify(actual) + ' to be one of ' + stringify(arr)); return assertion; },
        instanceOf: (cls) => { check(actual instanceof cls, 'Expected to be instance of ' + cls.name); return assertion; }
      };
      beObj.an = beObj.a;
      Object.defineProperty(beObj, 'true', { get: () => { check(actual === true, 'Expected ' + stringify(actual) + ' to be true'); return assertion; } });
      Object.defineProperty(beObj, 'false', { get: () => { check(actual === false, 'Expected ' + stringify(actual) + ' to be false'); return assertion; } });
      Object.defineProperty(beObj, 'ok', { get: () => { check(!!actual, 'Expected ' + stringify(actual) + ' to be truthy'); return assertion; } });
      Object.defineProperty(beObj, 'null', { get: () => { check(actual === null, 'Expected ' + stringify(actual) + ' to be null'); return assertion; } });
      Object.defineProperty(beObj, 'undefined', { get: () => { check(actual === undefined, 'Expected ' + stringify(actual) + ' to be undefined'); return assertion; } });
      Object.defineProperty(beObj, 'empty', { get: () => {
        const isEmpty = actual === '' || (Array.isArray(actual) && actual.length === 0) || (actual && typeof actual === 'object' && Object.keys(actual).length === 0);
        check(isEmpty, 'Expected ' + stringify(actual) + ' to be empty');
        return assertion;
      }});
      return beObj;
    }
  });

  // .have accessor with property/keys/lengthOf/at checks
  Object.defineProperty(assertion, 'have', {
    get: () => ({
      property: (name, value) => {
        const hasIt = actual != null && Object.prototype.hasOwnProperty.call(actual, name);
        if (value !== undefined) {
          check(hasIt && actual[name] === value, "Expected property '" + name + "' = " + stringify(value) + ", got " + stringify(actual?.[name]));
        } else {
          check(hasIt, "Expected to have property '" + name + "'");
        }
        if (hasIt) return __createShouldChain__(actual[name], negated);
        return assertion;
      },
      keys: (...keys) => {
        const actualKeys = Object.keys(actual || {});
        check(keys.every(k => actualKeys.includes(k)), 'Expected to have keys ' + stringify(keys));
        return assertion;
      },
      lengthOf: (n) => {
        check(actual?.length === n, 'Expected length ' + n + ', got ' + actual?.length);
        return assertion;
      },
      at: {
        least: (n) => {
          check(actual?.length >= n, 'Expected length at least ' + n + ', got ' + actual?.length);
          return assertion;
        },
        most: (n) => {
          check(actual?.length <= n, 'Expected length at most ' + n + ', got ' + actual?.length);
          return assertion;
        }
      }
    })
  });

  // .not negation
  Object.defineProperty(assertion, 'not', {
    get: () => __createShouldChain__(actual, !negated)
  });

  // .with passthrough for readability
  Object.defineProperty(assertion, 'with', {
    get: () => assertion
  });

  // .that passthrough for chaining (e.g. .have.property('x').that.matches(/.../) )
  Object.defineProperty(assertion, 'that', {
    get: () => assertion
  });

  // .and passthrough for chaining
  Object.defineProperty(assertion, 'and', {
    get: () => assertion
  });

  return assertion;
};

// Add .should to Object.prototype
Object.defineProperty(Object.prototype, 'should', {
  get: function() { return __createShouldChain__(this); },
  configurable: true,
  enumerable: false
});


// Capture console output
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
  /(?<=(?<!\\)(\\{0,9})(["'\x60])[\w+.-]{0,30}:?)\/\/(?:[^\s/"'\x60<>\\]*@)?(?=[^\s/?#@:"'\x60<>\\]+(?::\d+)?(?:[/?#][^\s@"'\x60<>\\]*)?\1\2(?:[\s,;:)\]}]|$))/,
  /(?<=<[\w+.-]{0,30}:?)\/\/(?:[^\s/"'\x60<>\\]*@)?(?=[^\s/?#@:"'\x60<>\\]+(?::\d+)?(?:[/?#][^\s@"'\x60<>\\]*)?>(?:[\s,;:)\]}]|$))/,
  // The address of a repository. Any other path after the colon can be a password.
  /(?<=ssh:)\/\/git@(?=[^\s/:@\\]+:[^\s/@]+\/[^\s@]{1,300}?\.git(?:#[^\s@]{0,100})?(?:\s|$))/,
  /\/\/(?:[^\s/:[]*:(?!\d*(?:[/?#\s]|$))[^\n]{0,500}@|[^\s/]+@)/,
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
  return cause ? text + '\nCause: ' + cause : text;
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


// Test framework (vitest-compatible API)
let currentDescribe = '';
let beforeEachFns = [];
let afterEachFns = [];

const describe = (name, fn) => {
  const prev = currentDescribe;
  const prevBeforeEach = [...beforeEachFns];
  const prevAfterEach = [...afterEachFns];
  currentDescribe = currentDescribe ? currentDescribe + ' > ' + name : name;
  try { fn(); } finally {
    currentDescribe = prev;
    beforeEachFns = prevBeforeEach;
    afterEachFns = prevAfterEach;
  }
};

// Hooks
const beforeEach = (fn) => { beforeEachFns.push(fn); };
const afterEach = (fn) => { afterEachFns.push(fn); };

const it = (name, fn) => {
  const fullName = currentDescribe ? currentDescribe + ' > ' + name : name;
  const hooks = { before: [...beforeEachFns], after: [...afterEachFns] };
  pendingTests.push({ name: fullName, fn, hooks });
};
const test = it;

it.skip = (name, fn) => {
  const fullName = currentDescribe ? currentDescribe + ' > ' + name : name;
  pendingTests.push({ name: fullName, fn: null, skip: true });
};
test.skip = it.skip;

it.only = (name, fn) => {
  const fullName = currentDescribe ? currentDescribe + ' > ' + name : name;
  const hooks = { before: [...beforeEachFns], after: [...afterEachFns] };
  pendingTests.push({ name: fullName, fn, hooks, only: true });
};
test.only = it.only;

// Deep equality check
const deepEqual = (a, b) => {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every(k => deepEqual(a[k], b[k]));
};

// Expect implementation with vitest-compatible matchers
const expect = (actual) => {
  const matchers = {
    toBe: (expected) => {
      if (actual !== expected) {
        throw new Error(`Expected ${JSON.stringify(expected)} but got ${JSON.stringify(actual)}`);
      }
    },
    toEqual: (expected) => {
      if (!deepEqual(actual, expected)) {
        throw new Error(`Expected ${JSON.stringify(expected)} but got ${JSON.stringify(actual)}`);
      }
    },
    toStrictEqual: (expected) => {
      if (!deepEqual(actual, expected)) {
        throw new Error(`Expected ${JSON.stringify(expected)} but got ${JSON.stringify(actual)}`);
      }
    },
    toBeTruthy: () => {
      if (!actual) throw new Error(`Expected truthy but got ${JSON.stringify(actual)}`);
    },
    toBeFalsy: () => {
      if (actual) throw new Error(`Expected falsy but got ${JSON.stringify(actual)}`);
    },
    toBeNull: () => {
      if (actual !== null) throw new Error(`Expected null but got ${JSON.stringify(actual)}`);
    },
    toBeUndefined: () => {
      if (actual !== undefined) throw new Error(`Expected undefined but got ${JSON.stringify(actual)}`);
    },
    toBeDefined: () => {
      if (actual === undefined) throw new Error('Expected defined but got undefined');
    },
    toBeNaN: () => {
      if (!Number.isNaN(actual)) throw new Error(`Expected NaN but got ${actual}`);
    },
    toContain: (item) => {
      if (Array.isArray(actual)) {
        if (!actual.includes(item)) throw new Error(`Expected array to contain ${JSON.stringify(item)}`);
      } else if (typeof actual === 'string') {
        if (!actual.includes(item)) throw new Error(`Expected string to contain "${item}"`);
      } else {
        throw new Error('toContain only works on arrays and strings');
      }
    },
    toContainEqual: (item) => {
      if (!Array.isArray(actual)) throw new Error('toContainEqual only works on arrays');
      if (!actual.some(v => deepEqual(v, item))) {
        throw new Error(`Expected array to contain ${JSON.stringify(item)}`);
      }
    },
    toHaveLength: (length) => {
      if (actual?.length !== length) {
        throw new Error(`Expected length ${length} but got ${actual?.length}`);
      }
    },
    toHaveProperty: function(path, value) {
      const parts = typeof path === 'string' ? path.split('.') : [path];
      let obj = actual;
      for (const part of parts) {
        if (obj == null || !(part in obj)) {
          throw new Error(`Expected object to have property "${path}"`);
        }
        obj = obj[part];
      }
      if (arguments.length > 1 && !deepEqual(obj, value)) {
        throw new Error(`Expected property "${path}" to be ${JSON.stringify(value)} but got ${JSON.stringify(obj)}`);
      }
    },
    toMatchObject: (expected) => {
      if (typeof actual !== 'object' || actual === null) {
        throw new Error('toMatchObject expects an object');
      }
      for (const key of Object.keys(expected)) {
        if (!deepEqual(actual[key], expected[key])) {
          throw new Error(`Expected property "${key}" to be ${JSON.stringify(expected[key])} but got ${JSON.stringify(actual[key])}`);
        }
      }
    },
    toThrow: (expected) => {
      if (typeof actual !== 'function') throw new Error('toThrow expects a function');
      let threw = false;
      let error;
      try {
        actual();
      } catch (e) {
        threw = true;
        error = e;
      }
      if (!threw) throw new Error('Expected function to throw');
      if (expected !== undefined) {
        if (typeof expected === 'string' && !error.message.includes(expected)) {
          throw new Error(`Expected error message to contain "${expected}" but got "${error.message}"`);
        }
        if (expected instanceof RegExp && !expected.test(error.message)) {
          throw new Error(`Expected error message to match ${expected} but got "${error.message}"`);
        }
        if (typeof expected === 'function' && !(error instanceof expected)) {
          throw new Error(`Expected error to be instance of ${expected.name}`);
        }
      }
    },
    toBeGreaterThan: (n) => {
      if (!(actual > n)) throw new Error(`Expected ${actual} to be greater than ${n}`);
    },
    toBeLessThan: (n) => {
      if (!(actual < n)) throw new Error(`Expected ${actual} to be less than ${n}`);
    },
    toBeGreaterThanOrEqual: (n) => {
      if (!(actual >= n)) throw new Error(`Expected ${actual} to be >= ${n}`);
    },
    toBeLessThanOrEqual: (n) => {
      if (!(actual <= n)) throw new Error(`Expected ${actual} to be <= ${n}`);
    },
    toBeCloseTo: (n, digits = 2) => {
      const diff = Math.abs(actual - n);
      const threshold = Math.pow(10, -digits) / 2;
      if (diff > threshold) {
        throw new Error(`Expected ${actual} to be close to ${n}`);
      }
    },
    toMatch: (pattern) => {
      if (typeof actual !== 'string') throw new Error('toMatch expects a string');
      const regex = typeof pattern === 'string' ? new RegExp(pattern) : pattern;
      if (!regex.test(actual)) {
        throw new Error(`Expected "${actual}" to match ${pattern}`);
      }
    },
    toBeInstanceOf: (cls) => {
      if (!(actual instanceof cls)) {
        throw new Error(`Expected instance of ${cls.name}`);
      }
    },
    toBeTypeOf: (type) => {
      if (typeof actual !== type) {
        throw new Error(`Expected typeof to be "${type}" but got "${typeof actual}"`);
      }
    },
  };

  matchers.not = {
    toBe: (expected) => {
      if (actual === expected) throw new Error(`Expected not ${JSON.stringify(expected)}`);
    },
    toEqual: (expected) => {
      if (deepEqual(actual, expected)) {
        throw new Error(`Expected not equal to ${JSON.stringify(expected)}`);
      }
    },
    toBeTruthy: () => {
      if (actual) throw new Error('Expected not truthy');
    },
    toBeFalsy: () => {
      if (!actual) throw new Error('Expected not falsy');
    },
    toBeNull: () => {
      if (actual === null) throw new Error('Expected not null');
    },
    toBeUndefined: () => {
      if (actual === undefined) throw new Error('Expected not undefined');
    },
    toBeDefined: () => {
      if (actual !== undefined) throw new Error('Expected undefined');
    },
    toContain: (item) => {
      if (Array.isArray(actual) && actual.includes(item)) {
        throw new Error(`Expected array not to contain ${JSON.stringify(item)}`);
      }
      if (typeof actual === 'string' && actual.includes(item)) {
        throw new Error(`Expected string not to contain "${item}"`);
      }
    },
    toHaveProperty: (path) => {
      const parts = typeof path === 'string' ? path.split('.') : [path];
      let obj = actual;
      try {
        for (const part of parts) {
          if (obj == null || !(part in obj)) return;
          obj = obj[part];
        }
        throw new Error(`Expected object not to have property "${path}"`);
      } catch {}
    },
    toThrow: () => {
      if (typeof actual !== 'function') throw new Error('toThrow expects a function');
      try {
        actual();
      } catch (e) {
        throw new Error('Expected function not to throw');
      }
    },
    toMatch: (pattern) => {
      if (typeof actual !== 'string') throw new Error('toMatch expects a string');
      const regex = typeof pattern === 'string' ? new RegExp(pattern) : pattern;
      if (regex.test(actual)) {
        throw new Error(`Expected "${actual}" not to match ${pattern}`);
      }
    },
  };

  matchers.resolves = new Proxy({}, {
    get: (_, prop) => async (...args) => {
      const resolved = await actual;
      return expect(resolved)[prop](...args);
    }
  });

  matchers.rejects = new Proxy({}, {
    get: (_, prop) => async (...args) => {
      try {
        await actual;
        throw new Error('Expected promise to reject');
      } catch (e) {
        if (e.message === 'Expected promise to reject') throw e;
        return expect(e)[prop](...args);
      }
    }
  });

  return matchers;
};


// Module exports object
const exports = {};
const pendingTests = [];
const testResults = { total: 0, passed: 0, failed: 0, skipped: 0, tests: [], duration: 0 };

// ============================================================
// USER CODE PLACEHOLDER
// ============================================================
// USER_MODULE_CODE
// USER_TEST_CODE

// ============================================================
// RPC SERVER - Expose exports via capnweb
// ============================================================
class ExportsRpcTarget extends RpcTarget {
  constructor() {
    super();
    for (const [key, value] of Object.entries(exports)) {
      if (typeof value === 'function') {
        this[key] = value;
      }
    }
  }

  list() {
    return Object.keys(exports);
  }

  get(name) {
    return exports[name];
  }
}

// ============================================================
// WORKER ENTRY POINT
// ============================================================
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Route: GET / - Return info about exports
    if (request.method === 'GET' && url.pathname === '/') {
      return Response.json({
        exports: Object.keys(exports),
        rpc: '/rpc',
        execute: '/execute'
      });
    }

    // Route: /rpc - capnweb RPC to module exports
    if (url.pathname === '/rpc') {
      return newWorkersRpcResponse(request, new ExportsRpcTarget());
    }

    // Route: GET /:name - Simple JSON endpoint to access exports
    if (request.method === 'GET' && url.pathname !== '/execute') {
      const name = url.pathname.slice(1);
      const value = exports[name];

      if (!(name in exports)) {
        return Response.json({ error: `Export "${name}" not found` }, { status: 404 });
      }

      if (typeof value !== 'function') {
        return Response.json({ result: value });
      }

      try {
        const args = [];
        const argsParam = url.searchParams.get('args');
        if (argsParam) {
          try {
            const parsed = JSON.parse(argsParam);
            if (Array.isArray(parsed)) args.push(...parsed);
            else args.push(parsed);
          } catch {
            args.push(argsParam);
          }
        } else {
          const params = Object.fromEntries(url.searchParams.entries());
          if (Object.keys(params).length > 0) {
            for (const [key, val] of Object.entries(params)) {
              const num = Number(val);
              params[key] = !isNaN(num) && val !== '' ? num : val;
            }
            args.push(params);
          }
        }
        const result = await value(...args);
        return Response.json({ result });
      } catch (e) {
        return Response.json({ error: e.message }, { status: 500 });
      }
    }

    // Route: /execute - Run tests and scripts
    let scriptResult = undefined;
    let scriptError = null;

    // USER_SCRIPT_CODE


    // Run all pending tests
    const testStart = Date.now();
    const hasOnly = pendingTests.some(t => t.only);
    const testsToRun = hasOnly ? pendingTests.filter(t => t.only || t.skip) : pendingTests;

    for (const { name, fn, hooks, skip } of testsToRun) {
      testResults.total++;

      if (skip) {
        testResults.skipped++;
        testResults.tests.push({ name, passed: true, skipped: true, duration: 0 });
        continue;
      }

      const start = Date.now();
      try {
        // Run beforeEach hooks
        if (hooks?.before) {
          for (const hook of hooks.before) {
            const hookResult = hook();
            if (hookResult && typeof hookResult.then === 'function') {
              await hookResult;
            }
          }
        }

        // Run the test
        const result = fn();
        if (result && typeof result.then === 'function') {
          await result;
        }

        // Run afterEach hooks
        if (hooks?.after) {
          for (const hook of hooks.after) {
            const hookResult = hook();
            if (hookResult && typeof hookResult.then === 'function') {
              await hookResult;
            }
          }
        }

        testResults.passed++;
        testResults.tests.push({ name, passed: true, duration: Date.now() - start });
      } catch (e) {
        testResults.failed++;
        testResults.tests.push({
          name,
          passed: false,
          error: e.message || String(e),
          duration: Date.now() - start
        });
      }
    }

    testResults.duration = Date.now() - testStart;


    const hasTests = pendingTests.length > 0;
    const success = scriptError === null && (!hasTests || testResults.failed === 0);

    return Response.json({
      success,
      value: scriptResult,
      logs,
      testResults: hasTests ? testResults : undefined,
      error: scriptError || undefined,
      duration: 0
    });
  }
};
