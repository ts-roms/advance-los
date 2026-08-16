import {
  AdminChangeEntity,
  AdminChangeOperation,
  NotificationChannel,
  StaffStatus,
} from '@los/shared';
import {
  ALL_PERMISSIONS,
  compareDecimalStrings,
  ROLES,
  type Permission,
} from '@los/permissions';

/**
 * What administration is actually allowed to change, and what counts as valid.
 *
 * This is the whole of the rules and none of the plumbing: no Prisma, no NestJS,
 * no request. That is deliberate. The interesting failures in an administrative
 * surface are not "the database was down" — they are "a template promised a
 * variable it never declares", "an authority tier was configured with its
 * maximum below its minimum", "a branch was made its own ancestor". Each of
 * those is a pure function of the proposed values, and each is tested here
 * without a container.
 *
 * The other half of the point is the **field whitelist**. Every entity below
 * declares exactly which columns this surface governs, and nothing else is ever
 * read from a proposal or written from one. Without that, an administrator's
 * payload is a route to any column on the row: `passwordHash`, `oidcSubject`,
 * `failedLoginCount`. The whitelist is also what makes the baseline comparison
 * honest — an unrelated write (a login timestamp) must not invalidate a pending
 * change request, and it does not, because it is not a field anyone here
 * administers.
 */

// -----------------------------------------------------------------------------
// Results
// -----------------------------------------------------------------------------

export interface ProposalIssue {
  field: string;
  /**
   * Stable and machine-readable, so a form can branch on the reason rather than
   * on the prose. Mirrors `ApiFieldError`, which is what these become.
   */
  code: 'REQUIRED' | 'INVALID' | 'OUT_OF_RANGE' | 'NOT_FOUND' | 'CONFLICT';
  message: string;
}

export type ProposalResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: readonly ProposalIssue[] };

/** Collects issues so a form comes back with every problem, not the first one. */
class Issues {
  private readonly collected: ProposalIssue[] = [];

  add(field: string, message: string, code: ProposalIssue['code'] = 'INVALID'): void {
    this.collected.push({ field, code, message });
  }

  get any(): boolean {
    return this.collected.length > 0;
  }

  get all(): readonly ProposalIssue[] {
    return this.collected;
  }
}

// -----------------------------------------------------------------------------
// Primitive readers
//
// A proposal arrives as parsed JSON, so every field starts as `unknown`. These
// keep the per-entity validators readable and, more importantly, make "absent"
// and "present but wrong" two different outcomes rather than both collapsing to
// a default.
// -----------------------------------------------------------------------------

const DECIMAL = /^\d{1,15}(\.\d{1,6})?$/;
/** Deliberately permissive. Email validity is decided by delivery, not by regex. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;
/** BCP-47 enough for `en`, `en-PH`, `fil-PH`. */
const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

function readString(
  input: Record<string, unknown>,
  field: string,
  issues: Issues,
  options: { required?: boolean; max?: number; min?: number; pattern?: RegExp; patternMessage?: string } = {},
): string | undefined {
  const raw = input[field];

  if (raw === undefined || raw === null || raw === '') {
    if (options.required) issues.add(field, 'This is required.', 'REQUIRED');
    return undefined;
  }

  if (typeof raw !== 'string') {
    issues.add(field, 'Expected text.');
    return undefined;
  }

  const value = raw.trim();

  if (options.required && value === '') {
    issues.add(field, 'This is required.', 'REQUIRED');
    return undefined;
  }
  if (options.min !== undefined && value.length < options.min) {
    issues.add(field, `Must be at least ${options.min} characters.`, 'OUT_OF_RANGE');
    return undefined;
  }
  if (options.max !== undefined && value.length > options.max) {
    issues.add(field, `Must be ${options.max} characters or fewer.`, 'OUT_OF_RANGE');
    return undefined;
  }
  if (options.pattern && !options.pattern.test(value)) {
    issues.add(field, options.patternMessage ?? 'Not in the expected format.');
    return undefined;
  }

  return value;
}

