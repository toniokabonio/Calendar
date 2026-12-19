import { NextResponse, type NextRequest } from 'next/server';
import { swiftBarPlugin } from '@/lib/menubar';

export const dynamic = 'force-dynamic';

/** Download the SwiftBar plugin (signed-in only: the proxy checks the password cookie). */
export async function GET(req: NextRequest) {
  const key = process.env.TIMER_FEED_KEY;
  if (!key) return new NextResponse('TIMER_FEED_KEY is not set in Vercel', { status: 404 });
  return new NextResponse(swiftBarPlugin(req.nextUrl.origin, key), {
    headers: {
      'content-type': 'text/x-shellscript; charset=utf-8',
      'content-disposition': 'attachment; filename="planner-timer.1s.sh"',
      'cache-control': 'no-store',
    },
  });
}
