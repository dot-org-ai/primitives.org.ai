import config from '@org.ai/config/eslint'

export default [
  ...config,
  {
    // Build output, although both are read from the source tree: ai-evaluate commits what
    // scripts/build-static.ts writes (it embeds the third-party capnweb bundle), and fumadocs-mdx
    // writes site/.source on install. test/static.test.ts checks that the former parses.
    ignores: ['packages/ai-evaluate/public/**', 'site/.source/**'],
  },
  {
    // Browser code. The TypeScript sources need no globals list.
    files: ['site/components/**/*.js'],
    languageOptions: { globals: { window: 'readonly' } },
  },
  {
    files: ['packages/*/spec.mjs', 'packages/digital-specs/**/*.mjs', 'verification/**/*.mjs'],
    languageOptions: {
      globals: {
        URL: 'readonly',
        Response: 'readonly',
        fetch: 'readonly',
        structuredClone: 'readonly',
        console: 'readonly',
        process: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
      },
    },
  },
]
