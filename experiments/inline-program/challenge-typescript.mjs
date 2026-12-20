import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const [compiler, syntaxPhase = 'syntax'] = process.argv.slice(2)
if (!compiler) throw Error('Usage: bun challenge-typescript.mjs /path/to/portable-ts.mjs [syntax|typecheck]')
const { compileTypeScriptFixture } = await import(pathToFileURL(resolve(compiler)))
const fixture = {
  './types.ts': 'export type Count = number;',
  './state.ts': 'import type { Count } from "./types.js"; export let count: Count = 1; export function set(n: Count): void { count = n; }',
  './entry.ts': 'import { count as value, set as mutate } from "./state.js"; declare function observe(n: number): void; export function run(): void { observe(value); mutate(7); }',
}
assert.equal(compileTypeScriptFixture(fixture).plan.steps.length, 2)
for (const [source, phase] of [
  [fixture['./entry.ts'].replace('mutate(7)', 'mutate(1 + 6)'), 'runtime-profile'],
  [fixture['./entry.ts'].replace('mutate(7)', 'mutate("7")'), 'typecheck'],
  [fixture['./entry.ts'].replace('mutate(7)', 'mutate('), syntaxPhase],
  [fixture['./entry.ts'].replace('mutate(7)', 'mutate(7 as number)'), null],
]) {
  const run = () => compileTypeScriptFixture({ ...fixture, './entry.ts': source })
  if (phase) assert.throws(run, (e) => e.phase === phase)
  else assert.equal(run().plan.steps.length, 2)
}
console.log('Independent TS pass/unsupported/type-error distinctions passed; syntax classification matches revision')
