'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useSignIn } from '@los/api-client';
import { landingRouteFor } from '../landing';
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, FormField, Input } from '@los/ui';

export default function SignInPage() {
  const router = useRouter();
  const signIn = useSignIn();

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');

  const fieldErrors = signIn.error?.fieldErrors() ?? {};

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    // Routed by what the user may do, not to a fixed page. An administrator
    // holds none of the lending permissions, and landing them on the work
    // queue greets them with a refusal that reads like a broken sign-in.
    signIn.mutate(
      { email, password },
      { onSuccess: (result) => router.push(landingRouteFor(result.permissions)) },
    );
  }

  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle as="h1" className="text-base">
            Advance LOS
          </CardTitle>
          <p className="text-sm text-muted-foreground">Sign in to the staff portal.</p>
        </CardHeader>

        <CardContent>
          {/* `noValidate` hands validation to the application so the messages
              match the API's, rather than showing a browser bubble for one
              field and our own styling for the next. */}
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            {signIn.isError ? (
              <Alert intent="danger" title="Could not sign in">
                {signIn.error.message}
              </Alert>
            ) : null}

            <FormField label="Email address" htmlFor="email" required error={fieldErrors['email']}>
              <Input
                type="email"
                name="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                // Focus starts here so a keyboard user can type immediately.
                autoFocus
                required
              />
            </FormField>

            <FormField label="Password" htmlFor="password" required error={fieldErrors['password']}>
              <Input
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </FormField>

            <Button
              type="submit"
              size="touch"
              fullWidth
              loading={signIn.isPending}
              loadingText="Signing in"
            >
              Sign in
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
