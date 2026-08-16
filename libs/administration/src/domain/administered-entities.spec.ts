import { describe, expect, it } from 'vitest';
import { AdminChangeEntity, AdminChangeOperation } from '@los/shared';
import {
  baselineDrift,
  createsBranchCycle,
  diffProposal,
  mergeOverBaseline,
  placeholdersIn,
  segregationWarnings,
  validateProposal,
  type ApprovalMatrixProposal,
  type NotificationTemplateProposal,
  type StaffUserProposal,
} from './administered-entities';

const CREATE = AdminChangeOperation.CREATE;
const UPDATE = AdminChangeOperation.UPDATE;

/** Narrows a result to its value, failing the test with the issues if invalid. */
function valid<T>(result: ReturnType<typeof validateProposal>): T {
  if (!result.ok) {
    throw new Error(`expected a valid proposal, got: ${JSON.stringify(result.issues)}`);
  }
  return result.value as T;
}

function issuesFor(result: ReturnType<typeof validateProposal>): string[] {
  if (result.ok) throw new Error('expected the proposal to be rejected');
  return result.issues.map((issue) => `${issue.field}:${issue.code}`);
}

// -----------------------------------------------------------------------------

describe('staff users', () => {
  const base = {
    employeeNo: 'EMP-0099',
    email: 'new.person@advance-los.local',
    firstName: 'New',
    lastName: 'Person',
    branchId: 'branch-1',
    roleCodes: ['LOAN_OFFICER'],
  };

  it('starts a created account as INVITED regardless of what was asked for', () => {
    // A new account has not been used yet, and claiming otherwise would hide
    // that the invitation is still outstanding.
    const staff = valid<StaffUserProposal>(
      validateProposal(AdminChangeEntity.STAFF_USER, CREATE, { ...base, status: 'ACTIVE' }),
    );
    expect(staff.status).toBe('INVITED');
  });

  it('refuses INVITED as a status an administrator can set', () => {
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.STAFF_USER, UPDATE, { ...base, status: 'INVITED' }),
      ),
    ).toContain('status:INVALID');
  });

  it('refuses a role code that is not in the catalogue', () => {
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.STAFF_USER, CREATE, {
          ...base,
          roleCodes: ['LOAN_OFFICER', 'WIZARD'],
        }),
      ),
    ).toContain('roleCodes:INVALID');
  });

  it('refuses an account with no role at all', () => {
    // Such an account signs in to a portal with nothing in it, which reads as a
    // broken sign-in rather than as a configuration mistake.
    expect(
      issuesFor(validateProposal(AdminChangeEntity.STAFF_USER, CREATE, { ...base, roleCodes: [] })),
    ).toContain('roleCodes:INVALID');
  });

  it('sorts and deduplicates roles so reordering is not a change', () => {
    const first = valid<StaffUserProposal>(
      validateProposal(AdminChangeEntity.STAFF_USER, CREATE, {
        ...base,
        roleCodes: ['LOAN_OFFICER', 'AUDITOR', 'LOAN_OFFICER'],
      }),
    );
    const second = valid<StaffUserProposal>(
      validateProposal(AdminChangeEntity.STAFF_USER, CREATE, {
        ...base,
        roleCodes: ['AUDITOR', 'LOAN_OFFICER'],
      }),
    );
    expect(first.roleCodes).toEqual(second.roleCodes);
  });

  it('never carries a field it does not administer', () => {
    const staff = valid<StaffUserProposal>(
      validateProposal(AdminChangeEntity.STAFF_USER, CREATE, {
        ...base,
        passwordHash: '$argon2id$injected',
        oidcSubject: 'someone-else',
        failedLoginCount: 0,
      }),
    );
    // The whitelist is the whole defence here: without it, an administrator's
    // payload is a route to any column on the row.
    expect(staff).not.toHaveProperty('passwordHash');
    expect(staff).not.toHaveProperty('oidcSubject');
    expect(staff).not.toHaveProperty('failedLoginCount');
  });
});

// -----------------------------------------------------------------------------

describe('roles', () => {
  it('refuses a permission that is not in the catalogue', () => {
    // A code not in the catalogue would be granted, stored, and then checked
    // against by nothing at all.
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.ROLE, CREATE, {
          code: 'BRANCH_AUDITOR',
          name: 'Branch Auditor',
          permissions: ['loan.read', 'loan.aprove'],
        }),
      ),
    ).toContain('permissions:INVALID');
  });

  it('refuses a new role that reuses a built-in code', () => {
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.ROLE, CREATE, {
          code: 'AUDITOR',
          name: 'My Auditor',
          permissions: ['loan.read'],
        }),
      ),
    ).toContain('code:INVALID');
  });
});

