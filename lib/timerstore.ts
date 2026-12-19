import 'server-only';
import { promises as fs } from 'node:fs';
import { get, put } from '@vercel/blob';
import { getCache } from '@vercel/functions';

/**
 * The hour timer, kept on the server so the Mac menu bar (and later the
 * iPhone widget) can show it.
 *
 * The menu bar asks for it every few seconds, so on Vercel it lives in the
 * shared Runtime Cache rather than the Blob store: Blob reads count against
 * the free plan's monthly allowance, and going over pauses the store (and
 * with it the whole planner). A timer is short-lived, so a cache is enough.
 * Locally it's a file next to DATA_FILE; Blob is only a last resort.
 */
export interface TimerState {
  label: string;
  startedAt: number;
  endsAt: number;
  /** Hourly builder blocks the hour is for, to log when it's done */
  planIds: string[];
}

const KEY = 'timer';
const BLOB_PATH = 'planner/timer.json';
/** A finished hour stops showing after this long, even if nobody dismissed it. */
const STALE_AFTER_MS = 3 * 60 * 60 * 1000;

const shared = () =>
  process.env.RUNTIME_CACHE_ENDPOINT && process.env.RUNTIME_CACHE_HEADERS ? getCache({ namespace: 'studio-planner' }) : null;

export function timerBackend(): 'shared-cache' | 'file' | 'blob' {
  if (process.env.DATA_FILE) return 'file';
  return shared() ? 'shared-cache' : 'blob';
}

function fresh(t: TimerState | null): TimerState | null {
  return t && validTimer(t) && Date.now() - t.endsAt < STALE_AFTER_MS ? t : null;
}

export async function readTimer(): Promise<TimerState | null> {
  try {
    if (process.env.DATA_FILE) {
      return fresh(JSON.parse(await fs.readFile(`${process.env.DATA_FILE}.timer.json`, 'utf8')));
    }
    const cache = shared();
    if (cache) {
      const box = (await cache.get(KEY)) as { t: TimerState | null } | null;
      return fresh(box?.t ?? null);
    }
    const res = await get(BLOB_PATH, { access: 'private', useCache: false });
    if (!res?.stream) return null;
    return fresh(JSON.parse(await new Response(res.stream).text()));
  } catch {
    return null;
  }
}

export async function writeTimer(t: TimerState | null): Promise<void> {
  if (process.env.DATA_FILE) {
    await fs.writeFile(`${process.env.DATA_FILE}.timer.json`, JSON.stringify(t));
    return;
  }
  const cache = shared();
  if (cache) {
    await cache.set(KEY, { t }, { ttl: 24 * 60 * 60, name: 'Hour timer' });
    return;
  }
  await put(BLOB_PATH, JSON.stringify(t), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
}

export function validTimer(t: unknown): t is TimerState {
  const x = t as TimerState;
  return (
    !!x &&
    typeof x.label === 'string' &&
    x.label.length <= 300 &&
    Number.isFinite(x.startedAt) &&
    Number.isFinite(x.endsAt) &&
    x.endsAt > x.startedAt &&
    Array.isArray(x.planIds) &&
    x.planIds.length <= 20 &&
    x.planIds.every((id) => typeof id === 'string')
  );
}

/** Only the fields the server keeps (the browser adds its own flags). */
export function cleanTimer(t: TimerState): TimerState {
  return { label: t.label, startedAt: t.startedAt, endsAt: t.endsAt, planIds: t.planIds };
}
