import js from '@eslint/js'
import eslintConfigPrettier from 'eslint-config-prettier'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import perfectionist from 'eslint-plugin-perfectionist'
import reactPlugin from 'eslint-plugin-react'
import reactCompiler from 'eslint-plugin-react-compiler'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import unicorn from 'eslint-plugin-unicorn'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const reactCompilerRecommended = reactCompiler.configs.recommended

export default defineConfig([
  globalIgnores(['dist', 'node_modules', 'public', 'test-results', 'playwright-report']),
  {
    extends: [
      js.configs.recommended,
      ...tseslint.configs.strict,
      ...tseslint.configs.stylistic,
      reactPlugin.configs.flat.recommended,
      reactPlugin.configs.flat['jsx-runtime'],
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
      jsxA11y.flatConfigs.recommended,
      perfectionist.configs['recommended-natural'],
      'unicorn/recommended',
    ],
    files: ['**/*.{ts,tsx,js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        ecmaFeatures: { jsx: true },
        projectService: {
          allowDefaultProject: ['eslint.config.js', 'commitlint.config.js'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
      sourceType: 'module',
    },
    plugins: {
      ...reactCompilerRecommended.plugins,
      unicorn,
    },
    rules: {
      ...reactCompilerRecommended.rules,
      '@typescript-eslint/consistent-type-imports': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
      'react/prop-types': 'off',
      'react/react-in-jsx-scope': 'off',
      'unicorn/consistent-boolean-name': [
        'error',
        { ignore: ['^use[A-Z]', '^requestPersistence$', '\\$$'] },
      ],
      'unicorn/consistent-class-member-order': 'off',
      'unicorn/consistent-function-scoping': 'off',
      'unicorn/explicit-length-check': 'off',
      'unicorn/filename-case': [
        'error',
        {
          cases: {
            kebabCase: true,
            pascalCase: true,
          },
        },
      ],
      'unicorn/import-style': 'off',
      'unicorn/name-replacements': 'off',
      'unicorn/no-array-callback-reference': 'off',
      'unicorn/no-array-for-each': 'off',
      'unicorn/no-array-sort': 'off',
      'unicorn/no-asterisk-prefix-in-documentation-comments': 'off',
      'unicorn/no-global-object-property-assignment': 'off',
      'unicorn/no-negated-condition': 'off',
      'unicorn/no-new-array': 'off',
      'unicorn/no-null': 'off', // Legend State and other libs use null
      'unicorn/no-top-level-assignment-in-function': 'off',
      'unicorn/no-unnecessary-global-this': 'off',
      'unicorn/no-useless-undefined': 'off',
      'unicorn/prefer-add-event-listener': 'off',
      'unicorn/prefer-array-from-async': 'off',
      'unicorn/prefer-dom-node-text-content': 'off',
      'unicorn/prefer-https': 'off',
      'unicorn/prefer-module': 'off',
      'unicorn/prefer-top-level-await': 'off',
      'unicorn/prevent-abbreviations': 'off',
      'unicorn/single-line-block-comment-style': 'off',
    },
    settings: {
      react: {
        version: '19.3',
      },
    },
  },
  {
    files: ['src/components/results/VirtualizedQueueTableBody.tsx'],
    rules: { 'react-hooks/incompatible-library': 'off' },
  },
  eslintConfigPrettier,
])