function readInteger(
  input: Record<string, unknown>,
  field: string,
  issues: Issues,
  options: { required?: boolean; min?: number; max?: number } = {},
): number | undefined {
  const raw = input[field];

  if (raw === undefined || raw === null || raw === '') {
    if (options.required) issues.add(field, 'This is required.', 'REQUIRED');
    return undefined;
  }

  const value = typeof raw === 'string' ? Number(raw) : raw;

  if (typeof value !== 'number' || !Number.isInteger(value)) {
    issues.add(field, 'Expected a whole number.');
    return undefined;
  }
  if (options.min !== undefined && value < options.min) {
    issues.add(field, `Must be ${options.min} or more.`, 'OUT_OF_RANGE');
    return undefined;
  }
  if (options.max !== undefined && value > options.max) {
    issues.add(field, `Must be ${options.max} or fewer.`, 'OUT_OF_RANGE');
    return undefined;
  }

  return value;
}

function readBoolean(
  input: Record<string, unknown>,
  field: string,
  issues: Issues,
): boolean | undefined {
  const raw = input[field];
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'boolean') {
    issues.add(field, 'Expected true or false.');
    return undefined;
  }
  return raw;
}

/**
 * A monetary amount, kept as a string end to end.
 *
 * Never `Number()`. An approval ceiling is exactly the boundary where a double
 * quietly lets the wrong thing through, which is why ADR-0003 puts money in
 * `Decimal(20,4)` and why comparisons here go through `compareDecimalStrings`.
 */
function readDecimal(
  input: Record<string, unknown>,
  field: string,
  issues: Issues,
  options: { required?: boolean } = {},
): string | undefined {
  const raw = input[field];

  if (raw === undefined || raw === null || raw === '') {
    if (options.required) issues.add(field, 'This is required.', 'REQUIRED');
    return undefined;
  }

  const value = String(raw).trim();
  if (!DECIMAL.test(value)) {
    issues.add(field, 'Expected an amount such as 500000 or 500000.0000.');
    return undefined;
  }

  return value;
}

function readStringArray(
  input: Record<string, unknown>,
  field: string,
  issues: Issues,
  options: { required?: boolean; max?: number } = {},
): string[] | undefined {
  const raw = input[field];

  if (raw === undefined || raw === null) {
    if (options.required) issues.add(field, 'This is required.', 'REQUIRED');
    return undefined;
  }

  if (!Array.isArray(raw) || raw.some((entry) => typeof entry !== 'string')) {
    issues.add(field, 'Expected a list of text values.');
    return undefined;
  }

  const values = (raw as string[]).map((entry) => entry.trim()).filter((entry) => entry !== '');

  if (options.max !== undefined && values.length > options.max) {
    issues.add(field, `No more than ${options.max} entries.`, 'OUT_OF_RANGE');
    return undefined;
  }

  // Deduplicated and sorted so that two proposals expressing the same intent
  // produce the same stored payload — otherwise the baseline comparison reports
  // a change every time somebody reorders a multi-select.
  return [...new Set(values)].sort();
}

function readEnum<T extends string>(
  input: Record<string, unknown>,
  field: string,
  allowed: readonly T[],
  issues: Issues,
  options: { required?: boolean } = {},
): T | undefined {
  const raw = input[field];

  if (raw === undefined || raw === null || raw === '') {
    if (options.required) issues.add(field, 'This is required.', 'REQUIRED');
    return undefined;
  }

  if (typeof raw !== 'string' || !allowed.includes(raw as T)) {
    issues.add(field, `Expected one of: ${allowed.join(', ')}.`);
    return undefined;
  }

  return raw as T;
}

// -----------------------------------------------------------------------------
// Staff users
// -----------------------------------------------------------------------------

export interface StaffUserProposal {
  employeeNo?: string;
  email: string;
  firstName: string;
  lastName: string;
  status: StaffStatus;
  branchId: string | null;
  /** Role codes held, unscoped. */
  roleCodes: string[];
}

export const STAFF_USER_FIELDS = [
  'employeeNo',
  'email',
  'firstName',
  'lastName',
  'status',
  'branchId',
  'roleCodes',
] as const;

