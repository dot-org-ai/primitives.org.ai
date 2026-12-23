import { describe } from 'vitest'
import { MemoryProvider } from '../src/memory-provider.js'
import { sortsRecords } from './sorting.suite.js'

describe('the memory provider', () => sortsRecords((work) => work(new MemoryProvider())))
