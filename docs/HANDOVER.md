# Handover — what is built, what is not, and what to know

Written at the end of a long session so the next one starts from evidence
rather than from re-reading everything. Current as of the administration and
credit-scoring sessions.

## Read these first

- **The brief.** It is not in this repository — it lives with the owner, and a
  local copy at `ORIGINAL_PROMPT.md` is gitignored. Ask for it before planning
  anything substantial. "What is unbuilt" can be derived from the code; "what
  was asked for" cannot.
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
| Credit scoring | Advisory scorecard behind a port; recommendations recorded, explained, and structurally unable to decide |
| Administration | Staff, roles, branches, approval authority, notification templates — every change behind maker-checker |
| Audit | Real append-only trail, written inside the transaction it describes, with a reader |
| staff-web | Queue, application detail, servicing, collections, administration |
| customer-web | Borrower portal and wizard (plus a static marketing page, not a priority) |

## Scope note

**The marketing landing page is not a priority.** `customer-web`'s root page
advertises the product categories and is deliberately static — product *terms*
are configuration and must never be hard-coded into copy. Leave it as it is and
spend the time on the application itself: the borrower portal behind sign-in,
the staff portal, and administration.

## Administration, and how it works

Built in the administration session. Worth reading before changing anything in
`libs/administration`, because the shape is not obvious from the code alone.

**Every administrative change goes through maker-checker** — staff, roles,
branches, approval authority and notification templates alike. This was a
deliberate choice over applying it only to the high-risk changes. It has a real
cost: suspending a compromised account needs a second person, which is slow
exactly when speed matters. If that becomes a problem in practice, the narrower
rule is a small change — the mechanism is already per-entity.

The pieces:

- **One `AdminChangeRequest` table**, not a draft column per entity. The five
  administered entities have nothing in common structurally, but the lifecycle
  is identical, and one table means one approval queue, one audit story and one
  place the "not the author" rule is enforced.
- **`ADMIN_CHANGE_APPROVE` is a new permission**, held by `RISK_OFFICER` and
  `COMPLIANCE_OFFICER` and deliberately by nobody who holds `role.manage`. Every
  `*_MANAGE` permission sits with the administrator, so checking a change against
  the permission that raised it would let one account both grant
  `disbursement.release` and bless the grant. This mirrors `PRODUCT_APPROVE`
  sitting with Risk. Without it, only one `ADMIN` is seeded and nothing could
  ever be approved.
- **A baseline snapshot per request**, compared again at approval time. If the
  target moved in between, approval is refused rather than silently reverting
  whatever changed. Verified by editing a row in psql under a pending request.
- **A partial unique index** enforces one open request per record, because the
  check-then-insert in the service is a race.
- **`libs/audit` is now real.** `AuditService.record()` takes an optional
  transaction client and is called inside the same transaction as the change it
  describes; it redacts a key list before writing, because `audit_log` is
  append-only and a secret written there can never be removed by anyone.

**Role assignments are administered unscoped.** `StaffRoleAssignment` carries a
`scopeBranchId` and `effectiveFrom`/`effectiveTo`, which is what would let a
Credit Manager cover another branch for two weeks. The admin surface grants
roles with a null scope and no end date; the columns are untouched, so nothing
has to change to support it later. Time-bounded delegation is closer to
`APPROVAL_DELEGATE`, which is also unbuilt, and the two are probably one feature.

Three decisions taken while building, any of which is reasonable to revisit:

- **A proposal is a complete statement of the administered fields, not a patch.**
  Callers may send a partial payload — it is merged over the baseline before
  validation — but what is stored, diffed and approved is always the whole
  resulting state. That is what makes the approver's diff exact.
- **System roles are editable in their permissions but not in their code or
  existence.** The schema comment says system roles "cannot be edited"; the
  permission catalogue's own doc comment says administrators may change which
  roles hold which permissions. Those conflict, and this is the reading that
  makes the role grid worth having. The seed now leaves any role alone once an
  `AdminChangeRequest` has been applied against it — otherwise `pnpm setup`
  would silently revoke an administered grant, which is the same mistake the
  product seed made with `status: 'ACTIVE'`.

