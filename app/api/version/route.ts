import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Which build is running. The Mac updater checks it after installing a new version. */
export function GET() {
  return NextResponse.json({ build: process.env.APP_BUILD ?? null }, { headers: { 'cache-control': 'no-store' } });
}
