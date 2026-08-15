import baseConfig from '../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    // The API is a NestJS application: essentially every file here declares
    // decorated providers, controllers or modules whose dependencies are
    // resolved from emitted `design:paramtypes` metadata. `import type` erases
    // the class at runtime and breaks injection, so the rule is off for the
    // whole app rather than fought file by file.
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },
];