### The admin theme, as built

Light Able (Phoenixcoded), finance dashboard:
<https://html.phoenixcoded.net/light-able/bootstrap/default/dashboard/finance.html>

**Take the theme and feel from it. Do not take its code.** The template is
Bootstrap; this workspace is Tailwind v4 with a CSS-first `@theme` and oklch
tokens, and `libs/ui` already provides Button, Card, Table, Badge, Select,
FormField, Timeline, MoneyDisplay and the rest. Importing Bootstrap would put
two conflicting design systems in one page and undo the work in `libs/ui`.

What was taken: **a left sidebar with grouped navigation**, applied to the whole
staff portal rather than only to `/admin` — administration is not a separate
application any more, so a sidebar for one is a sidebar for both. Three groups
(Lending, Administration, Oversight), each item hidden unless the session holds
one of its permissions, and an empty group disappears with its items. It
collapses to a drawer below `lg`.

What was ignored: its demo content is a consumer banking dashboard — cards,
quick transfers, spend-by-category. None of that is this product.

Still worth borrowing if someone builds an administration overview screen:
its **card-dense composition** — summary tiles across the top, a wide primary
panel, supporting panels beside it. There is no such screen yet; administration
opens on whichever section the user can see.

## Credit scoring, and its limits

Built in the scoring session, following `PaymentProvider`'s shape: the port is
`ScoringProvider` in `libs/scoring/src/domain`, the implementation is an
in-process logistic scorecard, and `SCORING_DEFAULT_PROVIDER=none` is a
supported configuration that runs origination on policy alone.

**The scorecard is not calibrated, and this matters.** Its coefficients are
hand-specified — conventional in direction, guesses in magnitude — and nothing
has been fitted against observed defaults. `calibrated: false` travels with
every result, the version string says `uncalibrated`, and the application detail
screen leads with a warning. An uncalibrated score is an *ordering*, not a
probability: it is fit for ranking files for human attention and unfit for
quoting to a customer or reporting as a default rate. Calibrating it, or
replacing it with a trained model behind the same port, is the next real step.

**A model cannot decide anything, by construction.** `applyAdvisoryOverlay` in
`libs/credit/src/domain/advisory.ts` has exactly one permitted transition —
`APPROVE` or `CONDITIONAL_APPROVAL` becoming `REFER` — and no input produces any
other. A model cannot rescue a decline, cannot manufacture an approval, and
cannot make a referral worse. The spec walks all twelve combinations of outcome
and recommendation to hold that. This containment is what makes an uncalibrated
model tolerable: its worst failure is referring files that did not need it,
which costs analyst time and shows up immediately as queue volume.

The rule engine runs on facts that **do not include the score**, so the policy
outcome is exactly what it would have been with no model at all. Both outcomes
go into `DecisionRecord.outputSnapshot` — `policyOutcome` and `outcome` —
together with the recommendation, so agreement and disagreement both accumulate
from day one. That is the dataset that eventually says whether a model has
earned more responsibility.

### Something that needs deciding

**The automated approve path is dead on the personal loan**, and this is not a
scoring problem. `PL-STD` carries two rules — `FRAUD_RISK` and
`MIN_CREDIT_SCORE` — whose facts (`fraudRisk`, `creditScore`) come from a credit
bureau that is not integrated. Rules fail closed, so **every** PL-STD
application refers to manual review regardless of its merits, and always has.
`SL-STD` has no bureau-dependent rules and does reach `APPROVE`, which is why
the seeded salary loans got disbursed and no one noticed.

Two ways out, and it is a business decision which: integrate the bureau, or
change those products' rule configuration so the absence of a bureau fact is not
itself a referral. Leaving it produces a manual review queue containing every
personal loan ever submitted.

