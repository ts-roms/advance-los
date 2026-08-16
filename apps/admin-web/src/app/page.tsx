import { redirect } from 'next/navigation';

/**
 * Administration root.
 *
 * There is no public landing page for internal tooling. The root sends an
 * administrator to the product catalogue; the layout's session guard bounces an
 * unauthenticated visitor on to sign-in, so nothing about the system is
 * revealed before authentication either way.
 */
export default function Page() {
  redirect('/products');
}
