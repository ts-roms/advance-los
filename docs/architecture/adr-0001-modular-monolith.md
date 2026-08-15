# ADR-0001: Modular monolith with mechanically enforced boundaries

**Status:** Accepted
**Date:** 2026-08-15

## Context

A loan origination system has genuinely separable concerns — customer, KYC,
product, application, credit, documents, workflow, approvals, collateral,
contracts, disbursement, servicing, payments, collections, notifications. The
obvious move is a service per concern.

It is also the wrong move at this stage. Origination is a *transactional*
workload with dense referential integrity: submitting an application touches
customer, product, document, collateral, credit and approval state, and either
all of it commits or none of it does. Splitting that across services replaces a
database transaction with a distributed saga, and buys a compensating-transaction
bug in exchange for independent deployability nobody has asked for yet.

The real risk of a monolith is not the deployment unit. It is that module
boundaries erode until extraction becomes impossible — someone reaches into
another context's tables, someone imports a repository from three layers away,
and two years later the "modular" monolith is a ball of mud.

## Decision

Build a modular monolith in an Nx workspace, and make the boundaries
**mechanically enforced rather than documented**.

Two deployables — `api` and `worker` — share bounded-context libraries. Three
Next.js applications are pure clients (ADR-0007).

Boundaries are enforced by three orthogonal tag systems checked by
`@nx/enforce-module-boundaries`, plus folder-scoped `no-restricted-imports` rules
for intra-module layering. See `docs/architecture/README.md`.

The rule that matters most is `tier:` — a project may depend only on its own tier
or lower. Cycles between bounded contexts become unrepresentable, and a cycle is
precisely the thing that makes later extraction impossible.

## Consequences

Extraction stays cheap. A context that has never been permitted to import
sideways, never touched another context's tables, and communicates outward
through the transactional outbox is a context that can be lifted into its own
service when — and only when — there is a reason: independent scaling, an
independent release cadence, or a team boundary.

Until then we get one transaction, one deployment, one place to look during an
incident, and no saga.

The cost is that `nx lint` will reject imports that a developer believes are
reasonable. That friction is the feature. When a genuine cross-context need
arises, the options are to move the shared concept down a tier into
`libs/shared`, or to integrate through a domain event — both of which are
deliberate architectural acts rather than an import statement added at 6pm.
