# ADR-0002: TypeScript pinned to 5.x, ESLint pinned to 9.x

**Status:** Accepted
**Date:** 2026-08-15

## Context

A clean `pnpm add typescript eslint` on this workspace resolves to TypeScript
7.0.2 and ESLint 10.8.1 — both current `latest` on npm. Neither works.

**TypeScript 7** is the native compiler port. It removes internal compiler API
surface that `ts-api-utils` reads, and `ts-api-utils` is a dependency of
`@typescript-eslint/type-utils`. The failure is not subtle but it is
misleading — loading the ESLint config throws before linting a single file:

```
TypeError: Cannot read properties of undefined (reading 'Intrinsic')
  at ts-api-utils/lib/index.cjs:787
```

`typescript-eslint@8.67.0` declares `"typescript": ">=4.8.4 <6.1.0"`. pnpm reports
this as a peer-dependency warning among dozens of others and installs anyway.

**ESLint 10** removed `context.getSourceCode()` and changed the rule context
shape. `eslint-plugin-react@7.37.5` — the current latest — declares support only
through `eslint: ^9.7`, and crashes on ESLint 10:

```
TypeError: Error while loading rule 'react/no-direct-mutation-state':
  contextOrFilename.getFilename is not a function
```

`eslint-plugin-react-hooks@5`, which `@nx/react` pins transitively, fails the
same way.

## Decision

Pin both, workspace-wide, via `pnpm-workspace.yaml` overrides:

```yaml
overrides:
  typescript: 5.9.3
  eslint: 9.39.5
  '@eslint/js': 9.39.5
  eslint-plugin-react-hooks: 7.1.1
```

Overrides rather than plain dependency versions, because a transitive dependency
can otherwise pull a second copy into the tree — which is exactly what happened
with `eslint-plugin-react-hooks`, where the root had 7.1.1 and Nx's copy of 5.0.0
was the one that actually loaded and crashed.

## Consequences

The cost is that the workspace is not on the newest compiler. TypeScript 7 is
substantially faster, and we forgo that.

The reason we accept the cost is specific to this codebase rather than general
conservatism. The architectural boundaries in `eslint.config.mjs` are
load-bearing: tier rules prevent dependency cycles between bounded contexts,
platform rules keep the Prisma client and decryption keys out of browser bundles,
and folder-scoped rules keep the domain layer free of frameworks. Those rules are
the mechanism by which this stays one coherent platform rather than five
applications sharing a database.

**A linter that throws on startup enforces nothing.** Worse, it does so while
still exiting non-zero for what looks like an unrelated infrastructure problem,
so the natural reaction is to mark the lint step `continue-on-error` in CI —
at which point the architecture silently stops being enforced and nobody
notices for a quarter.

Choosing a compiler that is 30% faster over boundaries that are actually checked
is a bad trade for a lending platform.

## Revisiting

Both pins are removable independently:

- Drop the `typescript` override once typescript-eslint publishes a release
  declaring TypeScript 7 support (watch `ts-api-utils` v3, currently at
  `3.0.0-rc.1`).
- Drop the `eslint` override once `eslint-plugin-react` ships ESLint 10 support
  (watch the `7.8.0-rc` line).

After removing either, the check is not that the build passes — it is that
`nx lint` still *rejects a deliberate boundary violation*. A passing lint run
proves nothing if the rules failed to load. `docs/architecture/README.md`
describes the check.
