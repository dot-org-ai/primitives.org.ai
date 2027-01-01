import { describe } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import { selectsRecords } from './selecting.suite.js'

describe('the memory provider', () => selectsRecords((work) => work(new MemoryProvider())))