/**
 * Statuses an administrator may set.
 *
 * `INVITED` is missing on purpose: it is where an account starts and where the
 * sign-in flow moves it away from. Letting administration set it back would
 * claim somebody had never signed in when they plainly had.
 */
const ASSIGNABLE_STAFF_STATUSES: readonly StaffStatus[] = [
  StaffStatus.ACTIVE,
  StaffStatus.SUSPENDED,
  StaffStatus.DISABLED,
];

const ROLE_CODES: readonly string[] = Object.values(ROLES);

function validateStaffUser(
  operation: AdminChangeOperation,
  input: Record<string, unknown>,
): ProposalResult<StaffUserProposal> {
  const issues = new Issues();
  const creating = operation === AdminChangeOperation.CREATE;

  const employeeNo = creating
    ? readString(input, 'employeeNo', issues, { required: true, max: 32 })
    : undefined;

  const email = readString(input, 'email', issues, {
    required: true,
    max: 254,
    pattern: EMAIL,
    patternMessage: 'Expected an email address.',
  });
  const firstName = readString(input, 'firstName', issues, { required: true, max: 100 });
  const lastName = readString(input, 'lastName', issues, { required: true, max: 100 });

  // A newly created account has not been used yet, and saying so is the honest
  // starting state — it is also what tells an administrator the invitation is
  // still outstanding.
  const status = creating
    ? StaffStatus.INVITED
    : readEnum(input, 'status', ASSIGNABLE_STAFF_STATUSES, issues, { required: true });

  const branchIdRaw = input['branchId'];
  const branchId =
    branchIdRaw === undefined || branchIdRaw === null || branchIdRaw === ''
      ? null
      : readString(input, 'branchId', issues, { max: 64 }) ?? null;

  const roleCodes = readStringArray(input, 'roleCodes', issues, { required: true, max: 20 });

  for (const code of roleCodes ?? []) {
    if (!ROLE_CODES.includes(code)) {
      issues.add('roleCodes', `There is no role with the code ${code}.`);
    }
  }

  // An account with no role can sign in and see a portal with nothing in it,
  // which reads as a broken sign-in rather than as a configuration mistake.
  if (roleCodes && roleCodes.length === 0) {
    issues.add('roleCodes', 'A staff member needs at least one role.');
  }

  if (issues.any) return { ok: false, issues: issues.all };

  return {
    ok: true,
    value: {
      ...(creating ? { employeeNo: employeeNo as string } : {}),
      email: email as string,
      firstName: firstName as string,
      lastName: lastName as string,
      status: status as StaffStatus,
      branchId,
      roleCodes: roleCodes as string[],
    },
  };
}

// -----------------------------------------------------------------------------
// Roles
// -----------------------------------------------------------------------------

export interface RoleProposal {
  code?: string;
  name: string;
  description: string | null;
  permissions: string[];
}

export const ROLE_FIELDS = ['code', 'name', 'description', 'permissions'] as const;

function validateRole(
  operation: AdminChangeOperation,
  input: Record<string, unknown>,
): ProposalResult<RoleProposal> {
  const issues = new Issues();
  const creating = operation === AdminChangeOperation.CREATE;

  const code = creating
    ? readString(input, 'code', issues, {
        required: true,
        pattern: CODE,
        patternMessage: 'Use capitals, digits, hyphen and underscore, e.g. BRANCH_AUDITOR.',
      })
    : undefined;

  if (creating && code && ROLE_CODES.includes(code)) {
    issues.add('code', `${code} is a built-in role and already exists.`);
  }

  const name = readString(input, 'name', issues, { required: true, max: 100 });
  const description = readString(input, 'description', issues, { max: 500 }) ?? null;
  const permissions = readStringArray(input, 'permissions', issues, { required: true, max: 200 });

  for (const permission of permissions ?? []) {
    // The catalogue is the source of truth for what capabilities exist. A code
    // that is not in it would be granted, stored, and then silently checked
    // against by nothing at all.
    if (!(ALL_PERMISSIONS as readonly string[]).includes(permission)) {
      issues.add('permissions', `There is no permission with the code ${permission}.`);
    }
  }

  if (issues.any) return { ok: false, issues: issues.all };

  return {
    ok: true,
    value: {
      ...(creating ? { code: code as string } : {}),
      name: name as string,
      description,
      permissions: permissions as string[],
    },
  };
}

