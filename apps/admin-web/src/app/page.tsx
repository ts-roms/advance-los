import { redirect } from 'next/navigation';

/**
 * Administration root.
 *
 * There is no public landing page for internal tooling — the root redirects
 * straight to authentication. Staff and administrators reach this application
 * through corporate SSO, and an unauthenticated visitor should be given a sign-in
 * prompt rather than any indication of what the system contains.
 */
export default function Page() {
  redirect('/sign-in');
}
