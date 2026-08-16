'use client';

import * as React from 'react';
import Link from 'next/link';
import { useAdminProducts, useDraftVersion, useSession } from '@los/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  MoneyDisplay,
  PercentageDisplay,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@los/ui';
import type { CurrencyCode } from '@los/shared';
import { Plus } from 'lucide-react';

/** Version status maps onto the badge palette; only one is actually in force. */
function statusIntent(status: string, isInForce: boolean) {
  if (isInForce) return 'success' as const;
  if (status === 'DRAFT') return 'neutral' as const;
  if (status === 'PENDING_APPROVAL') return 'pending' as const;
  return 'neutral' as const;
}

export default function ProductsPage() {
  const session = useSession();
  const products = useAdminProducts();
  const permissions = session.data?.permissions ?? [];

  if (!permissions.includes('product.read')) {
    return (
      <Alert intent="warning" title="No access to the product catalogue">
        Your role does not include permission to read product configuration.
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Products</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          A version in force is never edited — a change is a new version, drafted here and put
          into force by someone else.
        </p>
      </div>

      {products.isError ? (
        <Alert intent="danger" title="Could not load the catalogue">
          {products.error.message}
        </Alert>
      ) : null}

      {products.isPending ? <Skeleton className="h-64 w-full" /> : null}

      {products.data?.items.map((product) => (
        <ProductCard key={product.id} product={product} canDraft={permissions.includes('product.create')} />
      ))}
    </div>
  );
}

function ProductCard({
  product,
  canDraft,
}: {
  product: NonNullable<ReturnType<typeof useAdminProducts>['data']>['items'][number];
  canDraft: boolean;
}) {
  const draft = useDraftVersion(product.code);
  const inForce = product.versions.find((version) => version.isInForce);
  // At most one open version at a time — the API refuses a second draft, so
  // offering the button would only produce a 409.
  const hasOpenVersion = product.versions.some(
    (version) => version.status === 'DRAFT' || version.status === 'PENDING_APPROVAL',
  );

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div>
          <CardTitle as="h2" className="text-base">
            {product.name}{' '}
            <span className="font-mono text-xs font-normal text-muted-foreground">
              {product.code}
            </span>
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {inForce ? (
              <>
                In force at <PercentageDisplay value={inForce.baseAnnualRate} /> ·{' '}
                <MoneyDisplay
                  value={{ amount: inForce.minAmount, currency: 'PHP' as CurrencyCode }}
                  display="none"
                />
                {' – '}
                <MoneyDisplay
                  value={{ amount: inForce.maxAmount, currency: 'PHP' as CurrencyCode }}
                  display="none"
                />
              </>
            ) : (
              'No version in force — not accepting applications.'
            )}
          </p>
        </div>

        {canDraft ? (
          <Button
            variant="outline"
            size="sm"
            loading={draft.isPending}
            disabled={hasOpenVersion}
            onClick={() => draft.mutate()}
          >
            <Plus className="size-4" />
            {hasOpenVersion ? 'Version open' : 'Draft new version'}
          </Button>
        ) : null}
      </CardHeader>

      <CardContent className="p-0">
        {draft.isError ? (
          <Alert intent="danger" title="Could not draft a version" className="mx-6 mb-4">
            {draft.error.message}
          </Alert>
        ) : null}

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead numeric>Version</TableHead>
              <TableHead>Status</TableHead>
              <TableHead numeric>Rate</TableHead>
              <TableHead>Effective</TableHead>
              <TableHead>Change</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {product.versions.map((version) => (
              <TableRow key={version.id} interactive>
                <TableCell numeric className="font-medium">
                  <Link
                    href={`/admin/products/versions/${version.id}`}
                    className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    v{version.versionNumber}
                  </Link>
                </TableCell>
                <TableCell>
                  <Badge intent={statusIntent(version.status, version.isInForce)}>
                    {version.isInForce
                      ? 'in force'
                      : version.status.toLowerCase().replace(/_/g, ' ')}
                  </Badge>
                </TableCell>
                <TableCell numeric>
                  <PercentageDisplay value={version.baseAnnualRate} />
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDate(version.effectiveFrom)}
                  {version.effectiveTo ? ` – ${formatDate(version.effectiveTo)}` : ''}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {version.changeReason ?? '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-PH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