/**
 * Whether granting this permission set puts one role on both sides of a control.
 *
 * Segregation of duties is the entire point of the role model, and it is
 * expressible: a role that can both assess and approve credit, or both approve
 * a loan and release its funds, collapses a two-person control into one. The
 * per-application maker-checker rule still refuses the *same person* twice, but
 * a role built this way makes the whole institution one bad day away from
 * relying on that alone.
 *
 * Returned as warnings rather than errors. The combinations are genuinely
 * legitimate at a small branch where one person wears two hats, and refusing
 * outright would mean the platform could not model an institution that really
 * exists. What it must not do is let the grant happen *silently*.
 */
export function segregationWarnings(permissions: readonly string[]): string[] {
  const held = new Set(permissions);
  const warnings: string[] = [];

  const conflicts: { a: string; b: string; message: string }[] = [
    {
      a: 'credit.assess',
      b: 'approval.act',
      message:
        'This role can both assess credit and approve it. Only the per-application rule then stops one person doing both.',
    },
    {
      a: 'approval.act',
      b: 'disbursement.release',
      message:
        'This role can both approve a loan and release its funds. Approval and payout are normally separated.',
    },
    {
      a: 'payment.post',
      b: 'payment.reverse',
      message:
        'This role can both post a payment and reverse it, which is the shape of a concealed misappropriation.',
    },
    {
      a: 'role.manage',
      b: 'admin_change.approve',
      message:
        'This role can both propose and approve access changes, which defeats the administrative maker-checker entirely.',
    },
  ];

  for (const conflict of conflicts) {
    if (held.has(conflict.a) && held.has(conflict.b)) {
      warnings.push(conflict.message);
    }
  }

  return warnings;
}

// -----------------------------------------------------------------------------
// Branches
// -----------------------------------------------------------------------------

export interface BranchProposal {
  code?: string;
  name: string;
  isActive: boolean;
  parentBranchId: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  countryCode: string;
}

export const BRANCH_FIELDS = [
  'code',
  'name',
  'isActive',
  'parentBranchId',
  'addressLine1',
  'addressLine2',
  'city',
  'province',
  'postalCode',
  'countryCode',
] as const;

function validateBranch(
  operation: AdminChangeOperation,
  input: Record<string, unknown>,
): ProposalResult<BranchProposal> {
  const issues = new Issues();
  const creating = operation === AdminChangeOperation.CREATE;

  const code = creating
    ? readString(input, 'code', issues, {
        required: true,
        pattern: CODE,
        patternMessage: 'Use capitals, digits, hyphen and underscore, e.g. MKT-01.',
      })
    : undefined;

  const name = readString(input, 'name', issues, { required: true, max: 120 });
  const isActive = readBoolean(input, 'isActive', issues) ?? true;

  const parentRaw = input['parentBranchId'];
  const parentBranchId =
    parentRaw === undefined || parentRaw === null || parentRaw === ''
      ? null
      : readString(input, 'parentBranchId', issues, { max: 64 }) ?? null;

  const countryCode =
    readString(input, 'countryCode', issues, {
      max: 2,
      min: 2,
      pattern: /^[A-Z]{2}$/,
      patternMessage: 'Expected a two-letter ISO country code, e.g. PH.',
    }) ?? 'PH';

  if (issues.any) return { ok: false, issues: issues.all };

  return {
    ok: true,
    value: {
      ...(creating ? { code: code as string } : {}),
      name: name as string,
      isActive,
      parentBranchId,
      addressLine1: readString(input, 'addressLine1', issues, { max: 200 }) ?? null,
      addressLine2: readString(input, 'addressLine2', issues, { max: 200 }) ?? null,
      city: readString(input, 'city', issues, { max: 100 }) ?? null,
      province: readString(input, 'province', issues, { max: 100 }) ?? null,
      postalCode: readString(input, 'postalCode', issues, { max: 20 }) ?? null,
      countryCode,
    },
  };
}

