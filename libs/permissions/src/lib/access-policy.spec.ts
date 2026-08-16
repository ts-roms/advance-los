import { describe, expect, it } from 'vitest';
import {
  DenialReason,
  canApproveApplication,
  compareDecimalStrings,
  evaluateAccess,
  isWithinBranchScope,
  resolvePermissions,
  type AuthSubject,
} from './access-policy';
import { PERMISSIONS, ROLES, ROLE_DEFINITIONS, getRoleDefinition } from './catalogue';

function subject(overrides: Partial<AuthSubject> = {}): AuthSubject {
  return {
    staffId: 'staff-1',
    roleCodes: [ROLES.CREDIT_MANAGER],
    permissions: getRoleDefinition(ROLES.CREDIT_MANAGER)?.permissions ?? [],
    branchId: 'branch-1',
    ...overrides,
  };
}

describe('role catalogue: segregation of duties', () => {
  it('does not let a loan officer decide or approve', () => {
    const officer = getRoleDefinition(ROLES.LOAN_OFFICER);
    expect(officer?.permissions).not.toContain(PERMISSIONS.CREDIT_DECIDE);
    expect(officer?.permissions).not.toContain(PERMISSIONS.APPROVAL_ACT);
  });

  it('lets an analyst hold both assess and approve — the control is per file', () => {
    // The separation is not role-shaped: the approval matrix caps an analyst at
    // the smallest tier, and canApproveApplication refuses anyone the file they
    // themselves assessed. Denying approval.act entirely would leave tier-1
    // files approvable by nobody the matrix names.
    const analyst = getRoleDefinition(ROLES.CREDIT_ANALYST);
    expect(analyst?.permissions).toContain(PERMISSIONS.CREDIT_ASSESS);
    expect(analyst?.permissions).toContain(PERMISSIONS.APPROVAL_ACT);
  });

  it('does not let a credit manager perform the assessment it approves', () => {
    const manager = getRoleDefinition(ROLES.CREDIT_MANAGER);
    expect(manager?.permissions).toContain(PERMISSIONS.APPROVAL_ACT);
    expect(manager?.permissions).not.toContain(PERMISSIONS.CREDIT_ASSESS);
  });

  it('separates credit approval from fund release', () => {
    // No single person should be able to both approve a loan and pay it out.
    const finance = getRoleDefinition(ROLES.FINANCE_OFFICER);
    const manager = getRoleDefinition(ROLES.CREDIT_MANAGER);
    expect(finance?.permissions).toContain(PERMISSIONS.DISBURSEMENT_RELEASE);
    expect(finance?.permissions).not.toContain(PERMISSIONS.APPROVAL_ACT);
    expect(manager?.permissions).not.toContain(PERMISSIONS.DISBURSEMENT_RELEASE);
  });

  it('separates drafting a product version from putting it into force', () => {
    // Pricing and eligibility are the terms every future loan is written on.
    // Letting one person both write and publish them makes the whole product
    // engine a single-actor control.
    const admin = getRoleDefinition(ROLES.ADMIN);
    const risk = getRoleDefinition(ROLES.RISK_OFFICER);

    expect(admin?.permissions).toContain(PERMISSIONS.PRODUCT_UPDATE);
    expect(admin?.permissions).not.toContain(PERMISSIONS.PRODUCT_APPROVE);

    expect(risk?.permissions).toContain(PERMISSIONS.PRODUCT_APPROVE);
    expect(risk?.permissions).not.toContain(PERMISSIONS.PRODUCT_UPDATE);
  });

  it('grants every defined permission to at least one role', () => {
    // A permission belonging to nobody is a capability that cannot be
    // exercised: PRODUCT_APPROVE was defined and ungranted, which left a
    // drafted product version impossible to publish.
    const granted = new Set(ROLE_DEFINITIONS.flatMap((role) => role.permissions));
    const orphaned = Object.values(PERMISSIONS).filter((permission) => !granted.has(permission));
    expect(orphaned, `no role grants: ${orphaned.join(', ')}`).toEqual([]);
  });

  it('gives the administrator no credit or disbursement authority', () => {
    // Otherwise the person who grants permissions can grant themselves lending
    // authority, and the control is circular.
    const admin = getRoleDefinition(ROLES.ADMIN);
    expect(admin?.permissions).toContain(PERMISSIONS.ROLE_MANAGE);
    expect(admin?.permissions).not.toContain(PERMISSIONS.APPROVAL_ACT);
    expect(admin?.permissions).not.toContain(PERMISSIONS.CREDIT_DECIDE);
    expect(admin?.permissions).not.toContain(PERMISSIONS.DISBURSEMENT_RELEASE);
  });

  it('gives the auditor no mutating permission at all', () => {
    const auditor = getRoleDefinition(ROLES.AUDITOR);
    const mutating = (auditor?.permissions ?? []).filter((permission) =>
      /\.(create|update|delete|act|decide|approve|reject|release|post|reverse|waive|manage|suspend|override|assign|submit|verify|restructure|upload)/.test(
        permission,
      ),
    );
    expect(mutating).toEqual([]);
  });
});

