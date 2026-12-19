import { NextResponse } from 'next/server';
import { COOKIE, safeEqual, sessionToken } from '@/lib/session';

export async function POST(req: Request) {
  const form = await req.formData();
  const password = String(form.get('password') ?? '');
  const expected = process.env.APP_PASSWORD ?? '';
  const url = new URL('/', req.url);
  if (!expected || !safeEqual(password, expected)) {
    url.pathname = '/login';
    url.searchParams.set('error', '1');
    return NextResponse.redirect(url, 303);
  }
  const res = NextResponse.redirect(url, 303);
  res.cookies.set(COOKIE, await sessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 90,
  });
  return res;
}
