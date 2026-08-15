import baseConfig from '../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    // See apps/api/eslint.config.mjs — the worker is a NestJS application and
    // relies on the same runtime decorator metadata for dependency injection.
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },
];
