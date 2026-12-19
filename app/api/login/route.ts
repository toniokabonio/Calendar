import { redirectTo } from '@/lib/redirect';
import { COOKIE, safeEqual, sessionToken } from '@/lib/session';

export async function POST(req: Request) {
  const form = await req.formData();
  const password = String(form.get('password') ?? '');
  const expected = process.env.APP_PASSWORD ?? '';
  if (!expected || !safeEqual(password, expected)) return redirectTo('/login?error=1', 303);
  const res = redirectTo('/', 303);
  res.cookies.set(COOKIE, await sessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 90,
  });
  return res;
}
