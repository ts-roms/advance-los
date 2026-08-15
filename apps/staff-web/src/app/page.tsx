import { redirect } from 'next/navigation';

/**
 * Staff Portal root.
 *
 * There is no public landing page for internal tooling. The root sends staff to
 * their work queue; the workspace layout's session guard bounces an
 * unauthenticated visitor on to sign-in, so nothing about the system is
 * revealed before authentication either way.
 */
export default function Page() {
  redirect('/queue');
}
