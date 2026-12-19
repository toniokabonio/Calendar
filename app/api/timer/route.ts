import { NextResponse, type NextRequest } from 'next/server';
import { cleanTimer, readTimer, validTimer, writeTimer } from '@/lib/timerstore';
import { applyInbox } from '@/lib/store';

export const dynamic = 'force-dynamic';

/**
 * The hour timer for this app's own pages (signed in: the proxy checks the
 * password cookie). A route rather than a server action, so saving it doesn't
 * re-render the page you're on.
 */
export async function GET() {
  // On the Mac, this regular check also picks up anything Claude dropped in the
  // inbox (work log entries, to-dos), and tells the page to show it.
  const applied = await applyInbox().catch(() => 0);
  // build: open pages from an older version reload themselves after an update.
  return NextResponse.json(
    { timer: await readTimer(), refresh: applied > 0, build: process.env.APP_BUILD },
    { headers: { 'cache-control': 'no-store' } },
  );
}

/** Body: { timer: {label, startedAt, endsAt, planIds} } to start or change it, { timer: null } to stop it. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { timer?: unknown } | null;
  if (!body || !('timer' in body)) return NextResponse.json({ error: 'Missing timer' }, { status: 400 });
  const t = body.timer;
  if (t !== null && !validTimer(t)) return NextResponse.json({ error: 'Bad timer' }, { status: 400 });
  await writeTimer(t && cleanTimer(t));
  return NextResponse.json({ ok: true });
}