describe('resolvePermissions', () => {
  it('unions the permissions of several roles without duplicates', () => {
    const resolved = resolvePermissions([ROLES.LOAN_OFFICER, ROLES.CREDIT_ANALYST], ROLE_DEFINITIONS);
    expect(resolved).toContain(PERMISSIONS.APPLICATION_CREATE);
    expect(resolved).toContain(PERMISSIONS.CREDIT_ASSESS);
    expect(new Set(resolved).size).toBe(resolved.length);
  });

  it('ignores an unknown role rather than throwing', () => {
    const resolved = resolvePermissions(['NOT_A_ROLE' as never], ROLE_DEFINITIONS);
    expect(resolved).toEqual([]);
  });
});

describe('branch scoping', () => {
  it('allows access within the subject’s own branch', () => {
    const officer = subject({
      roleCodes: [ROLES.LOAN_OFFICER],
      permissions: getRoleDefinition(ROLES.LOAN_OFFICER)?.permissions ?? [],
    });
    expect(isWithinBranchScope(officer, 'branch-1')).toBe(true);
  });

  it('denies access to another branch', () => {
    const officer = subject({
      roleCodes: [ROLES.LOAN_OFFICER],
      permissions: getRoleDefinition(ROLES.LOAN_OFFICER)?.permissions ?? [],
    });
    expect(isWithinBranchScope(officer, 'branch-2')).toBe(false);
  });

  it('allows cross-branch access only with the explicit permission', () => {
    // Credit Manager holds APPLICATION_READ_ALL_BRANCHES.
    expect(isWithinBranchScope(subject(), 'branch-99')).toBe(true);
  });

  it('does not treat an unscoped subject as globally scoped', () => {
    // A head-office account with no branch must not read every branch by
    // accident — that requires the permission, like everyone else.
    const unscoped = subject({
      roleCodes: [ROLES.LOAN_OFFICER],
      permissions: getRoleDefinition(ROLES.LOAN_OFFICER)?.permissions ?? [],
      branchId: null,
    });
    expect(isWithinBranchScope(unscoped, 'branch-1')).toBe(false);
  });
});

describe('evaluateAccess', () => {
  it('denies when the permission is absent', () => {
    const officer = subject({
      roleCodes: [ROLES.LOAN_OFFICER],
      permissions: getRoleDefinition(ROLES.LOAN_OFFICER)?.permissions ?? [],
    });
    const decision = evaluateAccess(officer, PERMISSIONS.APPROVAL_ACT);
    expect(decision.allowed).toBe(false);
    expect(decision).toMatchObject({ reason: DenialReason.MISSING_PERMISSION });
  });

  it('allows when the permission is present and no context constrains it', () => {
    expect(evaluateAccess(subject(), PERMISSIONS.APPROVAL_ACT).allowed).toBe(true);
  });
});

