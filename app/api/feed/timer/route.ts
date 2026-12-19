import { NextResponse, type NextRequest } from 'next/server';
import { feedKeyOk } from '@/lib/feedkey';
import { timerFeedText } from '@/lib/menubar';
import { readTimer, timerBackend, writeTimer } from '@/lib/timerstore';

export const dynamic = 'force-dynamic';

const text = (body: string) => new NextResponse(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

let announced = false;

/** The hour timer for the Mac menu bar. Needs the private key; no password. */
export async function GET(req: NextRequest) {
  if (!announced) {
    announced = true;
    console.log(`Timer feed ready (store: ${timerBackend()}; cache env: ${Object.keys(process.env).filter((k) => /CACHE/i.test(k)).join(",") || "none"})`);
  }
  if (!feedKeyOk(req.headers.get('x-feed-key'))) return new NextResponse('Not found', { status: 404 });
  return text(timerFeedText(await readTimer()));
}

/** Menu bar actions: ?action=plus5 or ?action=stop */
export async function POST(req: NextRequest) {
  if (!feedKeyOk(req.headers.get('x-feed-key'))) return new NextResponse('Not found', { status: 404 });
  const action = req.nextUrl.searchParams.get('action');
  let t = await readTimer();
  if (t && action === 'plus5') t = { ...t, endsAt: Math.max(Date.now(), t.endsAt) + 5 * 60 * 1000 };
  if (action === 'stop') t = null;
  await writeTimer(t);
  return text(timerFeedText(t));
}
