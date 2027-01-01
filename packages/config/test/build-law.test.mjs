import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'
import { getPackageDirs } from '../../../scripts/packages.ts'

test('a package with a type error builds nothing', () => {
  const configs = getPackageDirs()
    .map((dir) => join(dir, 'tsconfig.json'))
    .filter(existsSync)
  assert.ok(configs.length > 20)
  const emitting = configs.filter((path) => {
    const { config } = ts.readConfigFile(path, ts.sys.readFile)
    const { options } = ts.parseJsonConfigFileContent(config, ts.sys, join(path, '..'))
    return !options.noEmit && !options.noEmitOnError
  })
  assert.deepEqual(emitting, [], 'set noEmitOnError in tsconfig.base.json and extend it')
})
