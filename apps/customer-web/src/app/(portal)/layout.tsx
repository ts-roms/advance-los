'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { usePortalSession, usePortalSignOut } from '@los/api-client';
import { Button, Skeleton } from '@los/ui';
import { Banknote, FileText, LogOut } from 'lucide-react';

const NAV = [
  { href: '/applications', label: 'Applications', icon: FileText },
  { href: '/loans', label: 'My loans', icon: Banknote },
];

/**
 * The signed-in borrower's shell.
 *
 * Navigation is not permission-filtered as it is in the staff portal, because a
 * borrower has no permissions — every screen here shows their own records and
 * nothing else, which the API enforces by taking the customer from the session.
 */
export default function PortalLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const session = usePortalSession();
  const signOut = usePortalSignOut();

  const authenticated = session.data?.authenticated === true;

  React.useEffect(() => {
    if (session.isSuccess && !authenticated) {
      router.replace('/sign-in');
    }
  }, [session.isSuccess, authenticated, router]);

  if (session.isPending) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-8">
        <Skeleton className="h-8 w-56" />
      </div>
    );
  }

  if (!authenticated) return null;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 w-full max-w-4xl items-center gap-4 px-4">
          <Link href="/applications" className="text-sm font-semibold tracking-tight">
            Advance
          </Link>

          <nav aria-label="Primary" className="flex flex-1 items-center gap-1">
            {NAV.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={[
                    'inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    active
                      ? 'bg-accent font-medium text-accent-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                  ].join(' ')}
                >
                  <item.icon className="size-4" />
                  <span className="hidden sm:inline">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {session.data?.customer?.displayName}
            </span>
            <Button
              variant="ghost"
              size="sm"
              loading={signOut.isPending}
              onClick={() => signOut.mutate(undefined, { onSuccess: () => router.push('/sign-in') })}
            >
              <LogOut className="size-4" />
              <span className="sr-only sm:not-sr-only">Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">
        {children}
      </main>
    </div>
  );
}
