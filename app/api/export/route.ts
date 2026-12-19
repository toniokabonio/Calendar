import { NextResponse } from 'next/server';
import { hasStorage } from '@/lib/docstore';
import { exportAll } from '@/lib/store';
import { todayKey } from '@/lib/time';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!hasStorage()) return NextResponse.json({ error: 'No storage connected' }, { status: 400 });
  const data = await exportAll();
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      'content-type': 'application/json',
      'content-disposition': `attachment; filename="studio-planner-backup-${todayKey()}.json"`,
    },
  });
}
