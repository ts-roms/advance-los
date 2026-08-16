/**
 * Turning stored administration values into something a person can read.
 *
 * Kept out of the components because the change queue, the audit log and every
 * entity screen all render the same field names and the same raw values, and
 * three inconsistent renderings of `parentBranchId` is how a diff stops being
 * trustworthy.
 */

/** Human labels for the administered field names, which are camelCase columns. */
const FIELD_LABELS: Record<string, string> = {
  employeeNo: 'Employee number',
  email: 'Email',
  firstName: 'First name',
  lastName: 'Last name',
  status: 'Status',
  branchId: 'Branch',
  roleCodes: 'Roles',
  code: 'Code',
  name: 'Name',
  description: 'Description',
  permissions: 'Permissions',
  isActive: 'Active',
  parentBranchId: 'Parent branch',
  addressLine1: 'Address line 1',
  addressLine2: 'Address line 2',
  city: 'City',
  province: 'Province',
  postalCode: 'Postal code',
  countryCode: 'Country',
  productId: 'Product',
  riskGrade: 'Risk grade',
  minAmount: 'Minimum amount',
  maxAmount: 'Maximum amount',
  currency: 'Currency',
  requiredRoleCode: 'Approving role',
  stepNumber: 'Step',
  requiredApprovals: 'Approvals required',
  allowsSelfApproval: 'Allows self-approval',
  escalationHours: 'Escalates after (hours)',
  escalationRoleCode: 'Escalates to',
  channel: 'Channel',
  locale: 'Locale',
  subject: 'Subject',
  body: 'Body',
  variables: 'Variables',
};

export function fieldLabel(field: string): string {
  return (
    FIELD_LABELS[field] ??
    // Falls back to splitting the camelCase rather than showing the raw column,
    // so a field added to the whitelist without a label here still reads.
    field.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())
  );
}

/**
 * Renders a stored value for display.
 *
 * `resolve` turns an id into a name where the caller can — a branch id means
 * nothing to the person approving the change, and "detached from Head Office"
 * is the whole content of that diff line.
 */
export function fieldValue(
  value: unknown,
  resolve?: (id: string) => string | undefined,
): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';

  if (Array.isArray(value)) {
    if (value.length === 0) return 'None';
    return value.map((entry) => fieldValue(entry, resolve)).join(', ');
  }

  if (typeof value === 'string') {
    // Ids are uuidv7 and unreadable; a name is the point of showing them.
    const resolved = resolve?.(value);
    if (resolved) return resolved;
    return value;
  }

  return String(value);
}

/** Long text — a template body — gets its own treatment rather than one line. */
export function isLongText(value: unknown): boolean {
  return typeof value === 'string' && (value.length > 80 || value.includes('\n'));
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-PH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-PH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
