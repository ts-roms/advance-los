'use client';

import { useSession } from '@los/api-client';
import { Alert, Skeleton } from '@los/ui';

/**
 * Guards a screen on the permissions it needs.
 *
 * A convenience, not a control — the API authorises every request on its own,
 * and this only avoids rendering a page that would fill with 403s. What it adds
 * is an explanation: "your role does not include this" is actionable, and a
 * screen of failed requests is not.
 */
export function RequiresPermission({
  anyOf,
  subject,
  children,
}: {
  anyOf: string[];
  /** Named in the refusal, e.g. "the staff directory". */
  subject: string;
  children: React.ReactNode;
}) {
  const session = useSession();

  if (session.isPending) {
    return <Skeleton className="h-64 w-full" />;
  }

  const permissions = session.data?.permissions ?? [];

  if (!anyOf.some((permission) => permissions.includes(permission))) {
    return (
      <Alert intent="warning" title={`No access to ${subject}`}>
        Your role does not include permission to view this.
      </Alert>
    );
  }

  return <>{children}</>;
}

/** Whether the session holds a permission, for showing or hiding an action. */
export function usePermissions(): string[] {
  const session = useSession();
  return session.data?.permissions ?? [];
}
