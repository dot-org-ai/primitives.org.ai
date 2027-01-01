/**
 * The organizational types and progress helpers live in `@org.ai/types`. This package keeps
 * exporting them, from its root and from its `types` and `utils` subpaths.
 */

import { describe, expect, it } from 'vitest'
import * as foundation from '@org.ai/types'
import * as root from '../src/index.js'
import * as types from '../src/types/index.js'
import * as utils from '../src/utils/index.js'

describe('names that moved to @org.ai/types', () => {
  it.each([
    [
      'org.ai/types',
      types,
      ['createRole', 'createTeam', 'isGoal', 'isKPI', 'isOKR', 'isRole', 'isTeam'],
    ],
    [
      'org.ai/utils',
      utils,
      ['calculateGap', 'calculateProgress', 'calculateProgressPercent', 'isOnTrack'],
    ],
  ])('%s and org.ai export the same functions as before', (_, subpath, names) => {
    expect(Object.keys(subpath).sort()).toEqual(names)
    expect(root).toMatchObject(subpath)
    expect(foundation).toMatchObject(subpath)
  })

  it('org.ai exports everything that @org.ai/types does', () => {
    expect({ ...root }).toEqual({ ...foundation })
  })
})
