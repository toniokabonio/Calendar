import { NextResponse, type NextRequest } from 'next/server';
import { feedKeyOk } from '@/lib/feedkey';
import { mutate, readDoc } from '@/lib/docstore';

export const dynamic = 'force-dynamic';

/**
 * One-time move to the Mac: the installer on your Mac calls this with the
 * private key and gets your planner (tasks, projects, notes, plan). Calendar
 * links and tokens are not included; you enter them on the Mac. The online
 * copy is then marked as moved. (Temporary: removed once the Mac copy runs.)
 */
export async function GET(req: NextRequest) {
  if (!feedKeyOk(req.headers.get('x-feed-key'))) return new NextResponse('Not found', { status: 404 });
  const movedAt = new Date().toISOString();
  await mutate((doc) => {
    doc.movedAt ??= movedAt;
  });
  const { movedAt: _moved, lastBackup: _backup, ...doc } = await readDoc();
  return NextResponse.json(doc, { headers: { 'cache-control': 'no-store' } });
}
