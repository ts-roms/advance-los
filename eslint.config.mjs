import nx from '@nx/eslint-plugin';
import tseslint from 'typescript-eslint';
import js from '@eslint/js';

/**
 * Workspace lint configuration.
 *
 * The interesting part of this file is not the style rules — it is the three
 * orthogonal tag systems that make the architecture in `docs/architecture/`
 * mechanically enforceable instead of merely documented:
 *
 *   type:*      What kind of thing a project is (app / module / infra / ui / util / contract).
 *               Controls which *layer* may depend on which.
 *
 *   tier:*      Where a project sits in the dependency direction of the platform.
 *               A project may only depend on its own tier or lower. This makes
 *               dependency cycles between bounded contexts structurally impossible,
 *               rather than something a reviewer has to notice.
 *
 *   platform:*  Which runtime the code is allowed to execute in (node / web / shared).
 *               This is a security control: it prevents server-only code — Prisma
 *               clients, secrets, KYC provider credentials — from being reachable
 *               from a browser bundle.
 *
 * Every project's `tags` live in its own package.json under `nx.tags`.
 */
export default tseslint.config(
  {
    ignores: [
      '**/dist',
      '**/.next',
      '**/node_modules',
      '**/coverage',
      '**/.nx',
      '**/generated',
      'prisma/generated',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...nx.configs['flat/base'],
  ...nx.configs['flat/typescript'],
  ...nx.configs['flat/javascript'],

  // ---------------------------------------------------------------------------
  // Architectural boundaries
  // ---------------------------------------------------------------------------
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          // Deep imports are banned: every cross-project import must go through
          // the project's public `index.ts`. This is what makes a module's
          // surface area an actual contract.
          allow: [],
          depConstraints: [
            // --- Layer: what may depend on what kind of thing -----------------
            {
              sourceTag: 'type:app',
              onlyDependOnLibsWithTags: [
                'type:module',
                'type:infra',
                'type:ui',
                'type:util',
                'type:contract',
              ],
            },
            {
              // A bounded context may use technical capabilities and contracts,
              // and may depend on lower-tier contexts (see tier rules below).
              // It may NOT depend on the design system or on an application.
              sourceTag: 'type:module',
              onlyDependOnLibsWithTags: [
                'type:module',
                'type:infra',
                'type:util',
                'type:contract',
              ],
            },
            {
              sourceTag: 'type:infra',
              onlyDependOnLibsWithTags: ['type:infra', 'type:util', 'type:contract'],
            },
            {
              // The design system knows about shared types and utilities, and
              // nothing whatsoever about lending business logic.
              sourceTag: 'type:ui',
              onlyDependOnLibsWithTags: ['type:ui', 'type:util', 'type:contract'],
            },
            {
              sourceTag: 'type:contract',
              onlyDependOnLibsWithTags: ['type:contract', 'type:util'],
            },
            {
              sourceTag: 'type:util',
              onlyDependOnLibsWithTags: ['type:util'],
            },

            // --- Direction: prevents cycles between bounded contexts ----------
            // tier:0 foundation (types, validation, permissions, rule engine)
            // tier:1 technical  (database, auth, audit, storage)
            // tier:2 core       (customer, kyc, loan-products, documents)
            // tier:3 originate  (loan-applications, credit, collateral, approvals)
            // tier:4 servicing  (loans, payments, collections, reporting)
            { sourceTag: 'tier:0', onlyDependOnLibsWithTags: ['tier:0'] },
            { sourceTag: 'tier:1', onlyDependOnLibsWithTags: ['tier:0', 'tier:1'] },
            { sourceTag: 'tier:2', onlyDependOnLibsWithTags: ['tier:0', 'tier:1', 'tier:2'] },
            {
              sourceTag: 'tier:3',
              onlyDependOnLibsWithTags: ['tier:0', 'tier:1', 'tier:2', 'tier:3'],
            },
            {
              sourceTag: 'tier:4',
              onlyDependOnLibsWithTags: ['tier:0', 'tier:1', 'tier:2', 'tier:3', 'tier:4'],
            },

            // --- Runtime: keeps server-only code out of browser bundles -------
            {
              sourceTag: 'platform:web',
              onlyDependOnLibsWithTags: ['platform:web', 'platform:shared'],
            },
            {
              sourceTag: 'platform:node',
              onlyDependOnLibsWithTags: ['platform:node', 'platform:shared'],
            },
            {
              sourceTag: 'platform:shared',
              onlyDependOnLibsWithTags: ['platform:shared'],
            },
          ],
        },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // Intra-module layering (DDD hexagon), enforced per-folder.
  //
  // Nx boundaries stop at the project edge. These rules enforce the layering
  // *inside* a bounded context: the domain layer stays pure, and the application
  // layer orchestrates without reaching for a transport or an ORM.
  //
  // The globs deliberately start with `**/` rather than `libs/*/`. Nx invokes
  // `eslint .` with the working directory set to the project root, so a pattern
  // anchored at `libs/` matches nothing and the rules below would silently never
  // run — configured, but inert.
  // ---------------------------------------------------------------------------
  {
    files: ['**/src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/application/**', '**/infrastructure/**', '**/presentation/**'],
              message:
                'The domain layer is the innermost ring: it must not depend on application, infrastructure, or presentation code.',
            },
            {
              group: [
                '@prisma/client',
                '@los/database',
                '@nestjs/*',
                'next',
                'next/*',
                'react',
                'ioredis',
                '@aws-sdk/*',
                'kafkajs',
                '@temporalio/*',
              ],
              message:
                'The domain layer must stay free of frameworks, ORMs, and I/O. Express the need as a port (interface) here and implement it in infrastructure/.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/src/application/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/presentation/**'],
              message:
                'The application layer must not depend on presentation. Controllers depend on use cases, never the reverse.',
            },
            {
              group: ['@prisma/client', '@los/database', 'next', 'next/*', 'react'],
              message:
                'The application layer orchestrates use cases against ports. Persistence belongs behind a repository interface implemented in infrastructure/.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/src/presentation/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@prisma/client', '@los/database'],
              message:
                'Controllers must not reach the database directly. Call a use case from the application layer.',
            },
          ],
        },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // General TypeScript rigour
  // ---------------------------------------------------------------------------
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      'no-console': ['error', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
      'no-param-reassign': 'error',
    },
  },

  // ---------------------------------------------------------------------------
  // Money safety.
  //
  // Every monetary amount in this platform is a Money value object backed by
  // integer minor units. Floating point arithmetic on money is a defect class,
  // not a style preference, so `number` money and JS float math are pushed out
  // of the domain by lint rather than by code review.
  // ---------------------------------------------------------------------------
  {
    files: ['**/src/domain/**/*.ts', '**/src/application/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'parseFloat',
          message:
            'parseFloat introduces binary floating point into financial code. Use Money.fromDecimalString() or Decimal.',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'round',
          message:
            'Math.round applies half-up on a binary float. Financial rounding must be explicit — use the Money rounding helpers, which take a RoundingMode.',
        },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // Decorator-bearing code must NOT use `import type`.
  //
  // NestJS resolves dependencies from the `design:paramtypes` metadata that
  // TypeScript emits for decorated constructors. That metadata is derived from
  // *value* imports: rewriting `import { UserRepository }` to
  // `import type { UserRepository }` erases the class at runtime, TypeScript
  // emits `Object` for the parameter, and the container throws a "cannot
  // resolve dependency" error at boot — or, worse, injects the wrong provider.
  //
  // So `consistent-type-imports` is switched off exactly where decorators live,
  // and left on everywhere else.
  // ---------------------------------------------------------------------------
  {
    // The application layer is included because use-case services are
    // `@Injectable` and receive their collaborators by constructor injection.
    // Rewriting one of those to `import type` erases the class at runtime, Nest
    // emits `Object` for the parameter, and the container fails to resolve the
    // dependency at boot. The layer holds no ORM or transport code, so nothing
    // else is lost by exempting it.
    files: [
      '**/src/application/**/*.ts',
      '**/src/infrastructure/**/*.ts',
      '**/src/presentation/**/*.ts',
    ],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },

  // ---------------------------------------------------------------------------
  // Tests may be looser.
  // ---------------------------------------------------------------------------
  {
    files: ['**/*.spec.ts', '**/*.test.ts', '**/*.spec.tsx', '**/*.test.tsx', '**/test/**'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      'no-console': 'off',
      '@nx/enforce-module-boundaries': 'off',
    },
  },

  // Config files and seeds run in Node with looser expectations.
  {
    files: ['**/*.config.{js,mjs,cjs,ts}', 'prisma/**/*.ts', 'tools/**/*.ts'],
    rules: {
      'no-console': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
);