## Declared-but-unbuilt capabilities

One useful signal, though not a complete one — see the caveat in the next
section. To regenerate it:

```bash
grep -rhoP "PERMISSIONS\.\w+" libs/*/src/presentation/*.ts | sed 's/PERMISSIONS\.//' | sort -u > /tmp/used.txt && awk '/^export const PERMISSIONS/,/^\} as const/' libs/permissions/src/lib/catalogue.ts | grep -oP "^  \K[A-Z_]+(?=:)" | sort -u | comm -23 - /tmp/used.txt
```

That command currently returns **24 permissions**, down from 31 before the
administration session. Each one is a capability the guards can check, the role
model already grants, and no endpoint implements.

## The brief, and where we are against it

**The requirements document is not in this repository.** It is held by the owner
and kept out of version control deliberately; a local copy sits at
`ORIGINAL_PROMPT.md`, which `.gitignore` excludes. Ask for it before planning
anything substantial — the section numbers referenced below (§) are its.

This matters more than it sounds. An earlier version of this section proposed an
ordering derived from *permissions declared but not implemented*. That method is
sound as far as it goes and it is blind to anything without a permission
attached, which turned out to be seven of the twelve real gaps: Redis, OTP, MFA
enrolment, notification delivery, Kafka, OpenSearch, and the frontend stack
deviations below. Do not plan from the permission catalogue alone.

The brief sets its own phases (§36). Measured against them:

| Phase | Scope | State |
|---|---|---|
| 1 | Nx, Next.js, shadcn/ui, Tailwind, NestJS, Postgres, Prisma, auth, customer, products, applications, documents | Built, with **frontend deviations** and no collateral step |
| 2 | Credit, affordability, decision engine, approval workflow, Temporal | Built. Decision engine cannot reach APPROVE without bureau facts |
| 3 | Contracts, eSignature, disbursement, loan accounts, amortisation, payments | Built |
| 4 | Collections, notifications, reporting, audit, analytics | Collections and audit built. **Notifications, reporting and analytics missing** |
| 5 | AI/ML, fraud, automation, Kafka, OpenSearch, integrations | Advisory scoring built. **Everything else missing** |

So the honest position is: phases 1–3 substantially done, phase 4 half done,
phase 5 barely started — plus unfinished business inside phase 1.

### Unfinished phase 1

- **Collateral** (§15, §16, and step 6 of the §7 wizard). Five schema models, no
  feature. This is not a late-stage item: housing, auto and motorcycle all set
  `requiresCollateral`, and `maxLoanToValueRatio` is a configured threshold that
  nothing computes against — `loanToValueRatio` on `CreditAssessment` is always
  null. Three of five products are incomplete without it.
- **OTP verification** (§5). Not implemented anywhere.
- The frontend deviations recorded below.

### Blocking phase 2

- **Credit bureau** (§9, §10 — `creditScore`, `fraudRisk`). `PL-STD` carries
  rules on both facts and rules fail closed, so **every personal loan
  application refers to manual review and always has**. `SL-STD` has no
  bureau-dependent rules and does reach `APPROVE`, which is why the seeded
  salary loans disbursed and nobody noticed. Automated decisioning currently
  works on one product out of five. Same shape as `PaymentProvider` and
  `ScoringProvider`: a port, a real development implementation, bound by
  configuration.
- **KYC review** (§5, §12). `libs/kyc` exists and exports nothing useful. The
  assessment hard-gates on `kycStatus === 'VERIFIED'` and cannot be configured
  around, which is right — but the only door to that state is a bulk
  development action on the customer controller, documented as interim. A
  regulated gate whose only door is a dev shortcut is worth closing early.

### Phase 4 remainder

- **Notifications** (§21). Templates and a `Notification` table exist; nothing
  sends anything. No `libs/notifications`.
- **Reporting and analytics** (§28). No dashboard, no queues beyond the work
  queue, nothing behind `REPORT_READ` / `REPORT_EXPORT`.

