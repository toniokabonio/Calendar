import 'server-only';
import { safeEqual } from './session';

/** The private key in the menu bar plugin's link (TIMER_FEED_KEY in Vercel). */
export function feedKeyOk(key: string | null): boolean {
  const expected = process.env.TIMER_FEED_KEY;
  return !!expected && !!key && expected.length >= 24 && safeEqual(key, expected);
}
