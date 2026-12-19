import { NextResponse, type NextRequest } from 'next/server';

/** Remembers whether the week view starts on Monday or on yesterday. */
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get('mode') === 'rolling' ? 'rolling' : 'calendar';
  const res = NextResponse.redirect(new URL('/week', req.url));
  res.cookies.set('sp_weekmode', mode, { path: '/', maxAge: 60 * 60 * 24 * 400, sameSite: 'lax' });
  return res;
}
