import { describe } from 'vitest'
import { keepsOverlappingCallsApart } from '../context-per-call.js'

describe('withContext() in workerd', () => {
  keepsOverlappingCallsApart()
})