/**
 * Whether making `parentId` the parent of `branchId` closes a loop.
 *
 * A branch that is its own ancestor makes every hierarchy walk — authority
 * resolution, roll-up reporting — run until something times out. Cheaper to
 * refuse than to detect afterwards.
 *
 * `parentsById` maps each branch to its current parent, so the walk uses the
 * hierarchy as it stands and the proposed edge is the only new one.
 */
export function createsBranchCycle(
  branchId: string,
  parentId: string | null,
  parentsById: ReadonlyMap<string, string | null>,
): boolean {
  if (parentId === null) return false;
  if (parentId === branchId) return true;

  const seen = new Set<string>([branchId]);
  let cursor: string | null = parentId;

  while (cursor !== null) {
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    cursor = parentsById.get(cursor) ?? null;
  }

  return false;
}

// -----------------------------------------------------------------------------
// Approval authority
// -----------------------------------------------------------------------------

export interface ApprovalMatrixProposal {
  code?: string;
  name: string;
  productId: string | null;
  branchId: string | null;
  riskGrade: string | null;
  minAmount: string;
  maxAmount: string | null;
  currency: string;
  requiredRoleCode: string;
  stepNumber: number;
  requiredApprovals: number;
  allowsSelfApproval: boolean;
  escalationHours: number | null;
  escalationRoleCode: string | null;
  isActive: boolean;
}

export const APPROVAL_MATRIX_FIELDS = [
  'code',
  'name',
  'productId',
  'branchId',
  'riskGrade',
  'minAmount',
  'maxAmount',
  'currency',
  'requiredRoleCode',
  'stepNumber',
  'requiredApprovals',
  'allowsSelfApproval',
  'escalationHours',
  'escalationRoleCode',
  'isActive',
] as const;

function validateApprovalMatrix(
  operation: AdminChangeOperation,
  input: Record<string, unknown>,
): ProposalResult<ApprovalMatrixProposal> {
  const issues = new Issues();
  const creating = operation === AdminChangeOperation.CREATE;

  const code = creating
    ? readString(input, 'code', issues, {
        required: true,
        pattern: CODE,
        patternMessage: 'Use capitals, digits, hyphen and underscore, e.g. TIER_1.',
      })
    : undefined;

  const name = readString(input, 'name', issues, { required: true, max: 120 });
  const minAmount = readDecimal(input, 'minAmount', issues, { required: true });
  const maxAmountRaw = input['maxAmount'];
  // Null is meaningful here rather than missing: the top tier has no ceiling.
  const maxAmount =
    maxAmountRaw === undefined || maxAmountRaw === null || maxAmountRaw === ''
      ? null
      : readDecimal(input, 'maxAmount', issues) ?? null;

  if (minAmount && maxAmount && compareDecimalStrings(minAmount, maxAmount) > 0) {
    // An inverted band matches nothing, so every application in the range falls
    // through to "no authority configured" and stalls — with an error message
    // pointing at the application rather than at this row.
    issues.add('maxAmount', 'The ceiling cannot be below the floor.');
  }

  const currency =
    readString(input, 'currency', issues, {
      required: true,
      min: 3,
      max: 3,
      pattern: /^[A-Z]{3}$/,
      patternMessage: 'Expected a three-letter ISO currency code, e.g. PHP.',
    }) ?? 'PHP';

  const requiredRoleCode = readString(input, 'requiredRoleCode', issues, { required: true, max: 32 });
  if (requiredRoleCode && !ROLE_CODES.includes(requiredRoleCode)) {
    issues.add('requiredRoleCode', `There is no role with the code ${requiredRoleCode}.`);
  }

  const escalationRoleCode = readString(input, 'escalationRoleCode', issues, { max: 32 }) ?? null;
  if (escalationRoleCode && !ROLE_CODES.includes(escalationRoleCode)) {
    issues.add('escalationRoleCode', `There is no role with the code ${escalationRoleCode}.`);
  }

  const stepNumber = readInteger(input, 'stepNumber', issues, { required: true, min: 1, max: 10 });
  const requiredApprovals =
    readInteger(input, 'requiredApprovals', issues, { min: 1, max: 10 }) ?? 1;
  const allowsSelfApproval = readBoolean(input, 'allowsSelfApproval', issues) ?? false;
  const escalationHours = readInteger(input, 'escalationHours', issues, { min: 1, max: 8760 }) ?? null;
  const isActive = readBoolean(input, 'isActive', issues) ?? true;

  if (allowsSelfApproval && (requiredApprovals ?? 1) > 1) {
    // Committee approval where one person may satisfy every seat is not a
    // committee. This combination reads as "three approvals required" on the
    // screen while permitting one.
    issues.add(
      'allowsSelfApproval',
      'A tier requiring more than one approval cannot also allow one person to satisfy every step.',
    );
  }

  if (issues.any) return { ok: false, issues: issues.all };

  return {
    ok: true,
    value: {
      ...(creating ? { code: code as string } : {}),
      name: name as string,
      productId: readString(input, 'productId', issues, { max: 64 }) ?? null,
      branchId: readString(input, 'branchId', issues, { max: 64 }) ?? null,
      riskGrade: readString(input, 'riskGrade', issues, { max: 2 }) ?? null,
      minAmount: minAmount as string,
      maxAmount,
      currency,
      requiredRoleCode: requiredRoleCode as string,
      stepNumber: stepNumber as number,
      requiredApprovals,
      allowsSelfApproval,
      escalationHours,
      escalationRoleCode,
      isActive,
    },
  };
}

