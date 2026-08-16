'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession, useSignOut } from '@los/api-client';
import { Button, Skeleton } from '@los/ui';
import { Banknote, Inbox, LogOut, Package, PhoneCall, Plus } from 'lucide-react';
import { landingRouteFor } from '../landing';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Hidden entirely when the session lacks this permission. */
  permission: string;
}

const NAV: NavItem[] = [
  { href: '/queue', label: 'Work queue', icon: Inbox, permission: 'application.read' },
  { href: '/loans', label: 'Loans', icon: Banknote, permission: 'loan.read' },
  { href: '/collections', label: 'Collections', icon: PhoneCall, permission: 'collection.read' },
  { href: '/applications/new', label: 'New application', icon: Plus, permission: 'application.create' },
  // Administration is a set of screens for a staff *role*, not a separate
  // application. It was one until the duplicate sign-in page and the session
  // cookie shared across ports made the split more trouble than it was worth.
  { href: '/admin/products', label: 'Products', icon: Package, permission: 'product.read' },
];

/**
 * The authenticated workspace shell.
 *
 * Route-group layout rather than a wrapper component, so every screen inside
 * gets the guard without having to remember it. The guard is a *convenience*,
 * not the security boundary — the API authorises every request independently,
 * and a client-side redirect protects nothing. What it buys is not rendering a
 * screen that would only fill with 401s.
 */
export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const session = useSession();
  const signOut = useSignOut();

  const authenticated = session.data?.authenticated === true;

  const permissions = React.useMemo(
    () => session.data?.permissions ?? [],
    [session.data?.permissions],
  );

  React.useEffect(() => {
    // Only redirects once the answer is known. Redirecting while the session
    // query is still in flight bounces a signed-in user to the sign-in screen
    // on every hard refresh.
    if (session.isSuccess && !authenticated) {
      router.replace('/sign-in');
      return;
    }

    // The root route redirects here before the session is known, so a user who
    // cannot read applications is sent on to whatever they *can* see. Doing it
    // here rather than in the root page is the only option: that page is a
    // server component and has no session to consult.
    if (authenticated && pathname === '/queue' && !permissions.includes('application.read')) {
      router.replace(landingRouteFor(permissions));
    }
  }, [session.isSuccess, authenticated, pathname, permissions, router]);

  if (session.isPending) {
    return (
      <div className="flex min-h-dvh flex-col">
        <div className="h-14 border-b border-border" />
        <div className="mx-auto w-full max-w-7xl px-4 py-8">
          <Skeleton className="h-8 w-64" />
        </div>
      </div>
    );
  }

  if (!authenticated) {
    // The effect above is already redirecting; rendering the workspace in the
    // meantime would flash another user's shell.
    return null;
  }

  const visible = NAV.filter((item) => permissions.includes(item.permission));

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-card">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-6 px-4">
          <Link href="/queue" className="text-sm font-semibold tracking-tight">
            Advance <span className="text-muted-foreground">LOS</span>
          </Link>

          <nav aria-label="Primary" className="flex flex-1 items-center gap-1">
            {visible.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  // `aria-current` rather than styling alone: a screen reader
                  // user cannot see which tab is highlighted.
                  aria-current={active ? 'page' : undefined}
                  className={[
                    'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    active
                      ? 'bg-accent font-medium text-accent-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                  ].join(' ')}
                >
                  <item.icon className="size-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {session.data?.roles?.join(', ')}
            </span>
            <Button
              variant="ghost"
              size="sm"
              loading={signOut.isPending}
              onClick={() => signOut.mutate(undefined, { onSuccess: () => router.push('/sign-in') })}
            >
              <LogOut className="size-4" />
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">
        {children}
      </main>
    </div>
  );
}
