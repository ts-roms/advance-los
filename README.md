# Advance LOS

A configurable loan origination and servicing platform for personal, salary,
housing, auto and motorcycle lending.

The five products are **rows, not classes**. Nothing in the codebase branches on
"is this a housing loan" — it asks the pinned `LoanProductVersion` what the
product requires, and the product decides. Adding a sixth is configuration.

## Getting started

Requires Node 22+, pnpm 10+, and Docker.

```bash
pnpm install
pnpm setup
```

`setup` brings up the infrastructure, waits for PostgreSQL, applies migrations,
seeds development data, and builds the Temporal workflow bundle. It is safe to
re-run — the seed is idempotent.

Then:

```bash
pnpm dev:core
```

| Service | URL |
| --- | --- |
| API | http://localhost:3333/api/v1 |
| OpenAPI docs | http://localhost:3333/api/docs |
| Customer portal | http://localhost:3000 |
| Staff portal | http://localhost:3001 |
| Admin portal | http://localhost:3002 |
| Temporal UI | http://localhost:8233 |
| MinIO console | http://localhost:9001 |
| Mail catcher | http://localhost:8025 |

Every seeded staff account uses the password `Advance-LOS-Dev-2026`:

| Sign in as | Can |
| --- | --- |
| `loan.officer@advance-los.local` | create customers and applications, upload documents |
| `compliance@advance-los.local` | verify KYC |
| `credit.analyst@advance-los.local` | verify income, run assessment, approve ≤ 500k |
| `credit.manager@advance-los.local` | approve ≤ 5m |
| `auditor@advance-los.local` | read everything, change nothing |

## Scripts

| Script | Does |
| --- | --- |
| `pnpm setup` | First run: infrastructure, schema, seed, workflow bundle |
| `pnpm dev` | Everything — API, worker, all three portals |
| `pnpm dev:core` | The usual working set: API, worker, staff portal |
| `pnpm dev:api` / `dev:worker` / `dev:staff` … | One service at a time |
| `pnpm verify` | Lint, typecheck, test and build every project |
| `pnpm affected:verify` | The same, but only what your changes touched |
| `pnpm build:workflows` | Rebuild the Temporal bundle (needed after workflow edits) |
| `pnpm db:migrate` | Create and apply a migration |
| `pnpm db:studio` | Browse the database |
| `pnpm db:fresh` | Recreate containers and reseed from nothing |
| `pnpm graph` | Open the project dependency graph |

**After editing anything under `libs/workflow/src/workflows/`, run
`pnpm build:workflows`.** Temporal loads a pre-built bundle, so workflow changes
are otherwise invisible to the running worker.

## Shape of the codebase

```
apps/
  api/            NestJS REST API
  worker/         Temporal worker (separate deployable)
  customer-web/   Borrower portal      (Next.js)
  staff-web/      Origination workspace
  admin-web/      Configuration

libs/
  shared/         Money, domain enums, API contracts, the coordination port
  validation/     Environment schema, shared by API and worker
  ui/             Design system (Tailwind v4 + shadcn-style components)
  permissions/    Permission catalogue, roles, ABAC access policy
  rules/          The rule engine — a closed AST, no code execution
  database/       Prisma client and enum-parity assertions
  auth/           Sessions, argon2, guards
  storage/        Object storage port and S3/MinIO adapter
  customer/       Customers, employment, income, KYC
  loan-products/  Product engine, pricing, amortisation
  documents/      Upload validation and versioning
  loan-applications/ Wizard derivation, lifecycle, submission readiness
  credit/         Affordability, decision engine, approvals
  workflow/       Temporal workflows, activities, client
```

Architecture, and the reasoning behind it, is in
[`docs/architecture/`](docs/architecture/README.md). The boundaries between these
libraries are enforced by lint rather than documented by convention — a
violation fails `pnpm verify`, not a code review.

## What works today

Sign in → create a customer → choose a product → live quotation → start an
application → upload validated documents → capture versioned consent → **submit**
→ a durable Temporal workflow drives KYC, credit assessment and the automated
decision → maker-checker approval → **approved**.

Financial calculations are exact: `Decimal(20,4)` in PostgreSQL, a `Money` value
object over Decimal.js in code, and amortisation schedules that close to the
centavo over a 360-month term.