describe('segregationWarnings', () => {
  it('flags a role that can both assess credit and approve it', () => {
    expect(segregationWarnings(['credit.assess', 'approval.act'])).toHaveLength(1);
  });

  it('flags a role that can both approve a loan and release its funds', () => {
    expect(segregationWarnings(['approval.act', 'disbursement.release'])[0]).toMatch(
      /approve a loan and release/,
    );
  });

  it('flags a role that can both propose and approve access changes', () => {
    expect(segregationWarnings(['role.manage', 'admin_change.approve'])[0]).toMatch(
      /propose and approve/,
    );
  });

  it('says nothing about a role with no conflicting pair', () => {
    expect(segregationWarnings(['loan.read', 'payment.read', 'collection.act'])).toEqual([]);
  });
});

// -----------------------------------------------------------------------------

describe('createsBranchCycle', () => {
  //  HO <- AREA <- BRANCH
  const parents = new Map<string, string | null>([
    ['ho', null],
    ['area', 'ho'],
    ['branch', 'area'],
  ]);

  it('allows attaching to an unrelated ancestor', () => {
    expect(createsBranchCycle('branch', 'ho', parents)).toBe(false);
  });

  it('refuses a branch being made its own parent', () => {
    expect(createsBranchCycle('ho', 'ho', parents)).toBe(true);
  });

  it('refuses a branch being made a child of its own descendant', () => {
    // Head Office under one of its own branches: every walk up the hierarchy
    // would then run until something times out.
    expect(createsBranchCycle('ho', 'branch', parents)).toBe(true);
  });

  it('allows detaching to the top', () => {
    expect(createsBranchCycle('branch', null, parents)).toBe(false);
  });
});

// -----------------------------------------------------------------------------

describe('approval authority', () => {
  const tier = {
    code: 'TIER_1',
    name: 'Tier 1',
    minAmount: '0',
    maxAmount: '500000',
    currency: 'PHP',
    requiredRoleCode: 'CREDIT_ANALYST',
    stepNumber: 1,
  };

  it('refuses a ceiling below the floor', () => {
    // An inverted band matches nothing, so every application in the range
    // stalls with an error pointing at the application rather than at this row.
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.APPROVAL_MATRIX, CREATE, {
          ...tier,
          minAmount: '500000',
          maxAmount: '100000',
        }),
      ),
    ).toContain('maxAmount:INVALID');
  });

  it('accepts a top tier with no ceiling', () => {
    const top = valid<ApprovalMatrixProposal>(
      validateProposal(AdminChangeEntity.APPROVAL_MATRIX, CREATE, { ...tier, maxAmount: null }),
    );
    expect(top.maxAmount).toBeNull();
  });

  it('keeps amounts as strings, never numbers', () => {
    const parsed = valid<ApprovalMatrixProposal>(
      validateProposal(AdminChangeEntity.APPROVAL_MATRIX, CREATE, {
        ...tier,
        minAmount: '1000000.5000',
        maxAmount: '5000000.0000',
      }),
    );
    // A double is exactly how an approval ceiling quietly lets the wrong thing
    // through (ADR-0003).
    expect(parsed.minAmount).toBe('1000000.5000');
    expect(typeof parsed.minAmount).toBe('string');
  });

  it('refuses a committee that one person could satisfy alone', () => {
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.APPROVAL_MATRIX, CREATE, {
          ...tier,
          requiredApprovals: 3,
          allowsSelfApproval: true,
        }),
      ),
    ).toContain('allowsSelfApproval:INVALID');
  });

  it('refuses a role code that does not exist', () => {
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.APPROVAL_MATRIX, CREATE, {
          ...tier,
          requiredRoleCode: 'CHIEF_VIBES_OFFICER',
        }),
      ),
    ).toContain('requiredRoleCode:INVALID');
  });
});

// -----------------------------------------------------------------------------

describe('notification templates', () => {
  const template = {
    code: 'LOAN_APPROVED',
    channel: 'EMAIL',
    locale: 'en-PH',
    subject: 'Your loan is approved',
    body: 'Dear {{customerName}}, your loan of {{amount}} is approved.',
    variables: ['customerName', 'amount'],
  };

  it('accepts a template whose placeholders are all declared', () => {
    const parsed = valid<NotificationTemplateProposal>(
      validateProposal(AdminChangeEntity.NOTIFICATION_TEMPLATE, CREATE, template),
    );
    expect(parsed.variables).toEqual(['amount', 'customerName']);
  });

  it('refuses a placeholder that is never declared', () => {
    // This is the check that stops "Dear ," arriving in a customer's inbox.
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.NOTIFICATION_TEMPLATE, CREATE, {
          ...template,
          variables: ['amount'],
        }),
      ),
    ).toContain('variables:INVALID');
  });

  it('refuses a declared variable the body never uses', () => {
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.NOTIFICATION_TEMPLATE, CREATE, {
          ...template,
          variables: ['customerName', 'amount', 'dueDate'],
        }),
      ),
    ).toContain('variables:INVALID');
  });

  it('reads placeholders out of the subject as well as the body', () => {
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.NOTIFICATION_TEMPLATE, CREATE, {
          ...template,
          subject: 'Your {{productName}} is approved',
        }),
      ),
    ).toContain('variables:INVALID');
  });

  it('refuses an email template with no subject line', () => {
    expect(
      issuesFor(
        validateProposal(AdminChangeEntity.NOTIFICATION_TEMPLATE, CREATE, {
          ...template,
          subject: null,
        }),
      ),
    ).toContain('subject:REQUIRED');
  });

  it('allows an SMS template with no subject', () => {
    const sms = valid<NotificationTemplateProposal>(
      validateProposal(AdminChangeEntity.NOTIFICATION_TEMPLATE, CREATE, {
        ...template,
        channel: 'SMS',
        subject: null,
      }),
    );
    expect(sms.subject).toBeNull();
  });
});

