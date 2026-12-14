import tseslint from 'typescript-eslint';

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', 'docs/evidence/**'] },
  {
    files: ['packages/**/*.js', 'apps/**/*.js', 'scripts/*.mjs', '.pi/**/*.js'],
    rules: {
      'max-statements-per-line': ['error', { max: 1 }],
      'no-sequences': 'error',
      'one-var': ['error', 'never'],
    },
  },
  {
    files: ['packages/**/src/**/*.ts', 'apps/api/src/**/*.ts', 'apps/web/src/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-function-return-type': [
        'error',
        {
          allowExpressions: true,
          allowTypedFunctionExpressions: true,
          allowHigherOrderFunctions: true,
        },
      ],
      'max-statements-per-line': ['error', { max: 1 }],
      'no-sequences': 'error',
      'one-var': ['error', 'never'],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-constant-condition': 'error',
      'no-unreachable': 'error',
      'no-debugger': 'error',
      'no-duplicate-case': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
    },
  },
];
