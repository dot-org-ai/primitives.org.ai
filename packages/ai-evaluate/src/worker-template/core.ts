/**
 * Worker scaffold and main template generation
 *
 * This module contains generateWorkerCode, which produces the complete worker
 * code for sandbox execution in both production (RPC test runner) and local
 * (embedded test runner) modes from a single template.
 */

import type { SDKConfig } from '../types.js'
import { CONSOLE_CAPTURE, getExportNames, wrapScriptForReturn } from './helpers.js'
import { transformModuleCode } from './code-transforms.js'
import { generateSDKCode, generateShouldCode } from './sdk-generator.js'
import { generateTestFrameworkCode, generateTestRunnerCode } from './test-generator.js'
import { SANDBOX_ENV_FUNCTION, facetEnvSource } from '../facets.js'
import { SDK_BINDING_KEY } from '../shared.js'

/**
 * Which test runner the generated worker uses for `/execute`.
 *
 * - `'rpc'` (default): proxies `describe`/`it`/`expect` to the loaded
 *   worker's `env.TEST` service binding (ai-tests, passed through by
 *   `buildWorkerCode`) over capnweb RPC. Requires the binding.
 * - `'embedded'`: bundles a vitest-compatible test framework into the worker
 *   itself, so no `TEST` binding is needed. This is what `evaluate()` falls
 *   back to when the environment has no TEST binding (local dev, or a
 *   deployment without ai-tests).
 *
 * Everything else about the worker (console capture, module embedding,
 * capnweb export RPC, GET /:name) is identical in both modes, so local and
 * production run the same template. Network policy is not in the template at
 * all: it is the loader's `globalOutbound` (see `../outbound.ts`).
 */
export type TestRunner = 'rpc' | 'embedded'

export interface GenerateWorkerCodeOptions {
  module?: string | undefined
  tests?: string | undefined
  script?: string | undefined
  sdk?: SDKConfig | boolean | undefined
  /** Import declarations placed at the true top level of the worker module */
  imports?: string[] | undefined
  /** Code run once at module scope, after console capture and before the user module */
  preamble?: string | undefined
  testRunner?: TestRunner | undefined
  /** The sandbox's facet, exposed to the script as `env.<binding>` (see ../facets.ts) */
  facet?: { binding: string; name: string } | undefined
}

/**
 * Generate the sandbox worker module.
 *
 * The result is a self-contained ES module that the Dynamic Workers loader
 * (`env.loader.get(id, ...)`) runs as `worker.js` alongside `capnweb.js`.
 */
