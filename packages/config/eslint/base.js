import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'

/** @type {import('eslint').Linter.Config[]} */
export const ignores = [
  {
    ignores: ['**/dist/**', '**/node_modules/**', '**/.turbo/**', '**/coverage/**', '**/.next/**'],
  },
]

// no-undef is off for TypeScript, where the compiler reports unknown names. Plain JavaScript has no
// such check, so the rule stays on there and needs the names every supported runtime (Node 18+ and
// Workers) defines.
const runtimeGlobals = Object.fromEntries(
  [
    'AbortController',
    'AbortSignal',
    'Buffer',
    'Headers',
    'ReadableStream',
    'Request',
    'Response',
    'TextDecoder',
    'TextEncoder',
    'URL',
    'URLSearchParams',
    'WritableStream',
    'clearInterval',
    'clearTimeout',
    'console',
    'crypto',
    'fetch',
    'performance',
    'process',
    'queueMicrotask',
    'setInterval',
    'setTimeout',
    'structuredClone',
  ].map((name) => [name, 'readonly'])
)

/** @type {import('eslint').Linter.Config[]} */
export const base = [
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  ...ignores,
  {
    files: ['**/*.{js,mjs,cjs,jsx}'],
    languageOptions: { globals: runtimeGlobals },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
]

export default base