// -----------------------------------------------------------------------------
// Notification templates
// -----------------------------------------------------------------------------

export interface NotificationTemplateProposal {
  code?: string;
  channel: NotificationChannel;
  locale: string;
  subject: string | null;
  body: string;
  variables: string[];
  isActive: boolean;
}

export const NOTIFICATION_TEMPLATE_FIELDS = [
  'code',
  'channel',
  'locale',
  'subject',
  'body',
  'variables',
  'isActive',
] as const;

const NOTIFICATION_CHANNELS: readonly NotificationChannel[] = Object.values(NotificationChannel);

/** `{{ customerName }}` — whitespace tolerated, since a human types these. */
const PLACEHOLDER = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

export function placeholdersIn(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER)) {
    if (match[1]) found.add(match[1]);
  }
  return [...found].sort();
}

function validateNotificationTemplate(
  operation: AdminChangeOperation,
  input: Record<string, unknown>,
): ProposalResult<NotificationTemplateProposal> {
  const issues = new Issues();
  const creating = operation === AdminChangeOperation.CREATE;

  const code = creating
    ? readString(input, 'code', issues, {
        required: true,
        pattern: CODE,
        patternMessage: 'Use capitals, digits, hyphen and underscore, e.g. LOAN_APPROVED.',
      })
    : undefined;

  const channel = readEnum(input, 'channel', NOTIFICATION_CHANNELS, issues, { required: true });
  const locale =
    readString(input, 'locale', issues, {
      max: 12,
      pattern: LOCALE,
      patternMessage: 'Expected a locale such as en-PH.',
    }) ?? 'en-PH';

  const subject = readString(input, 'subject', issues, { max: 200 }) ?? null;
  const body = readString(input, 'body', issues, { required: true, max: 10_000 });
  const variables = readStringArray(input, 'variables', issues, { required: true, max: 50 });
  const isActive = readBoolean(input, 'isActive', issues) ?? true;

  // An email with no subject line is a deliverability problem, not a style one.
  // Coded REQUIRED rather than INVALID: the field is absent, not wrong, and that
  // is the difference between a form marking it missing and marking it bad.
  if (channel === NotificationChannel.EMAIL && !subject) {
    issues.add('subject', 'An email template needs a subject line.', 'REQUIRED');
  }

  if (body && variables) {
    const used = new Set([...placeholdersIn(body), ...placeholdersIn(subject ?? '')]);
    const declared = new Set(variables);

    // This is the check the schema promises: catching it here is the difference
    // between a save-time error and "Dear ," arriving in a customer's inbox.
    for (const name of used) {
      if (!declared.has(name)) {
        issues.add('variables', `The template uses {{${name}}} but does not declare it.`);
      }
    }

    // The reverse is a warning-shaped problem, but it is still wrong: a declared
    // variable the body never uses means somebody edited the text and left the
    // contract behind, and the next person trusts the contract.
    for (const name of declared) {
      if (!used.has(name)) {
        issues.add('variables', `${name} is declared but never used in the template.`);
      }
    }
  }

  if (issues.any) return { ok: false, issues: issues.all };

  return {
    ok: true,
    value: {
      ...(creating ? { code: code as string } : {}),
      channel: channel as NotificationChannel,
      locale,
      subject,
      body: body as string,
      variables: variables as string[],
      isActive,
    },
  };
}