### Phase 5

- **Fraud** (§11). No lib. The `fraudRisk` fact the decision engine already
  reads has no producer.
- **Python ML service** (§11 — FastAPI, XGBoost, scikit-learn, MLflow). The port
  exists and is honoured; the service does not. The current scorer is an
  in-process TypeScript scorecard, and its limits are described above.
- **Kafka and the outbox** (§26). `OutboxEvent` is in `platform.prisma` and
  nowhere in code. The container runs and nothing connects to it.
- **OpenSearch** (§27). Same: container runs, one env reference, no code.

### Cross-cutting, and not in any phase

- **Redis is not used** (§25). Three references, all in environment validation.
  Rate limiting is `ThrottlerModule`'s in-memory store, so it resets on deploy
  and does not hold across instances — a security control the brief asks for
  that the deployment does not actually have. No caching, no OTP state, no
  distributed locks.
- **MFA is declared, not built** (§22). `@RequireMfa()` and
  `StaffUser.mfaEnrolledAt` exist; there is no enrolment or challenge flow, so
  the decorator can only ever refuse.
- **No integration tests.** Every end-to-end check across recent sessions was a
  throwaway shell script. Unit coverage of pure logic is good; nothing exercises
  the API against a real database in CI. ADR-0005 already describes the shape
  such tests need, which suggests they were intended. The cost is paid every
  session, hand-driving origination to test one thing downstream of it.

### Smaller gaps, no claimed order

- **Credit policy versions** (`POLICY_*`, §10 "support policy versions").
  `PolicyVersion` is in the schema and `DecisionRecord.policyVersionId` is never
  populated, so a decision records the product version it ran under but not the
  policy version. `AdminChangeRequest` extends to it cleanly.
- **Approval delegation and condition waiver** (`APPROVAL_DELEGATE`,
  `APPROVAL_WAIVE_CONDITION`). The matrix already carries the escalation
  columns. Related: role assignments are administered unscoped, and
  time-bounded delegation is probably the same feature.
- **Queue management** (`APPLICATION_ASSIGN`, `APPLICATION_CANCEL`). The queue
  displays assignment and cannot change it.
- **Credit override** (`CREDIT_OVERRIDE`). `DecisionSource.OVERRIDE` exists and
  nothing writes it, so a human contradicting the engine is unrecordable — the
  one category of decision most worth reviewing is the one that cannot be
  represented.
- **Sensitive customer data and suspension** (`CUSTOMER_READ_SENSITIVE`,
  `CUSTOMER_SUSPEND`). Both high-risk.
- **Disbursement read and prepare.** Only `DISBURSEMENT_RELEASE` is wired, so
  the two-step prepare/release the permission model describes collapses to one.
- **Restructuring and write-off.** Permissions and ledger entry types exist, no
  flow.
- **Construction loans and tranche disbursement** (§15).
  `allowsTrancheDisbursement` is a flag with no behaviour.
- **Dealer management** (§16). `disburseToDealer` is a flag; there is no dealer
  entity, quotation or dealer-level reporting.

## Deviations from the brief, on the record

These are places the code and the brief disagree. Each may well be the right
call; none of them had been written down, which is the problem.

- **`admin-web` was deleted** (`106e332`). §31 lists it as an application and
  §29 requires an admin portal. Administration now lives at `/admin` inside
  `staff-web`. The reasoning — `ADMIN` is a staff role, not a different kind of
  user, and the split cost a duplicate shell and a session cookie shared across
  ports — is good, and the admin portal's *functionality* exists. But the
  structure differs from the brief and somebody should confirm that is accepted.
- **React Hook Form and Zod resolvers are unused.** §2 names React Hook Form
  explicitly. `react-hook-form` and `@hookform/resolvers` are in `package.json`
  and imported in no source file; every form in the repo uses `useState`,
  including the administration screens. Zod is used, but for environment and API
  validation rather than forms.
