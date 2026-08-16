# Handover — what is built, what is not, and what to know

Written at the end of a long session so the next one starts from evidence
rather than from re-reading everything. Current as of commit `be643fd`.

## Read these first

- [`docs/architecture/README.md`](architecture/README.md) — the eight ADRs. Read
  0004 (product versioning), 0005 (append-only) and 0008 (the ledger is the
  authority) before touching anything financial.
- [`eslint.config.mjs`](../eslint.config.mjs) — the boundary rules are real and
  they bite. Three tag systems: `type:`, `tier:` (0–4, dependency direction) and
  `platform:`. A tier-2 library may not import a tier-4 one.

## What is built

Everything below is verified against a real PostgreSQL, not asserted:

| Area | State |
|---|---|
| Product engine | Five products, immutable versions, maker-checker publishing |
| Origination | Wizard, documents, KYC, consent, submission gating |
| Credit | Assessment, rule-based decisions, reproducible decision records |
| Approvals | Maker-checker with an authority matrix |
| Workflow | Temporal-durable origination |
| Booking | Contracts, e-signature, disbursement |
| Servicing | Append-only ledger, repayments, reversal, accrual, delinquency, penalties |
| Collections | Cases, activity log, promises to pay, penalty waiver |
| staff-web | Queue, application detail, servicing, collections, product configuration |
| customer-web | Borrower portal and wizard (plus a static marketing page, not a priority) |

## Scope note

**The marketing landing page is not a priority.** `customer-web`'s root page
advertises the product categories and is deliberately static — product *terms*
are configuration and must never be hard-coded into copy. Leave it as it is and
spend the time on the application itself: the borrower portal behind sign-in,
the staff portal, and administration.

## What is not built

### The two tasks this handover exists for

**1. AI advisory scoring.** An explicit requirement of the original brief.
[ADR-0006](architecture/adr-0006-ai-is-advisory.md) sets the doctrine — models
recommend, deterministic policy decides — and `CreditAssessment` already has the
columns: `modelName`, `modelVersion`, `modelScore`, `modelExplanation`.
**Nothing writes them.**

The work is a scoring provider behind a port (follow `PaymentProvider` in
`libs/payments` for the shape: a real dev implementation, never a fake dressed
up as production), plus surfacing the recommendation beside the deterministic
rules on the application detail screen, clearly marked advisory. It must be
reproducible and auditable: the same inputs and the same model version must give
the same score, and the explanation must be stored, not regenerated for display.

**2. The admin surface.** Users, roles, branches, the approval authority matrix,
and notification templates. Twelve permissions with no endpoint.
`libs/loan-products/src/{application/product-admin.service.ts,presentation/product-admin.controller.ts}`
is the pattern to copy, including the DRAFT → PENDING_APPROVAL → ACTIVE
maker-checker.

#### Visual reference for the admin theme

Light Able (Phoenixcoded), finance dashboard:
<https://html.phoenixcoded.net/light-able/bootstrap/default/dashboard/finance.html>

**Take the theme and feel from it. Do not take its code.** The template is
Bootstrap; this workspace is Tailwind v4 with a CSS-first `@theme` and oklch
tokens, and `libs/ui` already provides Button, Card, Table, Badge, Select,
FormField, Timeline, MoneyDisplay and the rest. Importing Bootstrap would put
two conflicting design systems in one page and undo the work in `libs/ui`.

What is worth borrowing:

- **A left sidebar with grouped navigation**, rather than the top bar the
  portals use today. Administration has enough sections — users, roles,
  branches, products, authority, templates — that a horizontal bar stops
  scaling. Administration now lives inside `staff-web` under `/admin`, so this
  is a change to `apps/staff-web/src/app/(workspace)/layout.tsx` and affects
  every staff screen — worth deciding deliberately rather than drifting into.
- **Card-dense dashboard composition**: summary tiles across the top, a wide
  primary panel, supporting panels beside it.
- **Its restraint with colour** — colour carries meaning (status, direction of
  a figure) rather than decoration, which is already how `libs/ui` treats
  intent.

What to ignore: its demo content is a consumer banking dashboard — cards, quick
transfers, spend-by-category. None of that is this product. The information
architecture should follow what an administrator actually does here.

Administration is no longer a separate application, so a sidebar here is a
sidebar for the whole staff portal. That is a bigger change than it sounds and
should be confirmed before it is made.

### Known gaps beyond those

- **The outbox exists in `platform.prisma` and nowhere in code.** No domain
  events are published; Kafka is not wired.
- **Collateral**: five schema models, no feature. All four `COLLATERAL_*`
  permissions are unimplemented.
- **KYC**: `libs/kyc` exists but all four `KYC_*` permissions have no endpoint.
- **Reporting**: nothing behind `REPORT_READ` / `REPORT_EXPORT`.
- **Restructuring and write-off**: permissions and ledger types exist, no flow.

To regenerate the list of declared-but-unbuilt capabilities:

```bash
grep -rhoP "PERMISSIONS\.\w+" libs/*/src/presentation/*.ts | sed 's/PERMISSIONS\.//' | sort -u > /tmp/used.txt && awk '/^export const PERMISSIONS/,/^\} as const/' libs/permissions/src/lib/catalogue.ts | grep -oP "^  \K[A-Z_]+(?=:)" | sort -u | comm -23 - /tmp/used.txt
```

## One decision needed from the business

**Early settlement charges the full scheduled interest.** For an
add-on-interest product that matches the contract's `totalRepayable`, but a
pre-termination rebate is a real regulatory rule in several markets. It belongs
in product configuration rather than in posting. Called out in ADR-0008 so it is
not mistaken for an oversight.

## Things that will bite you

These cost time in the last session. They are written down so they cost nothing
in the next one.

- **`nx typecheck <app>` silently did nothing for the three web apps** until a
  `typecheck` target was added to each. Adding it surfaced nine real type errors
  in code that had already passed a green verify. If you add a project, check it
  actually has the target.
- **The API caches the Prisma client.** After a migration, run
  `npx prisma generate` and rebuild, or you get "property does not exist" on a
  column that plainly exists.
- **Restart the API after every build.** `pkill` does not work on Windows here;
  use `Get-NetTCPConnection -LocalPort 3333 ... | Stop-Process -Force`.
- **Cookies ignore the port.** This bit when administration was a separate app
  on 3002 sharing a session with staff-web on 3001. Administration has since
  been folded into staff-web, partly for that reason. It still applies between
  the customer portal (3000) and the staff portal (3001), which is harmless
  because they use different cookie names.
- **`form_input` in the browser tool does not always fire React's `onChange`.**
  If a form appears not to submit, set values through the native setter and call
  `requestSubmit()`. This cost a false "auth is broken" alarm once.
- **Bash heredocs break on regex literals.** Write a script file to the
  scratchpad and run it instead.

## Development

```bash
pnpm setup && pnpm dev
```

Seeded staff password: `Advance-LOS-Dev-2026` — e.g.
`credit.manager@advance-los.local`. Seeding also grants portal access to any
customer without a password, same password.
