import ical from 'node-ical';
import { after } from 'next/server';
import type { CalEvent } from './model';
import { addDays, zoned } from './time';

function text(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && 'val' in (v as object)) return String((v as { val: unknown }).val);
  return String(v);
}

const MEETINGS: [RegExp, string][] = [
  [/https:\/\/meet\.google\.com\/[a-z]{3,4}-[a-z]{4}-[a-z]{3,4}/i, 'Google Meet'],
  [/https:\/\/[\w.-]*zoom\.us\/(?:j|my|s|w)\/[^\s<>"')]+/i, 'Zoom'],
  [/https:\/\/teams\.(?:microsoft|live)\.com\/(?:l\/meetup-join|meet)\/[^\s<>"')]+/i, 'Teams'],
  [/https:\/\/[\w.-]*webex\.com\/[^\s<>"')]+/i, 'Webex'],
];

/** The video call link of an event, wherever Google or the organiser put it. */
export function findMeeting(...texts: (string | undefined)[]): { url: string; label: string } | undefined {
  for (const [re, label] of MEETINGS) {
    for (const t of texts) {
      const m = t?.match(re);
      if (m) return { url: m[0], label };
    }
  }
  return undefined;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/**
 * Event descriptions from Google can be HTML and carry a block of Meet dial-in
 * details. This keeps the readable text (links stay as plain addresses).
 */
export function cleanDescription(raw: string): string {
  return raw
    // Google's Meet block sits between two identical "-::~:~::~ … ~::-" lines.
    .replace(/-::~[:~]*::-[\s\S]*?-::~[:~]*::-/g, '')
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
      const l = label.replace(/<[^>]+>/g, '').trim();
      return !l || l === href || href.includes(l) ? href : `${l} (${href})`;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|\w+);/g, (m, e: string) => ENTITIES[e] ?? (e.startsWith('#') ? String.fromCharCode(Number(e.slice(1))) : m))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function allDayKey(d: Date & { tz?: string }): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: d.tz && d.tz !== 'Etc/Unknown' ? d.tz : 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

type Parsed = ReturnType<typeof ical.sync.parseICS>;
interface Feed {
  at: number;
  data: Parsed;
  refreshing?: Promise<unknown>;
  /** Expanded events per date window, so revisiting a week costs nothing */
  windows: Map<string, CalEvent[]>;
}

/** A feed younger than this is used as is. */
const FRESH_MS = 2 * 60 * 1000;
/** Older feeds (up to this age) are shown at once and refreshed in the background. */
const STALE_MS = 12 * 60 * 60 * 1000;
const feeds = new Map<string, Feed>();

async function download(url: string): Promise<Feed> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const feed: Feed = { at: Date.now(), data: ical.sync.parseICS(await res.text()), windows: new Map() };
  feeds.set(url, feed);
  return feed;
}

/**
 * Google's iCal feeds are slow to download and big to parse, so they're kept in
 * memory: fresh ones are used directly, older ones are used while a new copy
 * downloads after the page has been sent.
 */
async function getFeed(url: string): Promise<Feed> {
  const cached = feeds.get(url);
  const age = cached ? Date.now() - cached.at : Infinity;
  if (cached && age < FRESH_MS) return cached;
  if (cached && age < STALE_MS) {
    if (!cached.refreshing) {
      cached.refreshing = download(url).catch(() => (cached.refreshing = undefined));
      try {
        after(() => cached.refreshing);
      } catch {
        /* outside a request (tests): the promise just runs */
      }
    }
    return cached;
  }
  return download(url);
}

/**
 * Reads one or more Google Calendar secret iCal addresses and returns the events
 * between two local dates (inclusive), recurring events expanded.
 */
export async function loadCalendars(
  urls: string[],
  fromKey: string,
  toKey: string,
): Promise<{ events: CalEvent[]; warnings: string[] }> {
  const events: CalEvent[] = [];
  const warnings: string[] = [];
  // A day of margin on each side; exact local-day filtering happens below.
  const from = new Date(`${addDays(fromKey, -1)}T00:00:00Z`);
  const to = new Date(`${addDays(toKey, 2)}T00:00:00Z`);

  await Promise.all(
    urls.map(async (url, ci) => {
      try {
        const feed = await getFeed(url);
        const windowKey = `${ci}|${fromKey}|${toKey}`;
        const known = feed.windows.get(windowKey);
        if (known) {
          events.push(...known);
          return;
        }
        const mark = events.length;
        const data = feed.data;
        const root = data as Record<string, unknown>;
        const calName =
          text((root.vcalendar as Record<string, unknown> | undefined)?.['WR-CALNAME']) || text(root['WR-CALNAME']) || `Calendar ${ci + 1}`;

        for (const comp of Object.values(data)) {
          if (!comp || comp.type !== 'VEVENT') continue;
          if ((comp as { status?: string }).status === 'CANCELLED') continue;
          let instances;
          try {
            instances = ical.expandRecurringEvent(comp, { from, to, expandOngoing: true });
          } catch {
            continue;
          }
          for (const inst of instances) {
            const ev = inst.event;
            const title = text(inst.summary) || '(No title)';
            const base = {
              title,
              calendar: calName,
              location: text(ev.location) || undefined,
              url: typeof ev.url === 'string' ? ev.url : undefined,
              description: cleanDescription(text(ev.description)) || undefined,
              meeting: findMeeting(
                text((ev as unknown as Record<string, unknown>)['GOOGLE-CONFERENCE']),
                text(ev.location),
                text(ev.description),
              ),
              startsAt: inst.start.toISOString(),
              endsAt: (inst.end ?? inst.start).toISOString(),
              noteKey: `${ev.uid}:${inst.start.toISOString()}`,
            };
            const uid = `${ci}:${ev.uid}:${inst.start.toISOString()}`;

            if (inst.isFullDay) {
              const first = allDayKey(inst.start);
              const lastExcl = allDayKey(inst.end ?? inst.start);
              let day = first;
              for (let i = 0; i < 60 && (i === 0 || day < lastExcl); i++) {
                if (day >= fromKey && day <= toKey) {
                  events.push({ ...base, id: `${uid}:${day}`, date: day, allDay: true, startMinutes: 0, endMinutes: 1440 });
                }
                day = addDays(day, 1);
              }
              continue;
            }

            const s = zoned(inst.start);
            const e = zoned(inst.end ?? new Date(inst.start.getTime() + 30 * 60000));
            // Split events that run past midnight into one block per day.
            let day = s.date;
            for (let i = 0; i < 14; i++) {
              const startM = day === s.date ? s.minutes : 0;
              const endM = day === e.date ? e.minutes : 1440;
              if (endM > startM && day >= fromKey && day <= toKey) {
                events.push({ ...base, id: `${uid}:${day}`, date: day, allDay: false, startMinutes: startM, endMinutes: endM });
              }
              if (day >= e.date) break;
              day = addDays(day, 1);
            }
          }
        }
        if (feed.windows.size > 40) feed.windows.clear();
        feed.windows.set(windowKey, events.slice(mark));
      } catch (err) {
        warnings.push(`Couldn't read calendar ${ci + 1}: ${(err as Error).message}`);
      }
    }),
  );

  events.sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes);
  return { events, warnings };
}
