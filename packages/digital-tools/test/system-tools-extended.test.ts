/**
 * Extended Tests for System Tools
 *
 * Additional comprehensive tests for filesystem, git, and bash tools.
 */

import { describe, it, expect, beforeEach } from 'vitest'
// Import directly from the source file to ensure proper resolution
import {
  // Filesystem tools
  fsRead,
  fsDelete,
  fsxTools,

  // Git tools
  gitClone,
  gitAdd,
  gitCommit,
  gitCheckout,
  gitPush,
  gitxTools,

  // Bash tools
  bashExec,
  bashAnalyze,
  bashScript,
  bashEnv,
  bashxTools,

  // Combined
  systemTools,
} from '../src/tools/system.js'

import { registry } from '../src/index.js'

describe('Filesystem Tools Extended', () => {
  describe('fsRead - parameter validation', () => {
    it('requires path parameter', () => {
      const pathParam = fsRead.parameters.find((p) => p.name === 'path')
      expect(pathParam?.required).toBe(true)
    })

    it('has optional encoding parameter', () => {
      const encodingParam = fsRead.parameters.find((p) => p.name === 'encoding')
      expect(encodingParam?.required).toBe(false)
    })

    it('has 2 parameters', () => {
      expect(fsRead.parameters).toHaveLength(2)
    })
  })

  describe('fsDelete - security', () => {
    it('requires confirmation', () => {
      expect(fsDelete.requiresConfirmation).toBe(true)
    })

    it('has write permission', () => {
      expect(fsDelete.permissions?.[0]?.type).toBe('write')
    })
  })
})

describe('Git Tools Extended', () => {
  describe('gitClone - handler behavior', () => {
    it('requires url parameter', () => {
      const urlParam = gitClone.parameters.find((p) => p.name === 'url')
      expect(urlParam?.required).toBe(true)
    })
  })

  describe('gitAdd - handler behavior', () => {
    it('requires files parameter', () => {
      const filesParam = gitAdd.parameters.find((p) => p.name === 'files')
      expect(filesParam?.required).toBe(true)
    })
  })

  describe('gitCommit - handler behavior', () => {
    it('requires message parameter', () => {
      const msgParam = gitCommit.parameters.find((p) => p.name === 'message')
      expect(msgParam?.required).toBe(true)
    })
  })

  describe('gitCheckout - handler behavior', () => {
    it('requires ref parameter', () => {
      const refParam = gitCheckout.parameters.find((p) => p.name === 'ref')
      expect(refParam?.required).toBe(true)
    })
  })

  describe('gitPush - security', () => {
    it('requires confirmation', () => {
      expect(gitPush.requiresConfirmation).toBe(true)
    })

    it('has write permission', () => {
      expect(gitPush.permissions?.[0]?.type).toBe('write')
    })
  })
})

describe('Bash Tools Extended', () => {
  describe('bashExec - security', () => {
    it('requires confirmation', () => {
      expect(bashExec.requiresConfirmation).toBe(true)
    })

    it('has restricted security level', () => {
      expect(bashExec.securityLevel).toBe('restricted')
    })

    it('has execute permission on shell', () => {
      expect(bashExec.permissions?.[0]?.type).toBe('execute')
      expect(bashExec.permissions?.[0]?.resource).toBe('shell')
    })
  })

  describe('bashExec - handler behavior', () => {
    it('requires command parameter', () => {
      const cmdParam = bashExec.parameters.find((p) => p.name === 'command')
      expect(cmdParam?.required).toBe(true)
    })
  })

  describe('bashAnalyze - safety detection', () => {
    it('is idempotent', () => {
      expect(bashAnalyze.idempotent).toBe(true)
    })
  })

  describe('bashScript - security', () => {
    it('requires confirmation', () => {
      expect(bashScript.requiresConfirmation).toBe(true)
    })

    it('has restricted security level', () => {
      expect(bashScript.securityLevel).toBe('restricted')
    })

    it('requires script parameter', () => {
      const scriptParam = bashScript.parameters.find((p) => p.name === 'script')
      expect(scriptParam?.required).toBe(true)
    })
  })

  describe('bashEnv - handler behavior', () => {
    it('is idempotent', () => {
      expect(bashEnv.idempotent).toBe(true)
    })
  })
})

