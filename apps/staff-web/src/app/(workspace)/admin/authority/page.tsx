'use client';

import * as React from 'react';
import { useAdminAuthority, useAdminLookups } from '@los/api-client';
import type { AuthorityRowResponse } from '@los/api-client';
import { AdminChangeEntity, AdminChangeOperation } from '@los/shared';
import type { CurrencyCode } from '@los/shared';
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
  MoneyDisplay,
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

export default function AuthorityPage() {
  return (
    <RequiresPermission subject="approval authority" anyOf={['approval_matrix.manage', 'approval.read']}>
      <Authority />
    </RequiresPermission>
  );
}

function Authority() {
  const permissions = usePermissions();
  const canManage = permissions.includes('approval_matrix.manage');

  const tiers = useAdminAuthority();
  const [editing, setEditing] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Approval authority"
        description="Who may approve what, resolved by finding the narrowest row matching an application's amount, product, risk grade and branch. These are the ceilings every credit decision is checked against."
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setCreating((open) => !open);
                setEditing(null);
              }}
            >
              <Plus className="size-4" />
              New tier
            </Button>
          ) : null
        }
      />

      {creating ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              A new authority tier
            </CardTitle>
          </CardHeader>
          <CardContent>
            <AuthorityForm
              operation={AdminChangeOperation.CREATE}
              onDone={() => setCreating(false)}
              onCancel={() => setCreating(false)}
            />
          </CardContent>
        </Card>
      ) : null}

      {tiers.isError ? (
        <Alert intent="danger" title="Could not load the authority matrix">
          {tiers.error.message}
        </Alert>
      ) : null}

      <Card>
        <CardContent className="p-0">
          {tiers.isPending ? (
            <TableSkeleton rows={4} columns={6} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead numeric>Step</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead>Amount band</TableHead>
                  <TableHead>Approving role</TableHead>
                  <TableHead>Scope</TableHead>
                  <TableHead numeric>Approvals</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {tiers.data?.items.map((tier) => (
                  <React.Fragment key={tier.id}>
                    <TableRow interactive>
                      <TableCell numeric>{tier.stepNumber}</TableCell>
                      <TableCell className="font-medium">
                        {tier.name}
                        <span className="block font-mono text-xs font-normal text-muted-foreground">
                          {tier.code}
                        </span>
                      </TableCell>
                      <TableCell>
                        <MoneyDisplay
                          value={{ amount: tier.minAmount, currency: tier.currency as CurrencyCode }}
                          display="none"
                        />
                        {' – '}
                        {tier.maxAmount === null ? (
                          <span className="text-muted-foreground">no ceiling</span>
                        ) : (
                          <MoneyDisplay
                            value={{ amount: tier.maxAmount, currency: tier.currency as CurrencyCode }}
                            display="none"
                          />
                        )}
                      </TableCell>
                      <TableCell>{tier.requiredRoleCode}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {[tier.productName, tier.branchName, tier.riskGrade]
                          .filter(Boolean)
                          .join(' · ') || 'Everything'}
                      </TableCell>
                      <TableCell numeric>
                        {tier.requiredApprovals}
                        {tier.allowsSelfApproval ? (
                          <Badge intent="pending" className="ml-2">
                            self
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge intent={tier.isActive ? 'success' : 'neutral'}>
                          {tier.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {canManage ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditing(editing === tier.id ? null : tier.id);
                              setCreating(false);
                            }}
                          >
                            {editing === tier.id ? 'Close' : 'Change'}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>

                    {editing === tier.id ? (
                      <TableRow>
                        <TableCell colSpan={8} className="bg-muted/40 p-6">
                          <AuthorityForm
                            operation={AdminChangeOperation.UPDATE}
                            targetId={tier.id}
                            initial={tier}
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

function AuthorityForm({
  operation,
  targetId,
  initial,
  onDone,
  onCancel,
}: {
  operation: AdminChangeOperation;
  targetId?: string;
  initial?: AuthorityRowResponse;
  onDone: () => void;
  onCancel: () => void;
}) {
  const lookups = useAdminLookups();

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState(initial?.name ?? '');
  const [minAmount, setMinAmount] = React.useState(initial?.minAmount ?? '0');
  const [maxAmount, setMaxAmount] = React.useState(initial?.maxAmount ?? '');
  const [requiredRoleCode, setRequiredRoleCode] = React.useState(initial?.requiredRoleCode ?? '');
  const [stepNumber, setStepNumber] = React.useState(String(initial?.stepNumber ?? 1));
  const [requiredApprovals, setRequiredApprovals] = React.useState(
    String(initial?.requiredApprovals ?? 1),
  );
  const [allowsSelfApproval, setAllowsSelfApproval] = React.useState(
    initial?.allowsSelfApproval ?? false,
  );
  const [productId, setProductId] = React.useState(initial?.productId ?? '');
  const [branchId, setBranchId] = React.useState(initial?.branchId ?? '');
  const [isActive, setIsActive] = React.useState(initial?.isActive ?? true);

  const creating = operation === AdminChangeOperation.CREATE;

  const roleOptions = (lookups.data?.roles ?? []).map((role) => ({
    value: role.code,
    label: role.name,
  }));

  return (
    <ProposeChange
      entity={AdminChangeEntity.APPROVAL_MATRIX}
      operation={operation}
      targetId={targetId}
      values={{
        ...(creating ? { code } : {}),
        name,
        // Amounts stay strings the whole way. A JSON number would be parsed as a
        // double before anything could stop it, and this is an approval ceiling.
        minAmount,
        maxAmount: maxAmount === '' ? null : maxAmount,
        currency: initial?.currency ?? 'PHP',
        requiredRoleCode,
        stepNumber: Number(stepNumber),
        requiredApprovals: Number(requiredApprovals),
        allowsSelfApproval,
        productId: productId || null,
        branchId: branchId || null,
        riskGrade: initial?.riskGrade ?? null,
        escalationHours: initial?.escalationHours ?? null,
        escalationRoleCode: initial?.escalationRoleCode ?? null,
        isActive,
      }}
      onFieldErrors={setErrors}
      onDone={onDone}
      onCancel={onCancel}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {creating ? (
          <FormField label="Code" htmlFor="tier-code" required error={errors['code']}>
            <Input
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="TIER_4"
            />
          </FormField>
        ) : null}

        <FormField label="Name" htmlFor="tier-name" required error={errors['name']}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </FormField>

        <FormField label="Minimum amount" htmlFor="tier-min" required error={errors['minAmount']}>
          <Input
            inputMode="decimal"
            value={minAmount}
            onChange={(event) => setMinAmount(event.target.value)}
          />
        </FormField>

        <FormField
          label="Maximum amount"
          htmlFor="tier-max"
          error={errors['maxAmount']}
          description="Leave empty for the top tier, which has no ceiling."
        >
          <Input
            inputMode="decimal"
            value={maxAmount}
            onChange={(event) => setMaxAmount(event.target.value)}
          />
        </FormField>

        <FormField
          label="Approving role"
          htmlFor="tier-role"
          required
          error={errors['requiredRoleCode']}
        >
          <Select
            options={roleOptions}
            placeholder="Choose a role"
            value={requiredRoleCode}
            onChange={(event) => setRequiredRoleCode(event.target.value)}
          />
        </FormField>

        <FormField
          label="Step"
          htmlFor="tier-step"
          required
          error={errors['stepNumber']}
          description="1 is the first approver in the chain."
        >
          <Input
            type="number"
            min={1}
            max={10}
            value={stepNumber}
            onChange={(event) => setStepNumber(event.target.value)}
          />
        </FormField>

        <FormField
          label="Approvals required"
          htmlFor="tier-approvals"
          error={errors['requiredApprovals']}
          description="More than one makes this a committee."
        >
          <Input
            type="number"
            min={1}
            max={10}
            value={requiredApprovals}
            onChange={(event) => setRequiredApprovals(event.target.value)}
          />
        </FormField>

        <FormField
          label="Product"
          htmlFor="tier-product"
          error={errors['productId']}
          description="Leave unset to match every product."
        >
          <Select
            options={[
              { value: '', label: 'Every product' },
              ...(lookups.data?.products ?? []).map((product) => ({
                value: product.id,
                label: product.name,
              })),
            ]}
            value={productId}
            onChange={(event) => setProductId(event.target.value)}
          />
        </FormField>

        <FormField label="Branch" htmlFor="tier-branch" error={errors['branchId']}>
          <Select
            options={[
              { value: '', label: 'Every branch' },
              ...(lookups.data?.branches ?? []).map((branch) => ({
                value: branch.id,
                label: branch.name,
              })),
            ]}
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
          />
        </FormField>
      </div>

      <div className="flex flex-col gap-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 rounded border-input"
            checked={allowsSelfApproval}
            onChange={(event) => setAllowsSelfApproval(event.target.checked)}
          />
          Allow one person to satisfy more than one step
        </label>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 rounded border-input"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
          />
          Active
        </label>
      </div>

      {allowsSelfApproval && Number(requiredApprovals) > 1 ? (
        <Alert intent="danger" title="That is not a committee">
          Requiring {requiredApprovals} approvals while letting one person satisfy every step reads
          as a multi-person control on this screen and permits a single-person one in practice. The
          API will refuse this.
        </Alert>
      ) : null}

      {errors['allowsSelfApproval'] ? (
        <Alert intent="danger" title="Not valid">
          {errors['allowsSelfApproval']}
        </Alert>
      ) : null}
    </ProposeChange>
  );
}