describe('canApproveApplication — maker-checker', () => {
  const context = { branchId: 'branch-1', amount: '400000.00', authorityLimit: '5000000.00' };

  it('allows an eligible approver', () => {
    expect(canApproveApplication(subject(), context).allowed).toBe(true);
  });

  it('refuses to let the creator approve their own application', () => {
    const decision = canApproveApplication(subject(), {
      ...context,
      createdByStaffId: 'staff-1',
    });
    expect(decision).toMatchObject({ allowed: false, reason: DenialReason.SELF_APPROVAL });
  });

  it('refuses to let the assessor approve what they assessed', () => {
    const decision = canApproveApplication(subject(), {
      ...context,
      assessedByStaffId: 'staff-1',
    });
    expect(decision).toMatchObject({ allowed: false, reason: DenialReason.SELF_APPROVAL });
  });

  it('refuses to let one person satisfy two steps of the chain', () => {
    // Otherwise a two-step approval chain is a one-person approval chain.
    const decision = canApproveApplication(subject(), {
      ...context,
      priorApproverStaffIds: ['staff-7', 'staff-1'],
    });
    expect(decision).toMatchObject({ allowed: false, reason: DenialReason.ALREADY_ACTED });
  });

  it('refuses an amount above the delegated limit', () => {
    const decision = canApproveApplication(subject(), {
      ...context,
      amount: '5000000.01',
      authorityLimit: '5000000.00',
    });
    expect(decision).toMatchObject({ allowed: false, reason: DenialReason.EXCEEDS_AUTHORITY });
  });

  it('allows an amount exactly at the limit', () => {
    const decision = canApproveApplication(subject(), {
      ...context,
      amount: '5000000.00',
      authorityLimit: '5000000.00',
    });
    expect(decision.allowed).toBe(true);
  });

  it('fails closed when no authority is configured', () => {
    // An unknown limit must never be read as an unlimited one.
    const decision = canApproveApplication(subject(), {
      branchId: 'branch-1',
      amount: '400000.00',
      authorityLimit: null,
    });
    expect(decision).toMatchObject({ allowed: false, reason: DenialReason.MISSING_CONTEXT });
  });

  it('denies approval of another branch’s application without cross-branch rights', () => {
    const localManager = subject({
      permissions: (getRoleDefinition(ROLES.CREDIT_MANAGER)?.permissions ?? []).filter(
        (permission) => permission !== PERMISSIONS.APPLICATION_READ_ALL_BRANCHES,
      ),
    });
    const decision = canApproveApplication(localManager, { ...context, branchId: 'branch-2' });
    expect(decision).toMatchObject({ allowed: false, reason: DenialReason.OUTSIDE_BRANCH_SCOPE });
  });
});

describe('compareDecimalStrings', () => {
  it('orders ordinary values', () => {
    expect(compareDecimalStrings('100.00', '200.00')).toBe(-1);
    expect(compareDecimalStrings('200.00', '100.00')).toBe(1);
    expect(compareDecimalStrings('100.00', '100.00')).toBe(0);
  });

  it('compares across differing scales', () => {
    expect(compareDecimalStrings('100', '100.0000')).toBe(0);
    expect(compareDecimalStrings('100.0001', '100')).toBe(1);
  });

  it('distinguishes amounts that are equal as doubles', () => {
    // Both of these become 9007199254740992 as IEEE-754 doubles. An approval
    // limit check written with parseFloat would let the larger one through.
    const a = '9007199254740992.00';
    const b = '9007199254740993.00';
    expect(Number.parseFloat(a)).toBe(Number.parseFloat(b));
    expect(compareDecimalStrings(a, b)).toBe(-1);
  });

  it('handles negatives', () => {
    expect(compareDecimalStrings('-100.00', '100.00')).toBe(-1);
    expect(compareDecimalStrings('-100.00', '-200.00')).toBe(1);
  });

  it('detects a one-centavo excess over a large limit', () => {
    expect(compareDecimalStrings('5000000.01', '5000000.00')).toBe(1);
  });
});

describe('permission catalogue integrity', () => {
  it('grants every role only permissions that exist', () => {
    const known = new Set<string>(Object.values(PERMISSIONS));
    for (const role of ROLE_DEFINITIONS) {
      for (const permission of role.permissions) {
        expect(known.has(permission), `${role.code} references unknown ${permission}`).toBe(true);
      }
    }
  });

  it('has no duplicate permissions within a role', () => {
    for (const role of ROLE_DEFINITIONS) {
      expect(new Set(role.permissions).size, `${role.code} has duplicates`).toBe(
        role.permissions.length,
      );
    }
  });
});