export function generateWorkerCode(options: GenerateWorkerCodeOptions): string {
  const {
    module: rawModule = '',
    tests = '',
    script: rawScript = '',
    sdk,
    imports = [],
    preamble = '',
    testRunner = 'rpc',
    facet,
  } = options
  const sdkConfig = sdk === true ? {} : sdk || null
  const module = rawModule ? transformModuleCode(rawModule) : ''
  const script = rawScript ? wrapScriptForReturn(rawScript) : ''
  const exportNames = getExportNames(rawModule)
  const embedded = testRunner === 'embedded'

  // Hoisted imports (the user module's own, and the `imports` option's
  // bindings) - placed at true module top level
  const hoistedImports = imports.length > 0 ? imports.join('\n') + '\n' : ''

  // Test registration + run for /execute, per runner.
  const testSetupCode = embedded
    ? `
    // Embedded test framework (no TEST binding required)
    const pendingTests = [];
    const testResults = { total: 0, passed: 0, failed: 0, skipped: 0, tests: [], duration: 0 };
${generateTestFrameworkCode()}
`
    : `
    // Check for TEST service binding
    if (!__testBinding__) {
      return Response.json({
        success: false,
        error: 'TEST service binding not available. Ensure ai-tests worker is bound.',
        logs,
        duration: 0
      });
    }

    // Get the TestServiceCore via RPC. A service binding always has open(); its
    // connect() opens a TCP socket, so only a plain object may supply that instead.
    const testService = await (typeof __testBinding__.open === 'function'
      ? __testBinding__.open()
      : __testBinding__.connect());

    // Assertions run in the service, so their results arrive later than the test
    // code expects. Record the end of each chain, called or not, and settle them
    // before the test ends: 'expect(1).to.equal(2)' must fail without an await.
    let __chains__ = new Set();
    const __track__ = (target, parent) => {
      const chain = { target };
      __chains__.delete(parent);
      __chains__.add(chain);
      return new Proxy(function () {}, {
        get(_, key) {
          if (key === 'then') return (resolve, reject) => Promise.resolve(target).then(resolve, reject);
          if (typeof key === 'symbol') return undefined;
          return __track__(target[key], chain);
        },
        apply(_, __, args) {
          const result = target(...args);
          Promise.resolve(result).catch(() => {}); // reported by __settle__()
          return __track__(result, chain);
        },
      });
    };
    const __settle__ = async () => {
      const chains = __chains__;
      __chains__ = new Set();
      for (const { target } of chains) await target;
    };
    const __settled__ = (fn) => async () => {
      await fn();
      await __settle__();
    };

    // Suites also run in the service. Register one definition at a time, so that
    // each lands in the suite that encloses it.
    let __definitions__ = [];
    const __define__ = (method, name, fn) =>
      void __definitions__.push(() => testService[method](name, fn && __settled__(fn)));
    const __hook__ = (method) => (fn) =>
      void __definitions__.push(() => testService[method](__settled__(fn)));
    const __registerAll__ = async () => {
      const definitions = __definitions__;
      __definitions__ = [];
      for (const register of definitions) await register();
      await __settle__();
    };

    const describe = (name, fn) =>
      void __definitions__.push(() =>
        testService.describe(name, async () => {
          await fn();
          await __registerAll__();
        })
      );
    const it = (name, fn) => __define__('it', name, fn);
    const test = (name, fn) => __define__('test', name, fn);
    const expect = (value, message) => __track__(testService.expect(value, message));
    const should = (value) => __track__(testService.should(value));
    const assert = new Proxy(function () {}, {
      get: (_, key) => __track__(testService.assert)[key],
      apply: (_, __, args) => __track__(testService.assert)(...args),
    });
    const beforeEach = __hook__('beforeEach');
    const afterEach = __hook__('afterEach');
    const beforeAll = __hook__('beforeAll');
    const afterAll = __hook__('afterAll');

    // Add skip/only modifiers
    it.skip = (name, fn) => __define__('skip', name, fn);
    it.only = (name, fn) => __define__('only', name, fn);
    test.skip = it.skip;
    test.only = it.only;
`

  const testRunCode = embedded
    ? generateTestRunnerCode()
    : `
    try {
      await __registerAll__();
      testResults = await testService.run();
    } catch (e) {
      console.error('Test run error:', e.message);
      testResults = { total: 0, passed: 0, failed: 1, skipped: 0, tests: [], duration: 0, error: e.message };
    }
`

  return `
// Sandbox Worker Entry Point (testRunner: ${testRunner})
import { RpcTarget, newWorkersRpcResponse } from 'capnweb.js';
${hoistedImports}
const logs = [];

${sdkConfig ? generateShouldCode() : ''}

${sdkConfig ? generateSDKCode(sdkConfig) : '// SDK not enabled'}

${CONSOLE_CAPTURE}
${
  sdkConfig
    ? `
// Rejections that nobody handles, such as that of a call of the SDK without await. The runtime
// tells of none in the module code, which runs before the first request.
const __rejections__ = new Map();
const __nextTurn__ = setTimeout.bind(globalThis);
const __Promise__ = Promise;
addEventListener('unhandledrejection', ({ promise, reason }) => __rejections__.set(promise, reason));
addEventListener('rejectionhandled', ({ promise }) => __rejections__.delete(promise));
const __logError__ = console.error;
// Never throws: the script has its result by now. It can have replaced any global, such as Promise.
const __reportRejections__ = async () => {
  try {
    // The runtime tells of them only after the current turn
    await new __Promise__((resolve) => __nextTurn__(resolve, 0));
    for (const reason of __rejections__.values()) {
      try { __logError__('Unhandled rejection:', __thrown__(reason)); } catch {}
    }
    __rejections__.clear();
  } catch {}
};
`
    : ''
}
${preamble}

// ============================================================
// USER MODULE CODE (embedded at generation time)
// ============================================================
// Module exports object - exports become top-level variables
const exports = {};

${
  module
    ? `
// Execute module code
try {
${module}
} catch (e) {
  console.error('Module error:', e.message);
}
`
    : '// No module code provided'
}

// Expose all exports as top-level variables for tests and scripts
// This allows: export const add = (a, b) => a + b; then later: add(1, 2)
${
  rawModule
    ? `
const { ${exportNames} } = exports;
`.trim()
    : ''
}

// Logs emitted while evaluating the module belong to every request; logs from a
// previous /execute on a reused (content-addressed) isolate do not.
const __moduleLogCount__ = logs.length;

// ============================================================
// RPC SERVER - Expose exports via capnweb
// ============================================================
class ExportsRpcTarget extends RpcTarget {
  // Dynamically expose all exports as RPC methods
  constructor() {
    super();
    for (const [key, value] of Object.entries(exports)) {
      if (typeof value === 'function') {
        this[key] = value;
      }
    }
  }

  // List available exports
  list() {
    return Object.keys(exports);
  }

  // Get an export by name
  get(name) {
    return exports[name];
  }
}

// ============================================================
// WORKER ENTRY POINT
// ============================================================
// The sandbox env, as tests and the script see it: a frozen copy of the
// allowlisted bindings the loader was given (see buildSandboxEnv), minus
// the reserved SandboxHost stub, plus the facet proxy when there is one.
${facetEnvSource(facet)}

// The request, in a scope of its own: tests and the script are inlined here
// and see \`env\` (the sandbox env) and the TEST service, but neither the
// loader env nor the SandboxHost stub, which only the fetch handler and
// ${SANDBOX_ENV_FUNCTION} name.
const __handleRequest__ = async (request, env, __testBinding__) => {
    const url = new URL(request.url);
    logs.splice(__moduleLogCount__);
    ${sdkConfig ? '__rejections__.clear();' : ''}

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
      const name = url.pathname.slice(1); // Remove leading /
      const value = exports[name];

      // Check if export exists
      if (!(name in exports)) {
        return Response.json({ error: \`Export "\${name}" not found\` }, { status: 404 });
      }

      // If it's not a function, just return the value
      if (typeof value !== 'function') {
        return Response.json({ result: value });
      }

      // It's a function - parse args and call it
      try {
        const args = [];
        const argsParam = url.searchParams.get('args');
        if (argsParam) {
          // Support JSON array: ?args=[1,2,3]
          try {
            const parsed = JSON.parse(argsParam);
            if (Array.isArray(parsed)) {
              args.push(...parsed);
            } else {
              args.push(parsed);
            }
          } catch {
            // Not JSON, use as single string arg
            args.push(argsParam);
          }
        } else {
          // Support named params: ?a=1&b=2 -> passed as object
          const params = Object.fromEntries(url.searchParams.entries());
          if (Object.keys(params).length > 0) {
            // Try to parse numeric values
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
${testSetupCode}
    let scriptResult = undefined;
    let scriptError = null;
    ${embedded ? '' : 'let testResults = undefined;'}

    // ============================================================
    // USER TEST CODE (embedded at generation time)
    // ============================================================

    ${
      tests
        ? `
    // Register tests
    try {
${tests}
    } catch (e) {
      console.error('Test registration error:', e.message);
    }
    `
        : '// No test code provided'
    }

    // Execute user script
    ${
      script
        ? `
    try {
      scriptResult = await (async () => {
${script}
      })();
    } catch (e) {
      console.error('Script error:', e.message);
      scriptError = e.message;
    }
    `
        : '// No script code provided'
    }

    // Run tests if any were registered
    ${tests ? testRunCode : ''}

    ${sdkConfig ? 'await __reportRejections__();' : ''}

    const hasTests = ${tests ? 'true' : 'false'};
    const success = scriptError === null && (!hasTests || (testResults && testResults.failed === 0));

    return Response.json({
      success,
      value: scriptResult,
      logs,
      testResults: hasTests ? testResults : undefined,
      error: scriptError || undefined,
      duration: 0
    });
};

export default {
  fetch(request, __env__) {
    ${sdkConfig ? `__sdkHost__ = __env__[${JSON.stringify(SDK_BINDING_KEY)}] ?? null;` : ''}
    return __handleRequest__(request, ${SANDBOX_ENV_FUNCTION}(__env__)${
    embedded ? '' : ', __env__.TEST'
  });
  }
};
`
}
