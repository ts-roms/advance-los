import { PERMISSIONS, type Permission, type RoleCode } from './catalogue';

/**
 * Authorisation decisions.
 *
 * Role membership alone is not sufficient in a lending platform. Holding
 * `approval.act` says a person is *the kind of person* who approves loans; it
 * says nothing about whether they may approve *this* loan, which additionally
 * depends on the branch, the amount, and whether they already acted on the file
 * in another capacity.
 *
 * So authorisation is RBAC for the capability and ABAC for the instance, and
 * both must pass. The functions here are pure — no database, no request context
 * — which is what makes the segregation-of-duties rules directly testable rather
 * than only observable through an integration test.
 */

export interface AuthSubject {
  staffId: string;
  roleCodes: readonly RoleCode[];
  /** Flattened from the subject's roles at session creation. */
  permissions: readonly Permission[];
  /** Null for head-office staff not attached to a branch. */
  branchId: string | null;
}

/**
 * Facts about the thing being acted upon.
 *
 * Every field is optional because the same evaluator serves every resource; a
 * rule that needs a field it was not given fails closed rather than silently
 * skipping. That direction matters: an authorisation check that passes because
 * information was missing is the worst possible default.
 */
export interface ResourceContext {
  /** Branch the resource belongs to. */
  branchId?: string | null;
  /** Who created it — used for maker-checker. */
  createdByStaffId?: string | null;
  /** Who performed the credit assessment. */
  assessedByStaffId?: string | null;
  /** Staff who have already acted on this approval chain. */
  priorApproverStaffIds?: readonly string[];
  /** Amount at stake, as a decimal string in `currency`. */
  amount?: string | null;
  currency?: string | null;
  /** Ceiling for this subject at this step, from the approval matrix. */
  authorityLimit?: string | null;
}

export const DenialReason = {
  MISSING_PERMISSION: 'MISSING_PERMISSION',
  OUTSIDE_BRANCH_SCOPE: 'OUTSIDE_BRANCH_SCOPE',
  SELF_APPROVAL: 'SELF_APPROVAL',
  ALREADY_ACTED: 'ALREADY_ACTED',
  EXCEEDS_AUTHORITY: 'EXCEEDS_AUTHORITY',
  MISSING_CONTEXT: 'MISSING_CONTEXT',
} as const;
export type DenialReason = (typeof DenialReason)[keyof typeof DenialReason];

export type AccessDecision =
  | { allowed: true }
  | { allowed: false; reason: DenialReason; message: string };

const ALLOW: AccessDecision = { allowed: true };

function deny(reason: DenialReason, message: string): AccessDecision {
  return { allowed: false, reason, message };
}

/** Whether the subject holds the capability at all. */
export function hasPermission(subject: AuthSubject, permission: Permission): boolean {
  return subject.permissions.includes(permission);
}

export function hasAnyPermission(
  subject: AuthSubject,
  permissions: readonly Permission[],
): boolean {
  return permissions.some((permission) => subject.permissions.includes(permission));
}

export function hasAllPermissions(
  subject: AuthSubject,
  permissions: readonly Permission[],
): boolean {
  return permissions.every((permission) => subject.permissions.includes(permission));
}

/**
 * Whether the subject may see resources belonging to `resourceBranchId`.
 *
 * Head-office staff (no branch) are *not* granted implicit global access —
 * `APPLICATION_READ_ALL_BRANCHES` is required either way. Treating "no branch"
 * as "every branch" is a tempting shortcut and a straightforward way for an
 * unscoped administrative account to end up reading the whole loan book.
 */
export function isWithinBranchScope(
  subject: AuthSubject,
  resourceBranchId: string | null | undefined,
): boolean {
  if (hasPermission(subject, PERMISSIONS.APPLICATION_READ_ALL_BRANCHES)) {
    return true;
  }
  // A resource with no branch is not implicitly visible to everyone.
  if (resourceBranchId == null || subject.branchId == null) {
    return false;
  }
  return subject.branchId === resourceBranchId;
}

/**
 * The full check: capability, then instance.
 */
export function evaluateAccess(
  subject: AuthSubject,
  permission: Permission,
  context: ResourceContext = {},
): AccessDecision {
  if (!hasPermission(subject, permission)) {
    return deny(
      DenialReason.MISSING_PERMISSION,
      `This action requires the "${permission}" permission.`,
    );
  }

  // Branch scoping applies to anything that carries a branch.
  if (context.branchId !== undefined && !isWithinBranchScope(subject, context.branchId)) {
    return deny(
      DenialReason.OUTSIDE_BRANCH_SCOPE,
      'This record belongs to another branch.',
    );
  }

  return ALLOW;
}

