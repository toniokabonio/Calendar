'use client';

import Link, { useLinkStatus } from 'next/link';

function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="loading-bar" aria-hidden /> : null;
}

/**
 * A link that shows a thin bar at the top of the window while its page loads.
 * Pages aren't fetched ahead of time for every link on screen: each page is
 * built fresh on the server, and fetching all of them after every change
 * slowed everything down.
 */
export function NavLink({ prefetch, ...props }: React.ComponentProps<typeof Link>) {
  return (
    <Link {...props} prefetch={prefetch ?? false}>
      {props.children}
      <Pending />
    </Link>
  );
}
