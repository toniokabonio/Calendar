import { NextResponse, type NextRequest } from 'next/server';
import { feedKeyOk } from '@/lib/feedkey';
import { timerFeedText } from '@/lib/menubar';
import { readTimer, writeTimer } from '@/lib/timerstore';

export const dynamic = 'force-dynamic';

const text = (body: string) => new NextResponse(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

/** The hour timer for the Mac menu bar. Needs the private key; no password. */
export async function GET(req: NextRequest) {
  if (!feedKeyOk(req.headers.get('x-feed-key'))) return new NextResponse('Not found', { status: 404 });
  return text(timerFeedText(await readTimer()));
}

/** Menu bar actions: ?action=plus5 or ?action=stop */
export async function POST(req: NextRequest) {
  if (!feedKeyOk(req.headers.get('x-feed-key'))) return new NextResponse('Not found', { status: 404 });
  const action = req.nextUrl.searchParams.get('action');
  const t = await readTimer();
  if (t && action === 'plus5') {
    const next = { ...t, endsAt: Math.max(Date.now(), t.endsAt) + 5 * 60 * 1000 };
    await writeTimer(next);
    return text(timerFeedText(next));
  }
  if (t && action === 'stop') {
    await writeTimer(null);
    return text(timerFeedText(null));
  }
  return text(timerFeedText(t));
}