describe('placeholdersIn', () => {
  it('tolerates the whitespace a human types', () => {
    expect(placeholdersIn('Hi {{ name }} and {{other}}')).toEqual(['name', 'other']);
  });

  it('returns each name once', () => {
    expect(placeholdersIn('{{a}} {{a}} {{a}}')).toEqual(['a']);
  });

  it('finds nothing in text with no placeholders', () => {
    expect(placeholdersIn('Nothing here. { not this } or {{ 9bad }}')).toEqual([]);
  });
});

// -----------------------------------------------------------------------------

describe('mergeOverBaseline', () => {
  const baseline = {
    code: 'CEB-01',
    name: 'Cebu Branch',
    isActive: true,
    parentBranchId: 'ho',
    city: 'Cebu City',
  };

  it('fills in a field the caller did not mention', () => {
    // Renaming a branch must not silently detach it from Head Office.
    const merged = mergeOverBaseline(AdminChangeEntity.BRANCH, baseline, {
      name: 'Cebu City Branch',
    });
    expect(merged['parentBranchId']).toBe('ho');
    expect(merged['name']).toBe('Cebu City Branch');
  });

  it('honours an explicit null as an instruction to clear', () => {
    const merged = mergeOverBaseline(AdminChangeEntity.BRANCH, baseline, {
      parentBranchId: null,
    });
    expect(merged['parentBranchId']).toBeNull();
  });

  it('passes a creation through untouched', () => {
    expect(mergeOverBaseline(AdminChangeEntity.BRANCH, null, { name: 'New' })).toEqual({
      name: 'New',
    });
  });

  it('carries across only administered fields', () => {
    const merged = mergeOverBaseline(
      AdminChangeEntity.BRANCH,
      { ...baseline, deletedAt: 'yesterday' },
      { name: 'Renamed' },
    );
    expect(merged).not.toHaveProperty('deletedAt');
  });
});

// -----------------------------------------------------------------------------

describe('diffProposal', () => {
  it('reports only the fields that moved', () => {
    expect(
      diffProposal(
        AdminChangeEntity.BRANCH,
        { name: 'Cebu Branch', isActive: true, city: 'Cebu City' },
        { name: 'Cebu City Branch', isActive: true, city: 'Cebu City' },
      ),
    ).toEqual([{ field: 'name', from: 'Cebu Branch', to: 'Cebu City Branch' }]);
  });

  it('ignores a field the proposal does not carry', () => {
    // An update has no `code`, and reporting it as changed to nothing would tell
    // the approver a branch code moved when it did not.
    expect(
      diffProposal(AdminChangeEntity.BRANCH, { code: 'CEB-01', name: 'A' }, { name: 'B' }),
    ).toEqual([{ field: 'name', from: 'A', to: 'B' }]);
  });

  it('shows every field as new for a creation', () => {
    const changes = diffProposal(AdminChangeEntity.BRANCH, null, { name: 'New Branch' });
    expect(changes).toEqual([{ field: 'name', from: null, to: 'New Branch' }]);
  });
});

describe('baselineDrift', () => {
  it('says nothing when the administered fields are untouched', () => {
    // A staff member signing in bumps lastLoginAt, which is not administered and
    // must not invalidate a pending request.
    expect(
      baselineDrift(
        AdminChangeEntity.STAFF_USER,
        { email: 'a@b.test', roleCodes: ['AUDITOR'] },
        { email: 'a@b.test', roleCodes: ['AUDITOR'], lastLoginAt: 'just now' },
      ),
    ).toEqual([]);
  });

  it('reports a field another change moved underneath', () => {
    expect(
      baselineDrift(
        AdminChangeEntity.STAFF_USER,
        { email: 'a@b.test', roleCodes: ['AUDITOR'] },
        { email: 'a@b.test', roleCodes: ['AUDITOR', 'CREDIT_MANAGER'] },
      ),
    ).toEqual(['roleCodes']);
  });

  it('says nothing for a creation, which has no baseline', () => {
    expect(baselineDrift(AdminChangeEntity.BRANCH, null, { name: 'x' })).toEqual([]);
  });
});
