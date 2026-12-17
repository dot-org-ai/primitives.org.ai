import config from '@org.ai/config/eslint'

export default [
  ...config,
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
