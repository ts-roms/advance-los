'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession, useSignOut } from '@los/api-client';
import { Button, Skeleton } from '@los/ui';
import { LogOut, Package } from 'lucide-react';

const NAV = [{ href: '/products', label: 'Products', icon: Package, permission: 'product.read' }];

/**
 * The administration shell.
 *
 * Same guard as the staff portal, and the same caveat: it is a convenience, not
 * the security boundary. The API authorises every request independently, so
 * this only avoids rendering a screen that would fill with 401s.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const session = useSession();
  const signOut = useSignOut();

  const authenticated = session.data?.authenticated === true;

  React.useEffect(() => {
    if (session.isSuccess && !authenticated) {
      router.replace('/sign-in');
    }
  }, [session.isSuccess, authenticated, router]);

  if (session.isPending) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-8">
        <Skeleton className="h-8 w-64" />
      </div>
    );
  }

  if (!authenticated) return null;

  const permissions = session.data?.permissions ?? [];
  const visible = NAV.filter((item) => permissions.includes(item.permission));

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-card">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-6 px-4">
          <Link href="/products" className="text-sm font-semibold tracking-tight">
            Advance <span className="text-muted-foreground">Administration</span>
          </Link>

          <nav aria-label="Primary" className="flex flex-1 items-center gap-1">
            {visible.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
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

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        {children}
      </main>
    </div>
  );
}
