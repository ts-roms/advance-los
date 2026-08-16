'use client';

import * as React from 'react';
import {
  useAdminLookups,
  useAdminRoles,
  useAdminStaff,
  useAdminStaffMember,
} from '@los/api-client';
import { STAFF_STATUS_PRESENTATION, StaffStatus, AdminChangeEntity, AdminChangeOperation } from '@los/shared';
import type { StaffRowResponse } from '@los/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  FieldValue,
  FormField,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
} from '@los/ui';
import { UserPlus, Users } from 'lucide-react';
import { AdminPageHeader } from '../_components/page-header';
import { ProposeChange } from '../_components/propose-change';
import { RequiresPermission, usePermissions } from '../_components/no-access';
import { formatDateTime } from '../_lib/format';

const STATUS_FILTER = [
  { value: '', label: 'Any status' },
  ...Object.entries(STAFF_STATUS_PRESENTATION).map(([value, presentation]) => ({
    value,
    label: presentation.label,
  })),
];

/** Statuses an administrator may set. INVITED is where the sign-in flow starts. */
const ASSIGNABLE_STATUS = [
  { value: StaffStatus.ACTIVE, label: 'Active' },
  { value: StaffStatus.SUSPENDED, label: 'Suspended' },
  { value: StaffStatus.DISABLED, label: 'Disabled' },
];

export default function StaffPage() {
  return (
    <RequiresPermission subject="the staff directory" anyOf={['user.read']}>
      <StaffDirectory />
    </RequiresPermission>
  );
}

