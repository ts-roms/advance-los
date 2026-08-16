/**
 * Where a staff user should land after signing in.
 *
 * One portal now serves lending staff and administrators, and they do not
 * overlap: an administrator holds `product.read` and none of the lending
 * permissions, so sending everyone to the work queue greets half of them with
 * "your role does not include permission to read applications". Landing someone
 * on a screen they cannot use is a poor first impression and, worse, looks like
 * a broken sign-in.
 *
 * The order is the navigation order, so the landing page is simply the first
 * thing the user can actually see.
 */
export const LANDING_ROUTES: readonly { href: string; permission: string }[] = [
  { href: '/queue', permission: 'application.read' },
  { href: '/collections', permission: 'collection.read' },
  { href: '/loans', permission: 'loan.read' },
  { href: '/admin/staff', permission: 'user.read' },
  { href: '/admin/products', permission: 'product.read' },
  // The checker holds none of the lending permissions and none of the
  // administrative ones — the whole point of the separation — so without this
  // entry a Risk or Compliance officer signing in would land on a queue they
  // cannot read. Their work is the change queue.
  { href: '/admin/changes', permission: 'admin_change.approve' },
  { href: '/applications/new', permission: 'application.create' },
];

/**
 * The first route the given permissions allow.
 *
 * Falls back to the work queue, which renders its own explanation when the user
 * cannot read applications. A user with no matching permission at all is a
 * misconfigured role rather than a routing problem, and it should be visible
 * rather than silently redirected away.
 */
export function landingRouteFor(permissions: readonly string[]): string {
  return LANDING_ROUTES.find((route) => permissions.includes(route.permission))?.href ?? '/queue';
}
