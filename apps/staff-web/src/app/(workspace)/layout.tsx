'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession, useSignOut } from '@los/api-client';
import { Button, Skeleton } from '@los/ui';
import {
  Banknote,
  Building2,
  ClipboardCheck,
  Inbox,
  KeyRound,
  LogOut,
  Menu,
  Package,
  PhoneCall,
  Plus,
  ScrollText,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { landingRouteFor } from '../landing';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Hidden entirely unless the session holds one of these. */
  permissions: string[];
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

/**
 * The navigation, grouped.
 *
 * A horizontal bar carried five destinations comfortably. Administration adds
 * six more, and a top bar with eleven tabs stops being navigation and becomes a
 * list you read left to right looking for the one you want. Grouping also says
 * something true about the product: originating and servicing loans is a
 * different job from configuring the platform they run on, and most people do
 * exactly one of the two.
 *
 * Every item lists the permissions that reveal it, and an item nobody in the
 * session can use is not rendered — an empty group disappears with it. That is a
 * convenience rather than a control: the API authorises every request
 * independently, and a hidden link protects nothing.
 */
const NAV: NavGroup[] = [
  {
    label: 'Lending',
    items: [
      { href: '/queue', label: 'Work queue', icon: Inbox, permissions: ['application.read'] },
      { href: '/loans', label: 'Loans', icon: Banknote, permissions: ['loan.read'] },
      { href: '/collections', label: 'Collections', icon: PhoneCall, permissions: ['collection.read'] },
      {
        href: '/applications/new',
        label: 'New application',
        icon: Plus,
        permissions: ['application.create'],
      },
    ],
  },
  {
    label: 'Administration',
    items: [
      { href: '/admin/staff', label: 'Staff', icon: Users, permissions: ['user.read'] },
      { href: '/admin/roles', label: 'Roles', icon: KeyRound, permissions: ['role.manage', 'user.read'] },
      { href: '/admin/branches', label: 'Branches', icon: Building2, permissions: ['branch.manage', 'user.read'] },
      {
        href: '/admin/authority',
        label: 'Approval authority',
        icon: ShieldCheck,
        permissions: ['approval_matrix.manage', 'approval.read'],
      },
      { href: '/admin/products', label: 'Products', icon: Package, permissions: ['product.read'] },
      {
        href: '/admin/templates',
        label: 'Templates',
        icon: ScrollText,
        permissions: ['notification_template.manage'],
      },
    ],
  },
  {
    label: 'Oversight',
    items: [
      {
        href: '/admin/changes',
        label: 'Change requests',
        icon: ClipboardCheck,
        permissions: [
          'admin_change.approve',
          'user.manage',
          'role.manage',
          'branch.manage',
          'approval_matrix.manage',
          'notification_template.manage',
        ],
      },
      { href: '/admin/audit', label: 'Audit log', icon: ScrollText, permissions: ['audit.read'] },
    ],
  },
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

  const [drawerOpen, setDrawerOpen] = React.useState(false);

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

  // Navigating on a phone should close the drawer. Without this it stays open
  // over the page that was just opened.
  React.useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  if (session.isPending) {
    return (
      <div className="flex min-h-dvh">
        <div className="hidden w-64 border-r border-border bg-card lg:block" />
        <div className="flex-1 px-6 py-8">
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

  const groups = NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      item.permissions.some((permission) => permissions.includes(permission)),
    ),
  })).filter((group) => group.items.length > 0);

  const sidebar = (
    <SidebarContent
      groups={groups}
      pathname={pathname}
      roles={session.data?.roles ?? []}
      signingOut={signOut.isPending}
      onSignOut={() =>
        signOut.mutate(undefined, { onSuccess: () => router.push('/sign-in') })
      }
    />
  );

  return (
    <div className="flex min-h-dvh bg-background">
      {/* Permanent on a desktop, where the horizontal room is free anyway. */}
      <aside className="hidden w-64 shrink-0 border-r border-border bg-card lg:flex lg:flex-col">
        {sidebar}
      </aside>

      {/* Below lg the sidebar would eat most of the width, so it becomes a
          drawer behind a scrim. */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-foreground/40"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col border-r border-border bg-card shadow-lg">
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border bg-card px-4 lg:hidden">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
          <span className="text-sm font-semibold tracking-tight">
            Advance <span className="text-muted-foreground">LOS</span>
          </span>
        </header>

        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}

function SidebarContent({
  groups,
  pathname,
  roles,
  signingOut,
  onSignOut,
}: {
  groups: NavGroup[];
  pathname: string;
  roles: string[];
  signingOut: boolean;
  onSignOut: () => void;
}) {
  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
        <Link href="/" className="text-sm font-semibold tracking-tight">
          Advance <span className="text-muted-foreground">LOS</span>
        </Link>
      </div>

      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-4">
        {groups.map((group) => (
          <div key={group.label} className="mb-6 last:mb-0">
            <h2 className="px-3 pb-2 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">
              {group.label}
            </h2>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      // `aria-current` rather than styling alone: a screen
                      // reader user cannot see which item is highlighted.
                      aria-current={active ? 'page' : undefined}
                      className={[
                        'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                        active
                          ? 'bg-primary-subtle font-medium text-primary'
                          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                      ].join(' ')}
                    >
                      <item.icon className="size-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-border p-3">
        <p className="truncate px-3 pb-2 text-xs text-muted-foreground" title={roles.join(', ')}>
          {roles.join(', ')}
        </p>
        <Button variant="ghost" size="sm" className="w-full justify-start" loading={signingOut} onClick={onSignOut}>
          <LogOut className="size-4" />
          Sign out
        </Button>
      </div>
    </>
  );
}
