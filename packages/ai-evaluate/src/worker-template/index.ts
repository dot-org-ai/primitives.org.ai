/**
 * Worker template module for sandbox execution
 *
 * This module provides functions to generate worker code for sandboxed execution.
 * The generated code is stringified and sent to the worker loader.
 *
 * @module worker-template
 */

// Main public API - the one worker code generator. The former dev template
// is `generateWorkerCode({ testRunner: 'embedded' })`; its 2.4 alias is gone
// in 2.7.0.
export { generateWorkerCode } from './core.js'
export type { GenerateWorkerCodeOptions, TestRunner } from './core.js'

// SDK code generation (local and remote modes)
export { generateSDKCode, generateShouldCode } from './sdk-generator.js'

// Test framework embedding
export { generateTestFrameworkCode, generateTestRunnerCode } from './test-generator.js'

// Module transformation and export detection
export { transformModuleCode, hoistImports } from './code-transforms.js'
export type { HoistedImports } from './code-transforms.js'

// Shared utility functions
export { CONSOLE_CAPTURE, getExportNames, wrapScriptForReturn } from './helpers.js'
