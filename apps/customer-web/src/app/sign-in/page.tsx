'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { usePortalSignIn } from '@los/api-client';
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, FormField, Input } from '@los/ui';

export default function PortalSignInPage() {
  const router = useRouter();
  const signIn = usePortalSignIn();

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');

  const fieldErrors = signIn.error?.fieldErrors() ?? {};

  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle as="h1" className="text-base">
            Sign in
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Track your application and manage your loan.
          </p>
        </CardHeader>

        <CardContent>
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              signIn.mutate({ email, password }, { onSuccess: () => router.push('/applications') });
            }}
          >
            {signIn.isError ? (
              <Alert intent="danger" title="Could not sign in">
                {signIn.error.message}
              </Alert>
            ) : null}

            <FormField label="Email address" htmlFor="email" required error={fieldErrors['email']}>
              <Input
                id="email"
                type="email"
                name="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoFocus
                required
              />
            </FormField>

            <FormField label="Password" htmlFor="password" required error={fieldErrors['password']}>
              <Input
                id="password"
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </FormField>

            {/* Touch-sized: this is the phone-first surface, unlike the staff
                portal where the same action sits in a dense desktop layout. */}
            <Button type="submit" size="touch" fullWidth loading={signIn.isPending}>
              Sign in
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            Not applied yet? <Link href="/" className="text-primary underline-offset-4 hover:underline">See our loans</Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
