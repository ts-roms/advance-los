import type * as Shared from '@los/shared';
import type * as Db from '../generated/enums';

/**
 * Compile-time proof that the shared domain enums match the database enums.
 *
 * `@los/shared` redeclares these enums because it is `platform:shared` and the
 * generated Prisma client is `platform:node` — a browser bundle cannot import
 * the latter (ADR-0007). That duplication is necessary, but duplication without
 * a check is just drift waiting to happen: someone adds `WITHDRAWN` to the
 * Prisma schema, forgets the shared copy, and the customer portal renders an
 * unstyled badge with a raw enum value in it.
 *
 * `libs/database` is the one project that can see both, so the check lives here.
 * It costs nothing at runtime — these are types only — and it fails
 * `nx typecheck` the moment the two lists diverge, in either direction.
 *
 * When this file fails to compile, the fix is to reconcile the two enums, never
 * to loosen the assertion.
 */

/** Fails unless `A` and `B` are mutually assignable. */
type MutuallyAssignable<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

/**
 * Asserts two string-union types are identical.
 *
 * The `never` branch is what produces the error: a missing member on either side
 * makes the type resolve to `never`, and `never` is not assignable to `true`.
 */
function assertSameUnion<A extends string, B extends string>(
  _proof: MutuallyAssignable<A, B>,
): void {
  /* type-level only */
}

/* eslint-disable @typescript-eslint/no-unused-expressions */

// Each line below is a standing assertion. If one stops compiling, the shared
// enum and the database enum have diverged.
assertSameUnion<Shared.ApplicationStatus, Db.ApplicationStatus>(true);
assertSameUnion<Shared.ApplicationPartyRole, Db.ApplicationPartyRole>(true);
assertSameUnion<Shared.LoanProductCategory, Db.LoanProductCategory>(true);
assertSameUnion<Shared.InterestMethod, Db.InterestMethod>(true);
assertSameUnion<Shared.RepaymentFrequency, Db.RepaymentFrequency>(true);
assertSameUnion<Shared.ProductVersionStatus, Db.ProductVersionStatus>(true);
assertSameUnion<Shared.DecisionOutcome, Db.DecisionOutcome>(true);
assertSameUnion<Shared.RiskGrade, Db.RiskGrade>(true);
assertSameUnion<Shared.KycStatus, Db.KycStatus>(true);
assertSameUnion<Shared.DocumentStatus, Db.DocumentStatus>(true);
assertSameUnion<Shared.ApprovalRequestStatus, Db.ApprovalRequestStatus>(true);
assertSameUnion<Shared.ApprovalActionType, Db.ApprovalActionType>(true);
assertSameUnion<Shared.StaffStatus, Db.StaffStatus>(true);
assertSameUnion<Shared.NotificationChannel, Db.NotificationChannel>(true);
assertSameUnion<Shared.AdminChangeStatus, Db.AdminChangeStatus>(true);
assertSameUnion<Shared.AdminChangeEntity, Db.AdminChangeEntity>(true);
assertSameUnion<Shared.AdminChangeOperation, Db.AdminChangeOperation>(true);

/* eslint-enable @typescript-eslint/no-unused-expressions */

export {};
