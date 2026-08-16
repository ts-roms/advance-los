'use client';

import * as React from 'react';
import { useAdminRoles, usePermissionCatalogue } from '@los/api-client';
import type { RoleRowResponse } from '@los/api-client';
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
  Skeleton,
} from '@los/ui';
import { AlertTriangle, Plus } from 'lucide-react';
import { AdminPageHeader } from '../_components/page-header';
import { ProposeChange } from '../_components/propose-change';
import { RequiresPermission, usePermissions } from '../_components/no-access';

export default function RolesPage() {
  return (
    <RequiresPermission subject="roles" anyOf={['role.manage', 'user.read']}>
      <Roles />
    </RequiresPermission>
  );
}

function Roles() {
  const permissions = usePermissions();
  const canManage = permissions.includes('role.manage');

  const roles = useAdminRoles();
  const [editing, setEditing] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Roles"
        description="Permissions are granted to roles, never to people. Changing a grant set changes what everyone holding that role can do, so it goes through approval like everything else."
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setCreating((open) => !open);
                setEditing(null);
              }}
            >
              <Plus className="size-4" />
              New role
            </Button>
          ) : null
        }
      />

      {creating ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              A new role
            </CardTitle>
          </CardHeader>
          <CardContent>
            <RoleForm
              operation={AdminChangeOperation.CREATE}
              onDone={() => setCreating(false)}
              onCancel={() => setCreating(false)}
            />
          </CardContent>
        </Card>
      ) : null}

      {roles.isError ? (
        <Alert intent="danger" title="Could not load roles">
          {roles.error.message}
        </Alert>
      ) : null}

      {roles.isPending ? <Skeleton className="h-64 w-full" /> : null}

      <div className="flex flex-col gap-4">
        {roles.data?.items.map((role) => (
          <Card key={role.id}>
            <CardHeader className="flex-row items-start justify-between gap-4">
              <div className="min-w-0">
                <CardTitle as="h2" className="text-base">
                  {role.name}{' '}
                  <span className="font-mono text-xs font-normal text-muted-foreground">
                    {role.code}
                  </span>
                  {role.isSystem ? (
                    <Badge intent="neutral" className="ml-2">
                      built in
                    </Badge>
                  ) : null}
                  {role.divergedFromDefault ? (
                    <Badge intent="info" className="ml-2">
                      edited
                    </Badge>
                  ) : null}
                </CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">{role.description}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {role.permissions.length} permissions · held by {role.assignedCount}{' '}
                  {role.assignedCount === 1 ? 'person' : 'people'}
                </p>
              </div>

              {canManage ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditing(editing === role.id ? null : role.id);
                    setCreating(false);
                  }}
                >
                  {editing === role.id ? 'Close' : 'Change permissions'}
                </Button>
              ) : null}
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              {role.warnings.length > 0 ? (
                <Alert intent="warning" title="Segregation of duties" icon={AlertTriangle}>
                  <ul className="list-inside list-disc space-y-1">
                    {role.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </Alert>
              ) : null}

              {editing === role.id ? (
                <RoleForm
                  operation={AdminChangeOperation.UPDATE}
                  targetId={role.id}
                  initial={role}
                  onDone={() => setEditing(null)}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <div className="flex flex-wrap gap-1">
                  {role.permissions.map((permission) => (
                    <Badge key={permission} intent="neutral" className="font-mono text-[0.6875rem]">
                      {permission}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function RoleForm({
  operation,
  targetId,
  initial,
  onDone,
  onCancel,
}: {
  operation: AdminChangeOperation;
  targetId?: string;
  initial?: RoleRowResponse;
  onDone: () => void;
  onCancel: () => void;
}) {
  const catalogue = usePermissionCatalogue();

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState(initial?.name ?? '');
  const [description, setDescription] = React.useState(initial?.description ?? '');
  const [granted, setGranted] = React.useState<string[]>(initial?.permissions ?? []);

  const creating = operation === AdminChangeOperation.CREATE;

  function toggle(permission: string, on: boolean) {
    setGranted((current) =>
      on ? [...current, permission] : current.filter((code) => code !== permission),
    );
  }

  function toggleGroup(codes: string[], on: boolean) {
    setGranted((current) =>
      on
        ? [...new Set([...current, ...codes])]
        : current.filter((permission) => !codes.includes(permission)),
    );
  }

  return (
    <ProposeChange
      entity={AdminChangeEntity.ROLE}
      operation={operation}
      targetId={targetId}
      values={{
        ...(creating ? { code } : {}),
        name,
        description: description || null,
        permissions: granted,
      }}
      onFieldErrors={setErrors}
      onDone={onDone}
      onCancel={onCancel}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {creating ? (
          <FormField
            label="Code"
            htmlFor="role-code"
            required
            error={errors['code']}
            description="Capitals, digits and underscores. Referenced by the approval matrix."
          >
            <Input
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="BRANCH_AUDITOR"
            />
          </FormField>
        ) : null}

        <FormField label="Name" htmlFor="role-name" required error={errors['name']}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </FormField>

        <FormField label="Description" htmlFor="role-description" error={errors['description']}>
          <Input value={description} onChange={(event) => setDescription(event.target.value)} />
        </FormField>
      </div>

      {errors['permissions'] ? (
        <Alert intent="danger" title="Those permissions are not valid">
          {errors['permissions']}
        </Alert>
      ) : null}

      {catalogue.isPending ? <Skeleton className="h-64 w-full" /> : null}

      <div className="flex flex-col gap-4">
        {catalogue.data?.groups.map((group) => {
          const codes = group.permissions.map((permission) => permission.code);
          const all = codes.every((permission) => granted.includes(permission));

          return (
            <fieldset key={group.resource} className="rounded-md border border-border p-4">
              <legend className="flex items-center gap-3 px-1 text-sm font-medium capitalize">
                {group.resource.replace(/_/g, ' ')}
                <button
                  type="button"
                  className="text-xs font-normal text-primary underline-offset-4 hover:underline"
                  onClick={() => toggleGroup(codes, !all)}
                >
                  {all ? 'clear' : 'select all'}
                </button>
              </legend>

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {group.permissions.map((permission) => (
                  <label key={permission.code} className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 rounded border-input"
                      checked={granted.includes(permission.code)}
                      onChange={(event) => toggle(permission.code, event.target.checked)}
                    />
                    <span className="min-w-0">
                      <span className="font-mono text-xs">{permission.action}</span>
                      {permission.highRisk ? (
                        <Badge intent="pending" className="ml-1.5">
                          high risk
                        </Badge>
                      ) : null}
                      {/* A permission the guards use but the database has never
                          been told about would otherwise be invisible until a
                          grant silently failed. */}
                      {!permission.seeded ? (
                        <Badge intent="danger" className="ml-1.5">
                          not seeded
                        </Badge>
                      ) : null}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>
    </ProposeChange>
  );
}
