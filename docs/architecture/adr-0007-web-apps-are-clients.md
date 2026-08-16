# ADR-0007: Next.js applications are pure API clients

**Status:** Accepted
**Date:** 2026-08-15

## Context

Next.js server components and route handlers run on a server, so they *can*
import a Prisma client and query the database directly. In a lending platform,
"can" deserves scrutiny.

Two front ends exist — `customer-web` and `staff-web` — with sharply different
authority. If either may reach the domain directly, then authorisation, audit
logging, idempotency and rate limiting must be implemented correctly in three
places instead of one. The customer portal is the most exposed surface in the
system and the one where a mistake is most costly.

(There were three. Administration was its own application until it became clear
that `ADMIN` is a staff *role* rather than a different kind of user: the split
bought a duplicate sign-in page and a duplicate shell, and cost a session cookie
shared confusingly across two ports. Its screens now live under `/admin` inside
`staff-web`, gated on the same permissions as everything else there.)

## Decision

`customer-web` and `staff-web` are tagged `platform:web`. Every
bounded context and every infrastructure library is tagged `platform:node`. The
boundary rule makes the import impossible:

```js
{ sourceTag: 'platform:web', onlyDependOnLibsWithTags: ['platform:web', 'platform:shared'] }
```

Web applications may depend only on `@los/ui`, `@los/api-client`, `@los/shared`
and `@los/validation`. All data access goes through the NestJS API over HTTP.

## Consequences

Authorisation, audit, idempotency and rate limiting have exactly one
implementation and one place to review. A permission check cannot be forgotten in
a server component, because a server component has nothing to check against.

Bundle safety stops depending on vigilance. `libs/database` is not reachable from
a browser build through any import chain, so a Prisma client, a field-encryption
key or a KYC provider credential cannot end up in client JavaScript — a class of
leak that normally requires a bundle audit to catch and a breach notification
when it is missed.

The cost is an HTTP hop for data a server component could have fetched directly,
and DTO types that must be shared rather than inferred. The hop is a localised
call inside the same cluster. The types are shared through `@los/shared` and the
Zod schemas in `@los/validation`, which are `platform:shared` precisely so that
one definition of "what a valid application looks like" serves both the browser
form and the API boundary.

Server components remain useful for layout, streaming and auth-gated rendering.
They simply call the API like any other client.