// -----------------------------------------------------------------------------
// Dispatch
// -----------------------------------------------------------------------------

export type AdminProposal =
  | StaffUserProposal
  | RoleProposal
  | BranchProposal
  | ApprovalMatrixProposal
  | NotificationTemplateProposal;

/**
 * The fields this surface governs, per entity. Nothing else is ever written.
 *
 * `satisfies` rather than a type annotation: the check that every entity is
 * covered still happens — adding one to the enum breaks this line — but the
 * declared types survive, so each entry stays its own readonly tuple of literal
 * field names instead of collapsing to `readonly string[]`.
 */
export const ADMINISTERED_FIELDS = {
  STAFF_USER: STAFF_USER_FIELDS,
  ROLE: ROLE_FIELDS,
  BRANCH: BRANCH_FIELDS,
  APPROVAL_MATRIX: APPROVAL_MATRIX_FIELDS,
  NOTIFICATION_TEMPLATE: NOTIFICATION_TEMPLATE_FIELDS,
} satisfies Readonly<Record<AdminChangeEntity, readonly string[]>>;

/**
 * Which permission may raise a change against each entity.
 *
 * Same reasoning: annotated as `Record<…, Permission>` every lookup would widen
 * to the full permission union, and a caller passing the result to
 * `@RequirePermissions` would lose the one thing that makes a typo a compile
 * error rather than a guard that silently denies.
 */
export const MANAGE_PERMISSION = {
  STAFF_USER: 'user.manage',
  ROLE: 'role.manage',
  BRANCH: 'branch.manage',
  APPROVAL_MATRIX: 'approval_matrix.manage',
  NOTIFICATION_TEMPLATE: 'notification_template.manage',
} satisfies Readonly<Record<AdminChangeEntity, Permission>>;

/**
 * Fills an update's unspecified fields from the record as it stands.
 *
 * A proposal is a **complete** statement of the administered fields, not a
 * patch. That is what makes the approval meaningful: the approver signs off on
 * the whole resulting state, and the diff they read is exact.
 *
 * But it makes omission destructive. Renaming a branch with a payload carrying
 * only `name` would validate happily and set `parentBranchId` to null, quietly
 * detaching it from Head Office — which is precisely what happened the first
 * time this was exercised end to end. The diff did show it, so the control
 * caught it, but an API where forgetting a field silently unmakes part of the
 * hierarchy is one that will eventually be used carelessly.
 *
 * So the two models are reconciled here rather than chosen between: the caller
 * may send a patch, and what gets stored, diffed and approved is always the
 * complete state. Only administered fields are carried across, and only where
 * the caller said nothing — an explicit `null` is a real instruction to clear
 * the field and survives untouched.
 */