function StaffDirectory() {
  const permissions = usePermissions();
  const canManage = permissions.includes('user.manage');

  const [query, setQuery] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [editing, setEditing] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);

  const staff = useAdminStaff({ q: query || undefined, status: status || undefined });

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Staff"
        description="Who can sign in, which branch they belong to, and what they may do. Every change here needs a second person before it takes effect."
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setCreating((open) => !open);
                setEditing(null);
              }}
            >
              <UserPlus className="size-4" />
              Add someone
            </Button>
          ) : null
        }
      />

      {creating ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              A new staff account
            </CardTitle>
          </CardHeader>
          <CardContent>
            <StaffForm
              operation={AdminChangeOperation.CREATE}
              onDone={() => setCreating(false)}
              onCancel={() => setCreating(false)}
            />
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Search</span>
          <Input
            className="w-64"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Name, email or employee number"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Status</span>
          <Select
            className="w-44"
            options={STATUS_FILTER}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          />
        </label>
      </div>

      {staff.isError ? (
        <Alert intent="danger" title="Could not load the directory">
          {staff.error.message}
        </Alert>
      ) : null}

      <Card>
        <CardContent className="p-0">
          {staff.isPending ? (
            <TableSkeleton rows={6} columns={5} />
          ) : staff.data && staff.data.items.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Nobody matches"
              description="No staff accounts match this search."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Employee no.</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead>Roles</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.data?.items.map((person) => (
                  <React.Fragment key={person.id}>
                    <TableRow interactive>
                      <TableCell className="font-medium">
                        {person.fullName}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {person.email}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {person.employeeNo}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {person.branchName ?? 'Head office'}
                      </TableCell>
                      <TableCell>
                        <span className="flex flex-wrap gap-1">
                          {person.roleNames.map((role) => (
                            <Badge key={role} intent="neutral">
                              {role}
                            </Badge>
                          ))}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge intent={STAFF_STATUS_PRESENTATION[person.status].intent}>
                          {STAFF_STATUS_PRESENTATION[person.status].label}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditing(editing === person.id ? null : person.id);
                            setCreating(false);
                          }}
                        >
                          {editing === person.id ? 'Close' : canManage ? 'Change' : 'View'}
                        </Button>
                      </TableCell>
                    </TableRow>

                    {editing === person.id ? (
                      <TableRow>
                        <TableCell colSpan={6} className="bg-muted/40 p-6">
                          <StaffDetailPanel person={person} canManage={canManage} onDone={() => setEditing(null)} />
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </React.Fragment>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StaffDetailPanel({
  person,
  canManage,
  onDone,
}: {
  person: StaffRowResponse;
  canManage: boolean;
  onDone: () => void;
}) {
  const detail = useAdminStaffMember(person.id);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <FieldValue label="Last signed in">
          {formatDateTime(detail.data?.lastLoginAt ?? null)}
        </FieldValue>
        <FieldValue label="Multi-factor">
          {detail.data?.mfaEnrolled ? 'Enrolled' : 'Not enrolled'}
        </FieldValue>
        <FieldValue label="Local password" hint="Development and break-glass only.">
          {detail.data?.hasLocalPassword ? 'Set' : 'None'}
        </FieldValue>
        <FieldValue label="Locked until">
          {formatDateTime(detail.data?.lockedUntil ?? null)}
        </FieldValue>
      </div>

      <div>
        <h3 className="text-sm font-medium">What these roles add up to</h3>
        <p className="mb-2 text-xs text-muted-foreground">
          The permissions this person actually holds, derived from their roles.
        </p>
        <div className="flex flex-wrap gap-1">
          {(detail.data?.effectivePermissions ?? []).map((permission) => (
            <Badge key={permission} intent="neutral" className="font-mono text-[0.6875rem]">
              {permission}
            </Badge>
          ))}
          {detail.data && detail.data.effectivePermissions.length === 0 ? (
            <p className="text-sm text-muted-foreground">None — this account can do nothing.</p>
          ) : null}
        </div>
      </div>

      {canManage ? (
        <div className="border-t border-border pt-6">
          <h3 className="mb-4 text-sm font-medium">Propose a change</h3>
          <StaffForm
            operation={AdminChangeOperation.UPDATE}
            targetId={person.id}
            initial={person}
            onDone={onDone}
            onCancel={onDone}
          />
        </div>
      ) : null}
    </div>
  );
}

function StaffForm({
  operation,
  targetId,
  initial,
  onDone,
  onCancel,
}: {
  operation: AdminChangeOperation;
  targetId?: string;
  initial?: StaffRowResponse;
  onDone: () => void;
  onCancel: () => void;
}) {
  const lookups = useAdminLookups();
  const roles = useAdminRoles();

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [employeeNo, setEmployeeNo] = React.useState('');
  const [email, setEmail] = React.useState(initial?.email ?? '');
  const [firstName, setFirstName] = React.useState(initial?.firstName ?? '');
  const [lastName, setLastName] = React.useState(initial?.lastName ?? '');
  const [status, setStatus] = React.useState<string>(initial?.status ?? StaffStatus.ACTIVE);
  const [branchId, setBranchId] = React.useState(initial?.branchId ?? '');
  const [roleCodes, setRoleCodes] = React.useState<string[]>(initial?.roleCodes ?? []);

  const creating = operation === AdminChangeOperation.CREATE;

  const branchOptions = [
    { value: '', label: 'Head office (no branch)' },
    ...(lookups.data?.branches ?? []).map((branch) => ({
      value: branch.id,
      label: `${branch.name} (${branch.code})`,
    })),
  ];

  const values: Record<string, unknown> = {
    ...(creating ? { employeeNo } : {}),
    email,
    firstName,
    lastName,
    ...(creating ? {} : { status }),
    branchId: branchId || null,
    roleCodes,
  };

  return (
    <ProposeChange
      entity={AdminChangeEntity.STAFF_USER}
      operation={operation}
      targetId={targetId}
      values={values}
      onFieldErrors={setErrors}
      onDone={onDone}
      onCancel={onCancel}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {creating ? (
          <FormField label="Employee number" htmlFor="staff-employee-no" required error={errors['employeeNo']}>
            <Input value={employeeNo} onChange={(event) => setEmployeeNo(event.target.value)} placeholder="EMP-0012" />
          </FormField>
        ) : null}

        <FormField label="Email" htmlFor="staff-email" required error={errors['email']}>
          <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </FormField>

        <FormField label="First name" htmlFor="staff-first-name" required error={errors['firstName']}>
          <Input value={firstName} onChange={(event) => setFirstName(event.target.value)} />
        </FormField>

        <FormField label="Last name" htmlFor="staff-last-name" required error={errors['lastName']}>
          <Input value={lastName} onChange={(event) => setLastName(event.target.value)} />
        </FormField>

        {!creating ? (
          <FormField
            label="Status"
            htmlFor="staff-status"
            required
            error={errors['status']}
            description="Suspended blocks sign-in and is reversible. Disabled is for someone who has left."
          >
            <Select
              options={ASSIGNABLE_STATUS}
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            />
          </FormField>
        ) : null}

        <FormField label="Branch" htmlFor="staff-branch" error={errors['branchId']}>
          <Select
            options={branchOptions}
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
          />
        </FormField>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Roles</legend>
        <p className="text-xs text-muted-foreground">
          An account needs at least one. Permissions come from roles, never directly.
        </p>
        {errors['roleCodes'] ? (
          <p className="text-xs text-danger-text" role="alert">
            {errors['roleCodes']}
          </p>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(roles.data?.items ?? []).map((role) => (
            <label key={role.code} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 rounded border-input"
                checked={roleCodes.includes(role.code)}
                onChange={(event) =>
                  setRoleCodes((current) =>
                    event.target.checked
                      ? [...current, role.code]
                      : current.filter((code) => code !== role.code),
                  )
                }
              />
              <span>
                {role.name}
                <span className="block text-xs text-muted-foreground">{role.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {creating ? (
        <Alert intent="info" title="No password is set here">
          The account is created as invited and gains credentials through the sign-in flow. An
          administrator who could set someone else&apos;s password could sign in as them, and every
          act after that would be attributed to the wrong person.
        </Alert>
      ) : null}
    </ProposeChange>
  );
}
