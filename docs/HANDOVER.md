# Handover — what is built, what is not, and what to know

Written at the end of a long session so the next one starts from evidence
rather than from re-reading everything. Current as of the administration and
credit-scoring sessions.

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

## What is not built

- **The outbox exists in `platform.prisma` and nowhere in code.** No domain
  events are published; Kafka is not wired.
- **Collateral**: five schema models, no feature. All four `COLLATERAL_*`
  permissions are unimplemented.
- **KYC**: `libs/kyc` exists but all four `KYC_*` permissions have no endpoint.
- **Reporting**: nothing behind `REPORT_READ` / `REPORT_EXPORT`.
- **Restructuring and write-off**: permissions and ledger types exist, no flow.
- **Credit policy versions**: `PolicyVersion` is in the schema and
  `POLICY_READ` / `POLICY_UPDATE` / `POLICY_APPROVE` have no endpoint. It was
  left out of the administration session deliberately — it is a different thing
  from the five entities administered there, being an immutable snapshot that
  decisions reference rather than a record that gets edited. `AdminChangeRequest`
  would extend to it cleanly if that turns out to be wrong.

To regenerate the list of declared-but-unbuilt capabilities:

```bash
grep -rhoP "PERMISSIONS\.\w+" libs/*/src/presentation/*.ts | sed 's/PERMISSIONS\.//' | sort -u > /tmp/used.txt && awk '/^export const PERMISSIONS/,/^\} as const/' libs/permissions/src/lib/catalogue.ts | grep -oP "^  \K[A-Z_]+(?=:)" | sort -u | comm -23 - /tmp/used.txt
```

That command currently returns **24 permissions**, down from 31 before the
administration session.

## What is left, and a suggested order

There has never been a roadmap in this repository. "Phase" appears in three
incidental code comments and nowhere else, so the ordering below is a
recommendation with its reasoning attached, not a plan anybody has agreed to.
Disagree with it freely; the reasoning is the useful part.

### 1. Credit bureau integration

`CREDIT_BUREAU_INQUIRE`, and the `creditScore` and `fraudRisk` facts.

Not merely the next feature — the one that unblocks the product. `PL-STD` has
rules on both facts, rules fail closed, and so **every personal loan application
refers to manual review and always has**. `SL-STD` has no bureau-dependent rules
and does reach `APPROVE`, which is why the seeded salary loans disbursed and
nobody noticed. Until this lands, automated decisioning works on one product out
of five.

Same shape as `PaymentProvider` and `ScoringProvider`: a port, a real
development implementation, bound by configuration.

### 2. KYC review

Four `KYC_*` permissions, against a `libs/kyc` that exists and exports nothing
useful.

Assessment hard-gates on `kycStatus === 'VERIFIED'` and cannot be configured
around, which is correct. But the only way to reach that state today is a bulk
development action on the customer controller, openly documented as interim.
A regulated gate whose only door is a dev shortcut is worth closing early.

### 3. An integration test suite

Not a feature, and probably the highest-leverage item here.

Every end-to-end check in the last two sessions — the maker-checker cycle,
baseline drift, the advisory overlay, reproducing a stored score — was done with
throwaway shell scripts that no longer exist. The unit tests are good and cover
the pure logic well; nothing exercises the API against a real database in CI.
ADR-0005 already anticipates the shape ("a per-test transaction that is rolled
back, or a database that is dropped and recreated"), which suggests this was
intended and never built.

The cost of not having it is paid every session, in hand-driving origination to
test one thing downstream of it.

### 4. Collateral

Four `COLLATERAL_*` permissions against five schema models and no feature.

The largest genuinely new surface left. Housing and auto both set
`requiresCollateral`, so those two products are incomplete without it, and
`maxLoanToValueRatio` is a threshold nothing currently computes against.

### Then, in no particular order

- **Credit policy versions** (3 `POLICY_*`). `AdminChangeRequest` extends to it
  cleanly if that is the shape wanted.
- **Reporting** (2 `REPORT_*`). Nothing exists.
- **Approval delegation and condition waiver** (`APPROVAL_DELEGATE`,
  `APPROVAL_WAIVE_CONDITION`). The matrix already carries the escalation
  columns. Related: role assignments are administered unscoped, and
  time-bounded delegation is probably the same feature.
- **Queue management** (`APPLICATION_ASSIGN`, `APPLICATION_CANCEL`). The queue
  displays assignment and cannot change it.
- **Credit override** (`CREDIT_OVERRIDE`). `DecisionSource.OVERRIDE` exists and
  nothing writes it, so a human contradicting the engine is currently
  unrecordable.
- **Sensitive customer data and suspension** (`CUSTOMER_READ_SENSITIVE`,
  `CUSTOMER_SUSPEND`). Both on the high-risk list.
- **Disbursement read and prepare**. Only `DISBURSEMENT_RELEASE` is wired.
- **The outbox.** It exists in `platform.prisma` and nowhere in code; no domain
  events are published and Kafka is not connected.
- **Restructuring and write-off.** Permissions and ledger entry types exist, no
  flow does.

### Carried over from the sessions above

- **Calibrate the scorecard, or replace it.** Its numbers are an ordering, not
  probabilities, until someone fits them against observed outcomes.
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
