import { NextResponse } from 'next/server';

/**
 * A redirect to a path on this same site, given as a relative address. On the
 * Mac the server only knows itself as "localhost", so an absolute address would
 * send your phone (reaching it through Tailscale) to the wrong place.
 */
export function redirectTo(path: string, status: 302 | 303 | 307 = 307): NextResponse {
  return new NextResponse(null, { status, headers: { Location: path } });
}