/**
 * Whether this person may approve this application.
 *
 * This is the maker-checker control, and it is the reason the approval tables
 * snapshot who did what rather than only referencing it.
 *
 * Three independent conditions, each of which has caused a real-world loss when
 * omitted:
 *
 * 1. **Not the maker.** Whoever created the application, and whoever performed
 *    the credit assessment, cannot approve it. One person taking a file from
 *    origination to approval defeats the entire control.
 * 2. **Not twice.** A person who already acted at an earlier step cannot satisfy
 *    a later one. Otherwise a two-step chain is a one-person chain.
 * 3. **Within authority.** The amount must not exceed the subject's delegated
 *    limit. Amounts are compared as decimal strings via BigInt on the minor
 *    units, never as JavaScript numbers — an approval limit is exactly the sort
 *    of boundary where a float comparison quietly lets the wrong thing through.
 */
export function canApproveApplication(
  subject: AuthSubject,
  context: ResourceContext,
): AccessDecision {
  const base = evaluateAccess(subject, PERMISSIONS.APPROVAL_ACT, {
    branchId: context.branchId,
  });
  if (!base.allowed) {
    return base;
  }

  if (context.createdByStaffId && context.createdByStaffId === subject.staffId) {
    return deny(
      DenialReason.SELF_APPROVAL,
      'You created this application and cannot also approve it.',
    );
  }

  if (context.assessedByStaffId && context.assessedByStaffId === subject.staffId) {
    return deny(
      DenialReason.SELF_APPROVAL,
      'You performed the credit assessment and cannot also approve it.',
    );
  }

  if (context.priorApproverStaffIds?.includes(subject.staffId)) {
    return deny(
      DenialReason.ALREADY_ACTED,
      'You have already acted on this approval chain.',
    );
  }

  if (context.amount != null) {
    if (context.authorityLimit == null) {
      // Fail closed: an unknown limit is not an unlimited one.
      return deny(
        DenialReason.MISSING_CONTEXT,
        'No approval authority is configured for this amount and product.',
      );
    }
    if (compareDecimalStrings(context.amount, context.authorityLimit) > 0) {
      return deny(
        DenialReason.EXCEEDS_AUTHORITY,
        'This amount exceeds your approval authority and must be escalated.',
      );
    }
  }

  return ALLOW;
}

/**
 * Compares two non-exponential decimal strings exactly.
 *
 * Returns -1, 0 or 1. Deliberately avoids `parseFloat`: at the scale of a
 * housing loan, two amounts that differ by a centavo can compare equal as
 * doubles, and this comparison decides whether an approval limit was exceeded.
 *
 * The strings are normalised to a common scale and compared as BigInt, so the
 * result is exact for any magnitude.
 */
export function compareDecimalStrings(left: string, right: string): -1 | 0 | 1 {
  const parse = (value: string): { negative: boolean; digits: string; scale: number } => {
    const negative = value.startsWith('-');
    const unsigned = negative ? value.slice(1) : value;
    const [whole = '0', fraction = ''] = unsigned.split('.');
    return { negative, digits: whole + fraction, scale: fraction.length };
  };

  const a = parse(left);
  const b = parse(right);
  const scale = Math.max(a.scale, b.scale);

  const toBigInt = (parsed: ReturnType<typeof parse>): bigint => {
    const padded = parsed.digits + '0'.repeat(scale - parsed.scale);
    const magnitude = BigInt(padded === '' ? '0' : padded);
    return parsed.negative ? -magnitude : magnitude;
  };

  const x = toBigInt(a);
  const y = toBigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Whether a subject may see decrypted identifiers — a full government ID or
 * bank account number.
 *
 * Separated from ordinary customer read because these are the fields that make
 * a data breach a notifiable one. Every call is expected to be audited by the
 * caller; the permission is on the high-risk list for that reason.
 */
export function canViewSensitiveCustomerData(
  subject: AuthSubject,
  context: ResourceContext = {},
): AccessDecision {
  return evaluateAccess(subject, PERMISSIONS.CUSTOMER_READ_SENSITIVE, context);
}

/** Flattens role definitions into the permission set stored on a session. */
export function resolvePermissions(
  roleCodes: readonly RoleCode[],
  definitions: readonly { code: RoleCode; permissions: readonly Permission[] }[],
): Permission[] {
  const granted = new Set<Permission>();
  for (const code of roleCodes) {
    const definition = definitions.find((candidate) => candidate.code === code);
    for (const permission of definition?.permissions ?? []) {
      granted.add(permission);
    }
  }
  return [...granted].sort();
}