- **TanStack Table is unused.** §2 names it; there is no `DataTable` component
  and tables are hand-rolled from the `Table` primitive.
- **shadcn/ui is half-adopted.** §2 makes it the primary component system and
  says not to build an unrelated custom library in its place. `libs/ui` is
  shadcn-flavoured — Radix, `cva`, `cn` — but has 9 components against the 26
  §2 lists. Missing: Combobox, DatePicker, Dialog, Drawer, Sheet, Tabs,
  DataTable, Toast, FileUploader, DocumentViewer, StatusBadge, LoanAmountInput,
  ApprovalTimeline. Their dependencies are installed and imported nowhere:
  `cmdk`, `vaul`, `sonner`, `react-day-picker`, `input-otp`, `recharts`,
  `embla-carousel-react`, `next-themes`. Somebody installed the set and stopped.
  The absence of `Dialog` is why administration uses expanding table rows rather
  than modals, and the absence of `Toast` is why nothing confirms an action
  outside the panel that triggered it.

### Carried over from recent sessions

- **Calibrate the scorecard, or replace it.** Its numbers are an ordering, not
  probabilities, until somebody fits them against observed outcomes.
- **Decide whether maker-checker on every administrative change is too slow.**
  Suspending a compromised account currently waits for a second person. The
  narrower rule is a small change; the mechanism is already per-entity.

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
- **Restart the API after every build.** `pkill` does not work on Windows here.
  `Get-NetTCPConnection -LocalPort 3333 -State Listen` **silently matched
  nothing** while the API was plainly still serving, so the "new" API failed to
  bind, kept serving the old build, and a controller change appeared not to take
  effect. Use `netstat -ano | Select-String ":3333"` to find the pid, then
  `Stop-Process -Id <pid> -Force`, and check the port is actually free before
  starting again.
- **`nx serve api` prints "waiting for changes to restart" on a bind failure**
  rather than exiting. If a change seems to have no effect, read the whole
  serve log, not the tail.
- **A `@Injectable` in a lib's `src/lib/` folder trips the type-import rule.**
  The workspace switches `consistent-type-imports` off only under
  `src/{domain,application,infrastructure,presentation}/`. In `src/lib/` lint
  demands `import type` for a constructor-injected dependency, which erases the
  class at runtime and leaves Nest unable to resolve it at boot. Put
  decorator-bearing code in one of the hexagon folders — this is why
  `AuditService` lives in `libs/audit/src/infrastructure/`.
- **Cookies ignore the port.** This bit when administration was a separate app
  on 3002 sharing a session with staff-web on 3001. Administration has since
  been folded into staff-web, partly for that reason. It still applies between
  the customer portal (3000) and the staff portal (3001), which is harmless
  because they use different cookie names.
- **`form_input` in the browser tool does not always fire React's `onChange`.**
  If a form appears not to submit, set values through the native setter and call
  `requestSubmit()`. This cost a false "auth is broken" alarm once.
- **Bash heredocs break on regex literals.** Write a script file to the
  scratchpad and run it instead. The same goes for shell scripts that pipe JSON
  into `node -e`: the nested quoting is unwinnable. Write a small `.mjs` helper
  that reads stdin and pipe into that.
- **`$TERM` is the terminal.** A verification script using `TERM` for a loan
  term sent `"requestedTermMonths": xterm-256color` and produced five confusing
  404s before the cause was obvious.
- **A domain error not listed in `HttpExceptionFilter` becomes a 500.** The
  filter matches `QuoteError` and `AffordabilityError` by name; anything else
  returns "Something went wrong on our side. Please try again." to a caller
  whose actual problem was fixable. Assessing with unverified income did exactly
  that until this session. If you add a domain error class, add it to
  `asDomainError`.

## Development

```bash
pnpm setup && pnpm dev
```

Seeded staff password: `Advance-LOS-Dev-2026` — e.g.
`credit.manager@advance-los.local`. Seeding also grants portal access to any
customer without a password, same password.
