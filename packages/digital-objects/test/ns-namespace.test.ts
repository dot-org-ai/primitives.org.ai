/**
 * Namespace ID Validation Tests
 *
 * Tests for validateNamespaceId(). A namespace ID names a Durable Object.
 * namespace.integration.ts covers the fetch handler on real Durable Objects.
 *
 * Issue: aip-b5g0
 *
 * Valid namespace IDs:
 * - Alphanumeric characters (a-z, A-Z, 0-9)
 * - Hyphens (-)
 * - Underscores (_)
 * - Length: 1-64 characters
 *
 * Invalid namespace IDs:
 * - Empty string
 * - Dots, slashes, special characters
 * - Length > 64 characters
 */

import { describe, it, expect } from 'vitest'
import { validateNamespaceId } from '../src/scope.js'

describe('Namespace ID Validation', () => {
  describe('validateNamespaceId()', () => {
    describe('valid namespace patterns', () => {
      it('should accept simple alphanumeric namespaces', () => {
        expect(validateNamespaceId('default')).toBe(true)
        expect(validateNamespaceId('tenant1')).toBe(true)
        expect(validateNamespaceId('MyNamespace')).toBe(true)
        expect(validateNamespaceId('UPPERCASE')).toBe(true)
        expect(validateNamespaceId('lowercase')).toBe(true)
        expect(validateNamespaceId('MixedCase123')).toBe(true)
      })

      it('should accept namespaces with hyphens', () => {
        expect(validateNamespaceId('my-namespace')).toBe(true)
        expect(validateNamespaceId('tenant-1')).toBe(true)
        expect(validateNamespaceId('a-b-c-d')).toBe(true)
        expect(validateNamespaceId('My-Mixed-Case')).toBe(true)
      })

      it('should accept namespaces with underscores', () => {
        expect(validateNamespaceId('my_namespace')).toBe(true)
        expect(validateNamespaceId('tenant_1')).toBe(true)
        expect(validateNamespaceId('a_b_c_d')).toBe(true)
        expect(validateNamespaceId('My_Mixed_Case')).toBe(true)
      })

      it('should accept namespaces with mixed hyphens and underscores', () => {
        expect(validateNamespaceId('my-namespace_v1')).toBe(true)
        expect(validateNamespaceId('tenant_1-prod')).toBe(true)
        expect(validateNamespaceId('a_b-c_d')).toBe(true)
      })

      it('should accept single character namespaces', () => {
        expect(validateNamespaceId('a')).toBe(true)
        expect(validateNamespaceId('Z')).toBe(true)
        expect(validateNamespaceId('1')).toBe(true)
        expect(validateNamespaceId('_')).toBe(true)
        expect(validateNamespaceId('-')).toBe(true)
      })

      it('should accept namespaces starting with numbers', () => {
        expect(validateNamespaceId('123')).toBe(true)
        expect(validateNamespaceId('1st-tenant')).toBe(true)
        expect(validateNamespaceId('2_namespace')).toBe(true)
      })

      it('should accept maximum length namespace (64 chars)', () => {
        const maxLengthNs = 'a'.repeat(64)
        expect(validateNamespaceId(maxLengthNs)).toBe(true)
      })
    })

    describe('invalid namespace patterns', () => {
      it('should reject empty string', () => {
        expect(validateNamespaceId('')).toBe(false)
      })

      it('should reject namespaces with dots', () => {
        expect(validateNamespaceId('namespace.v1')).toBe(false)
        expect(validateNamespaceId('a.b.c')).toBe(false)
        expect(validateNamespaceId('.hidden')).toBe(false)
        expect(validateNamespaceId('trailing.')).toBe(false)
      })

      it('should reject namespaces with slashes', () => {
        expect(validateNamespaceId('namespace/v1')).toBe(false)
        expect(validateNamespaceId('a/b/c')).toBe(false)
        expect(validateNamespaceId('/leading')).toBe(false)
        expect(validateNamespaceId('trailing/')).toBe(false)
        expect(validateNamespaceId('back\\slash')).toBe(false)
      })

      it('should reject namespaces with special characters', () => {
        expect(validateNamespaceId('namespace!')).toBe(false)
        expect(validateNamespaceId('namespace@')).toBe(false)
        expect(validateNamespaceId('namespace#')).toBe(false)
        expect(validateNamespaceId('namespace$')).toBe(false)
        expect(validateNamespaceId('namespace%')).toBe(false)
        expect(validateNamespaceId('namespace^')).toBe(false)
        expect(validateNamespaceId('namespace&')).toBe(false)
        expect(validateNamespaceId('namespace*')).toBe(false)
        expect(validateNamespaceId('namespace(')).toBe(false)
        expect(validateNamespaceId('namespace)')).toBe(false)
        expect(validateNamespaceId('namespace=')).toBe(false)
        expect(validateNamespaceId('namespace+')).toBe(false)
        expect(validateNamespaceId('namespace[')).toBe(false)
        expect(validateNamespaceId('namespace]')).toBe(false)
        expect(validateNamespaceId('namespace{')).toBe(false)
        expect(validateNamespaceId('namespace}')).toBe(false)
        expect(validateNamespaceId('namespace|')).toBe(false)
        expect(validateNamespaceId('namespace;')).toBe(false)
        expect(validateNamespaceId('namespace:')).toBe(false)
        expect(validateNamespaceId("namespace'")).toBe(false)
        expect(validateNamespaceId('namespace"')).toBe(false)
        expect(validateNamespaceId('namespace<')).toBe(false)
        expect(validateNamespaceId('namespace>')).toBe(false)
        expect(validateNamespaceId('namespace,')).toBe(false)
        expect(validateNamespaceId('namespace?')).toBe(false)
        expect(validateNamespaceId('namespace`')).toBe(false)
        expect(validateNamespaceId('namespace~')).toBe(false)
      })

      it('should reject namespaces with spaces', () => {
        expect(validateNamespaceId('my namespace')).toBe(false)
        expect(validateNamespaceId(' leading')).toBe(false)
        expect(validateNamespaceId('trailing ')).toBe(false)
        expect(validateNamespaceId('  ')).toBe(false)
      })

      it('should reject namespaces exceeding 64 characters', () => {
        const tooLongNs = 'a'.repeat(65)
        expect(validateNamespaceId(tooLongNs)).toBe(false)
      })

      it('should reject very long namespaces', () => {
        const veryLongNs = 'a'.repeat(100)
        expect(validateNamespaceId(veryLongNs)).toBe(false)

        const extremelyLongNs = 'a'.repeat(1000)
        expect(validateNamespaceId(extremelyLongNs)).toBe(false)
      })

      it('should reject namespaces with unicode characters', () => {
        expect(validateNamespaceId('namespace\u0000')).toBe(false) // null byte
        expect(validateNamespaceId('namespace\u00e9')).toBe(false) // é
        expect(validateNamespaceId('namespace\u4e2d')).toBe(false) // 中
        expect(validateNamespaceId('\u2603')).toBe(false) // snowman emoji
      })

      it('should reject namespaces with newlines or tabs', () => {
        expect(validateNamespaceId('namespace\n')).toBe(false)
        expect(validateNamespaceId('namespace\r')).toBe(false)
        expect(validateNamespaceId('namespace\t')).toBe(false)
        expect(validateNamespaceId('\nleading')).toBe(false)
      })
    })

    describe('edge cases', () => {
      it('should handle boundary length (63, 64, 65 characters)', () => {
        expect(validateNamespaceId('a'.repeat(63))).toBe(true) // just under
        expect(validateNamespaceId('a'.repeat(64))).toBe(true) // exactly at limit
        expect(validateNamespaceId('a'.repeat(65))).toBe(false) // just over
      })
    })
  })
})
