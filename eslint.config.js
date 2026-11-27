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
import { readFileSync } from 'node:fs'
import tseslint from 'typescript-eslint'

const reactCompilerRecommended = reactCompiler.configs.recommended
const packageJson = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'))
const reactVersion = /\d+(?:\.\d+){0,2}/.exec(packageJson.dependencies.react)?.[0]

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
      'perfectionist/sort-classes': [
        'error',
        {
          groups: [
            'index-signature',
            'static-property',
            'static-block',
            'static-method',
            'private-property',
            'property',
            'constructor',
            'private-method',
            ['get-method', 'set-method'],
            'method',
            'unknown',
          ],
          type: 'natural',
        },
      ],
      'react/prop-types': 'off',
      'react/react-in-jsx-scope': 'off',
      'unicorn/consistent-boolean-name': [
        'error',
        { ignore: ['^use[A-Z]', '^requestPersistence$', '^isLargeFileInFlight\\$$'] },
      ],
      'unicorn/filename-case': [
        'error',
        {
          cases: {
            kebabCase: true,
            pascalCase: true,
          },
        },
      ],
      'unicorn/name-replacements': [
        'error',
        {
          replacements: {
            args: false, // rest-parameter convention
            cb: false,
            ctx: false, // canvas and worker context
            dir: false, // the suggested replacement is `direction`, wrong for paths
            doc: false, // the suggested replacement shadows the DOM `document`
            e: false, // error and event are both common
            ev: false,
            ext: false, // file extension
            fn: false,
            i: false, // loop index
            idx: false,
            j: false, // inner loop index
            opts: false,
            params: false,
            prev: false, // React state updater convention
            props: false, // React convention, also covers *Props types
            ref: false, // React convention, also covers *Ref variables
            res: false,
            src: false, // HTML and CSS attribute name
            utils: false, // conventional module name
          },
        },
      ],
      'unicorn/no-asterisk-prefix-in-documentation-comments': 'off', // contradicts the JSDoc and TSDoc layout that editors and TypeScript read
      'unicorn/no-null': 'off', // Legend State and other libs use null
      'unicorn/no-top-level-assignment-in-function': 'off', // module-level singletons (pool, caches, flags) are reassigned on purpose
      'unicorn/no-unnecessary-global-this': 'off', // the autofix breaks feature detection and the explicit prefix marks window or worker globals
      'unicorn/single-line-block-comment-style': 'off', // would turn one-line JSDoc into line comments, which TSDoc tooling ignores
    },
    settings: {
      react: {
        version: reactVersion,
      },
    },
  },
  {
    files: ['src/components/results/VirtualizedQueueTableBody.tsx'],
    rules: { 'react-hooks/incompatible-library': 'off' }, // useVirtualizer returns unmemoizable functions, the compiler skips this file
  },
  eslintConfigPrettier,
])
