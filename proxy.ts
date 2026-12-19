import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, authEnabled, safeEqual, sessionToken } from './lib/session';

export async function proxy(req: NextRequest) {
  if (!authEnabled()) return NextResponse.next();
  const cookie = req.cookies.get(COOKIE)?.value;
  if (cookie && safeEqual(cookie, await sessionToken())) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!login|api/login|api/feed/|_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest).*)'],
};
