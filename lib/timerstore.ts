import 'server-only';
import { promises as fs } from 'node:fs';
import { get, put } from '@vercel/blob';
import { revalidateTag, unstable_cache } from 'next/cache';

/**
 * The hour timer, kept on the server so the Mac menu bar (and later the
 * iPhone widget) can show it.
 *
 * It's saved in the Blob store (a file next to DATA_FILE locally), but the menu
 * bar asks for it every few seconds, and Blob reads count against the free
 * plan's monthly allowance (going over pauses the store, and with it the whole
 * planner). So reads go through Vercel's shared data cache, which only goes back
 * to Blob after the timer changes.
 */
export interface TimerState {
  label: string;
  startedAt: number;
  endsAt: number;
  /** Hourly builder blocks the hour is for, to log when it's done */
  planIds: string[];
}

const BLOB_PATH = 'planner/timer.json';
const TAG = 'studio-planner-timer';
/** A finished hour stops showing after this long, even if nobody dismissed it. */
const STALE_AFTER_MS = 3 * 60 * 60 * 1000;

function fresh(t: TimerState | null): TimerState | null {
  return t && validTimer(t) && Date.now() - t.endsAt < STALE_AFTER_MS ? t : null;
}

async function readStored(): Promise<TimerState | null> {
  console.log('Timer read from storage');
  if (process.env.DATA_FILE) {
    try {
      return JSON.parse(await fs.readFile(`${process.env.DATA_FILE}.timer.json`, 'utf8'));
    } catch {
      return null;
    }
  }
  const res = await get(BLOB_PATH, { access: 'private', useCache: false });
  if (!res?.stream) return null;
  return JSON.parse(await new Response(res.stream).text());
}

const readCached = unstable_cache(readStored, ['studio-planner-timer-v1'], { tags: [TAG], revalidate: false });

export async function readTimer(): Promise<TimerState | null> {
  try {
    return fresh(await readCached());
  } catch {
    return null;
  }
}

/** Saves the timer and tells the cache to read it again. Call from a route handler. */
export async function writeTimer(t: TimerState | null): Promise<void> {
  const body = JSON.stringify(t);
  if (process.env.DATA_FILE) await fs.writeFile(`${process.env.DATA_FILE}.timer.json`, body);
  else await put(BLOB_PATH, body, { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
  revalidateTag(TAG, { expire: 0 });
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
