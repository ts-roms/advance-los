'use client';

import * as React from 'react';
import { useAdminBranches } from '@los/api-client';
import type { BranchRowResponse } from '@los/api-client';
import { AdminChangeEntity, AdminChangeOperation } from '@los/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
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
import { Plus } from 'lucide-react';
import { AdminPageHeader } from '../_components/page-header';
import { ProposeChange } from '../_components/propose-change';
import { RequiresPermission, usePermissions } from '../_components/no-access';

export default function BranchesPage() {
  return (
    <RequiresPermission subject="branches" anyOf={['branch.manage', 'user.read']}>
      <Branches />
    </RequiresPermission>
  );
}

function Branches() {
  const permissions = usePermissions();
  const canManage = permissions.includes('branch.manage');

  const branches = useAdminBranches();
  const [editing, setEditing] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Branches"
        description="The organisational hierarchy. Applications are routed and approval authority is scoped by branch, so a branch is never deleted — only deactivated, which keeps every record that points at it readable."
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setCreating((open) => !open);
                setEditing(null);
              }}
            >
              <Plus className="size-4" />
              New branch
            </Button>
          ) : null
        }
      />

      {creating ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              A new branch
            </CardTitle>
          </CardHeader>
          <CardContent>
            <BranchForm
              operation={AdminChangeOperation.CREATE}
              branches={branches.data?.items ?? []}
              onDone={() => setCreating(false)}
              onCancel={() => setCreating(false)}
            />
          </CardContent>
        </Card>
      ) : null}

      {branches.isError ? (
        <Alert intent="danger" title="Could not load branches">
          {branches.error.message}
        </Alert>
      ) : null}

      <Card>
        <CardContent className="p-0">
          {branches.isPending ? (
            <TableSkeleton rows={4} columns={6} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Reports to</TableHead>
                  <TableHead numeric>Staff</TableHead>
                  <TableHead numeric>Applications</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {branches.data?.items.map((branch) => (
                  <React.Fragment key={branch.id}>
                    <TableRow interactive>
                      <TableCell className="font-mono text-xs">{branch.code}</TableCell>
                      <TableCell className="font-medium">
                        {branch.name}
                        {branch.city ? (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {[branch.city, branch.province].filter(Boolean).join(', ')}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {branch.parentBranchName ?? '—'}
                      </TableCell>
                      <TableCell numeric className="text-muted-foreground">
                        {branch.staffCount}
                      </TableCell>
                      <TableCell numeric className="text-muted-foreground">
                        {branch.applicationCount}
                      </TableCell>
                      <TableCell>
                        <Badge intent={branch.isActive ? 'success' : 'neutral'}>
                          {branch.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {canManage ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditing(editing === branch.id ? null : branch.id);
                              setCreating(false);
                            }}
                          >
                            {editing === branch.id ? 'Close' : 'Change'}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>

                    {editing === branch.id ? (
                      <TableRow>
                        <TableCell colSpan={7} className="bg-muted/40 p-6">
                          <BranchForm
                            operation={AdminChangeOperation.UPDATE}
                            targetId={branch.id}
                            initial={branch}
                            branches={branches.data?.items ?? []}
                            onDone={() => setEditing(null)}
                            onCancel={() => setEditing(null)}
                          />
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

function BranchForm({
  operation,
  targetId,
  initial,
  branches,
  onDone,
  onCancel,
}: {
  operation: AdminChangeOperation;
  targetId?: string;
  initial?: BranchRowResponse;
  branches: BranchRowResponse[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState(initial?.name ?? '');
  const [isActive, setIsActive] = React.useState(initial?.isActive ?? true);
  const [parentBranchId, setParentBranchId] = React.useState(initial?.parentBranchId ?? '');
  const [addressLine1, setAddressLine1] = React.useState(initial?.addressLine1 ?? '');
  const [city, setCity] = React.useState(initial?.city ?? '');
  const [province, setProvince] = React.useState(initial?.province ?? '');
  const [postalCode, setPostalCode] = React.useState(initial?.postalCode ?? '');

  const creating = operation === AdminChangeOperation.CREATE;

  const parentOptions = [
    { value: '', label: 'Nothing — this is the top' },
    ...branches
      // A branch cannot be its own parent. Deeper cycles are refused by the API,
      // which can see the whole hierarchy; this only removes the obvious one.
      .filter((branch) => branch.id !== targetId)
      .map((branch) => ({ value: branch.id, label: `${branch.name} (${branch.code})` })),
  ];

  return (
    <ProposeChange
      entity={AdminChangeEntity.BRANCH}
      operation={operation}
      targetId={targetId}
      values={{
        ...(creating ? { code } : {}),
        name,
        isActive,
        parentBranchId: parentBranchId || null,
        addressLine1: addressLine1 || null,
        city: city || null,
        province: province || null,
        postalCode: postalCode || null,
        countryCode: initial?.countryCode ?? 'PH',
      }}
      onFieldErrors={setErrors}
      onDone={onDone}
      onCancel={onCancel}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {creating ? (
          <FormField label="Code" htmlFor="branch-code" required error={errors['code']}>
            <Input
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="CEB-02"
            />
          </FormField>
        ) : null}

        <FormField label="Name" htmlFor="branch-name" required error={errors['name']}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </FormField>

        <FormField
          label="Reports to"
          htmlFor="branch-parent"
          error={errors['parentBranchId']}
          description="Authority and roll-up reporting both walk this hierarchy."
        >
          <Select
            options={parentOptions}
            value={parentBranchId}
            onChange={(event) => setParentBranchId(event.target.value)}
          />
        </FormField>

        <FormField label="Address" htmlFor="branch-address" error={errors['addressLine1']}>
          <Input value={addressLine1} onChange={(event) => setAddressLine1(event.target.value)} />
        </FormField>

        <FormField label="City" htmlFor="branch-city" error={errors['city']}>
          <Input value={city} onChange={(event) => setCity(event.target.value)} />
        </FormField>

        <FormField label="Province" htmlFor="branch-province" error={errors['province']}>
          <Input value={province} onChange={(event) => setProvince(event.target.value)} />
        </FormField>

        <FormField label="Postal code" htmlFor="branch-postal" error={errors['postalCode']}>
          <Input value={postalCode} onChange={(event) => setPostalCode(event.target.value)} />
        </FormField>
      </div>

      {!creating ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 rounded border-input"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
          />
          Active — staff may be assigned here and applications routed to it
        </label>
      ) : null}

      {!isActive && initial && (initial.staffCount > 0 || initial.applicationCount > 0) ? (
        <Alert intent="warning" title="This branch is still in use">
          {initial.staffCount} staff and {initial.applicationCount} applications are attached to it.
          Deactivating leaves them where they are; it stops new work being routed here.
        </Alert>
      ) : null}
    </ProposeChange>
  );
}