describe('Tool Collections', () => {
  describe('fsxTools', () => {
    it('has 6 tools', () => {
      expect(fsxTools).toHaveLength(6)
    })

    it('all tools have system category', () => {
      expect(fsxTools.every((t) => t.category === 'system')).toBe(true)
    })

    it('all tools have filesystem subcategory', () => {
      expect(fsxTools.every((t) => t.subcategory === 'filesystem')).toBe(true)
    })

    it('all tools have fsx tag', () => {
      expect(fsxTools.every((t) => t.tags?.includes('fsx'))).toBe(true)
    })
  })

  describe('gitxTools', () => {
    it('has 10 tools', () => {
      expect(gitxTools).toHaveLength(10)
    })

    it('all tools have development category', () => {
      expect(gitxTools.every((t) => t.category === 'development')).toBe(true)
    })

    it('all tools have git subcategory', () => {
      expect(gitxTools.every((t) => t.subcategory === 'git')).toBe(true)
    })

    it('all tools have gitx tag', () => {
      expect(gitxTools.every((t) => t.tags?.includes('gitx'))).toBe(true)
    })
  })

  describe('bashxTools', () => {
    it('has 4 tools', () => {
      expect(bashxTools).toHaveLength(4)
    })

    it('all tools have system category', () => {
      expect(bashxTools.every((t) => t.category === 'system')).toBe(true)
    })

    it('all tools have shell subcategory', () => {
      expect(bashxTools.every((t) => t.subcategory === 'shell')).toBe(true)
    })

    it('all tools have bashx tag', () => {
      expect(bashxTools.every((t) => t.tags?.includes('bashx'))).toBe(true)
    })
  })

  describe('systemTools', () => {
    it('combines all system tool collections', () => {
      const expectedCount = fsxTools.length + gitxTools.length + bashxTools.length
      expect(systemTools).toHaveLength(expectedCount)
    })

    it('contains fsxTools', () => {
      const ids = systemTools.map((t) => t.id)
      for (const tool of fsxTools) {
        expect(ids).toContain(tool.id)
      }
    })

    it('contains gitxTools', () => {
      const ids = systemTools.map((t) => t.id)
      for (const tool of gitxTools) {
        expect(ids).toContain(tool.id)
      }
    })

    it('contains bashxTools', () => {
      const ids = systemTools.map((t) => t.id)
      for (const tool of bashxTools) {
        expect(ids).toContain(tool.id)
      }
    })
  })
})

describe('System Tools Registry Integration', () => {
  beforeEach(() => {
    registry.clear()
  })

  it('registers system tools directly', () => {
    // Register system tools directly
    for (const tool of systemTools) {
      registry.register(tool)
    }

    // Check a sample from each collection
    expect(registry.has('system.fs.read')).toBe(true)
    expect(registry.has('system.git.status')).toBe(true)
    expect(registry.has('system.bash.exec')).toBe(true)
  })

  it('can query by system category', () => {
    for (const tool of systemTools) {
      registry.register(tool)
    }

    const tools = registry.byCategory('system')
    // Should include fsx and bash tools
    expect(tools.some((t) => t.id === 'system.fs.read')).toBe(true)
    expect(tools.some((t) => t.id === 'system.bash.exec')).toBe(true)
  })

  it('can query by development category', () => {
    for (const tool of systemTools) {
      registry.register(tool)
    }

    const tools = registry.byCategory('development')
    // Should include git tools
    expect(tools.some((t) => t.id === 'system.git.init')).toBe(true)
    expect(tools.some((t) => t.id === 'system.git.commit')).toBe(true)
  })

  it('can find tools by fsx tag', () => {
    for (const tool of systemTools) {
      registry.register(tool)
    }

    const tools = registry.query({ tags: ['fsx'] })
    expect(tools.length).toBe(6) // fsxTools has 6 tools
  })

  it('can find tools by gitx tag', () => {
    for (const tool of systemTools) {
      registry.register(tool)
    }

    const tools = registry.query({ tags: ['gitx'] })
    expect(tools.length).toBe(10) // gitxTools has 10 tools
  })

  it('can find tools by bashx tag', () => {
    for (const tool of systemTools) {
      registry.register(tool)
    }

    const tools = registry.query({ tags: ['bashx'] })
    expect(tools.length).toBe(4) // bashxTools has 4 tools
  })
})
