import { redirectTo } from '@/lib/redirect';
import { COOKIE } from '@/lib/session';

export async function POST() {
  const res = redirectTo('/login', 303);
  res.cookies.delete(COOKIE);
  return res;
}
