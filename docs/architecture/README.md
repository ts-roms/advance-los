# Architecture

Advance LOS is a configurable lending platform. It originates and services
personal, salary, housing, auto and motorcycle loans from one codebase, one data
model and one set of shared capabilities.

The single most important idea in this system is that **the five products are
rows, not classes**. Nothing branches on "is this a housing loan". Code asks the
pinned `LoanProductVersion` what it requires, and the product decides.

## Decision records

| ADR                                                             | Decision                                                                   |
| --------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [0001](adr-0001-modular-monolith.md)                              | Modular monolith with mechanically enforced boundaries, not microservices   |
| [0002](adr-0002-toolchain-versions.md)                            | TypeScript pinned to 5.x and ESLint to 9.x against the ecosystem's support  |
| [0003](adr-0003-money-representation.md)                          | Money is `Decimal(20,4)` plus an explicit currency; never a float           |
| [0004](adr-0004-product-versioning.md)                            | Applications pin an immutable product version                              |
| [0005](adr-0005-immutability-and-audit.md)                        | Audit and decision tables are append-only in the database, not by convention |
| [0006](adr-0006-ai-is-advisory.md)                                | Models recommend; deterministic policy decides                             |
| [0007](adr-0007-web-apps-are-clients.md)                          | Next.js applications are pure API clients with no server-side domain access |
| [0008](adr-0008-the-ledger-is-the-authority.md)                   | The ledger is the authority; balances are derived, never stored as truth    |

## The three tag systems

Architecture that lives only in a document decays. Every structural rule here is
enforced by `@nx/enforce-module-boundaries` in `eslint.config.mjs`, driven by
tags declared in each project's `package.json`. A violation fails `nx lint`, and
therefore fails CI.

### `type:` — layer

| Tag             | Meaning                        | May depend on                             |
| --------------- | ------------------------------ | ----------------------------------------- |
| `type:app`      | Deployable application         | module, infra, ui, util, contract         |
| `type:module`   | Bounded context                | module, infra, util, contract             |
| `type:infra`    | Technical capability adapter   | infra, util, contract                     |
| `type:ui`       | Design system                  | ui, util, contract                        |
| `type:contract` | Shared types and schemas       | contract, util                            |
| `type:util`     | Pure utilities                 | util                                      |

### `tier:` — dependency direction

A project may depend only on its own tier or lower. This makes cycles between
bounded contexts *structurally impossible* rather than something a reviewer has
to notice.

```
tier:0  foundation   shared, validation, permissions, rules, ui
tier:1  technical    database, auth, audit, storage, api-client
tier:2  core         customer, kyc, loan-products, documents
tier:3  origination  loan-applications  (later: credit, collateral, approvals)
tier:4  deployables  api, worker, customer-web, staff-web, admin-web
```

### `platform:` — runtime

`platform:web` and `platform:node` cannot import each other. This is a security
control, not a packaging preference: it makes it impossible for a Prisma client,
a KYC provider credential or a decryption key to become reachable from a browser
bundle through an innocent-looking import chain.

## Intra-module layering

Nx boundaries stop at the project edge. Inside a bounded context, the hexagon is
enforced by `no-restricted-imports` rules scoped to folder globs:

```
libs/<context>/src/
  domain/           entities, value objects, policies, ports (interfaces)
                    -> may import: other domain code, pure utilities
                    -> may NOT import: Prisma, NestJS, React, S3, Kafka, Temporal
  application/      use cases orchestrating domain against ports
                    -> may NOT import: presentation, Prisma directly
  infrastructure/   adapters implementing the ports
  presentation/     controllers, DTOs
                    -> may NOT import: Prisma directly
```

The domain layer is where lending rules live, and it is deliberately unable to
reach a database or a framework. That constraint is what makes the amortisation
and affordability logic testable without a container.

## Verifying the boundaries hold

The rules were confirmed to actually reject violations, not merely to be
configured:

```bash
nx run-many -t lint
```

## Data model

See [`docs/database/`](../database/) and `prisma/schema/`. Highlights:

- **47 tables** across identity, customer, KYC, product, application, collateral,
  document and platform concerns.
- **Append-only enforcement** by database trigger on `audit_log`,
  `decision_record`, `credit_assessment`, `approval_action`,
  `application_status_history` and `consent`.
- **An exclusion constraint** guaranteeing no two active versions of a product
  overlap in time, so "the terms in force on date X" is always exactly one row.
- **Check constraints** encoding facts that are true in every jurisdiction — a
  DTI limit is a fraction, deductions never exceed gross income, an amount range
  is ordered.