export function mergeOverBaseline(
  entity: AdminChangeEntity,
  baseline: Record<string, unknown> | null,
  provided: Record<string, unknown>,
): Record<string, unknown> {
  if (baseline === null) return provided;

  const merged: Record<string, unknown> = { ...provided };

  for (const field of ADMINISTERED_FIELDS[entity]) {
    // `in` rather than a truthiness check: the caller passing `null` means
    // "clear this", and that must not be overwritten by the current value.
    if (!(field in provided) && field in baseline) {
      merged[field] = baseline[field];
    }
  }

  return merged;
}

export function validateProposal(
  entity: AdminChangeEntity,
  operation: AdminChangeOperation,
  input: unknown,
): ProposalResult<AdminProposal> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return {
      ok: false,
      issues: [{ field: 'proposed', code: 'INVALID', message: 'Expected an object of values.' }],
    };
  }

  const record = input as Record<string, unknown>;

  switch (entity) {
    case AdminChangeEntity.STAFF_USER:
      return validateStaffUser(operation, record);
    case AdminChangeEntity.ROLE:
      return validateRole(operation, record);
    case AdminChangeEntity.BRANCH:
      return validateBranch(operation, record);
    case AdminChangeEntity.APPROVAL_MATRIX:
      return validateApprovalMatrix(operation, record);
    case AdminChangeEntity.NOTIFICATION_TEMPLATE:
      return validateNotificationTemplate(operation, record);
  }
}

/** A short human label for the queue, derived from whatever the proposal has. */
export function describeTarget(entity: AdminChangeEntity, proposal: AdminProposal): string {
  switch (entity) {
    case AdminChangeEntity.STAFF_USER: {
      const staff = proposal as StaffUserProposal;
      return `${staff.firstName} ${staff.lastName}`.trim() || staff.email;
    }
    case AdminChangeEntity.ROLE: {
      const role = proposal as RoleProposal;
      return role.name;
    }
    case AdminChangeEntity.BRANCH: {
      const branch = proposal as BranchProposal;
      return branch.code ? `${branch.name} (${branch.code})` : branch.name;
    }
    case AdminChangeEntity.APPROVAL_MATRIX: {
      const tier = proposal as ApprovalMatrixProposal;
      return tier.name;
    }
    case AdminChangeEntity.NOTIFICATION_TEMPLATE: {
      const template = proposal as NotificationTemplateProposal;
      return `${template.code ?? ''} ${template.channel}`.trim();
    }
  }
}

export interface FieldChange {
  field: string;
  from: unknown;
  to: unknown;
}

/**
 * The diff an approver actually reads.
 *
 * Restricted to the administered fields, and computed over both sides so a field
 * present in only one still shows. Values are returned raw rather than
 * formatted — how a role list or an amount should read is the portal's business,
 * not this layer's.
 */
export function diffProposal(
  entity: AdminChangeEntity,
  baseline: Record<string, unknown> | null,
  proposed: Record<string, unknown>,
): FieldChange[] {
  const fields = ADMINISTERED_FIELDS[entity];
  const changes: FieldChange[] = [];

  for (const field of fields) {
    const to = proposed[field];
    if (to === undefined) continue;

    const from = baseline?.[field];
    if (JSON.stringify(from ?? null) === JSON.stringify(to ?? null)) continue;

    changes.push({ field, from: from ?? null, to: to ?? null });
  }

  return changes;
}

/**
 * Whether the target moved between the request being raised and approved.
 *
 * Compared over the administered fields only. A staff member signing in bumps
 * `lastLoginAt` and `failedLoginCount`, and a pending change request must not be
 * invalidated by somebody logging in — but it *must* be invalidated if another
 * request changed their roles in the meantime, because the approver read a diff
 * that no longer describes what would happen.
 */
export function baselineDrift(
  entity: AdminChangeEntity,
  baseline: Record<string, unknown> | null,
  current: Record<string, unknown> | null,
): string[] {
  if (baseline === null || current === null) return [];

  const drifted: string[] = [];

  for (const field of ADMINISTERED_FIELDS[entity]) {
    if (JSON.stringify(baseline[field] ?? null) !== JSON.stringify(current[field] ?? null)) {
      drifted.push(field);
    }
  }

  return drifted;
}
