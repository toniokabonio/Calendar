import ical from 'node-ical';
import type { CalEvent } from './model';
import { addDays, zoned } from './time';

function text(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && 'val' in (v as object)) return String((v as { val: unknown }).val);
  return String(v);
}

function allDayKey(d: Date & { tz?: string }): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: d.tz && d.tz !== 'Etc/Unknown' ? d.tz : 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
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
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`answered ${res.status}`);
        const data = ical.sync.parseICS(await res.text());
        const calName = text((data as Record<string, unknown>)['WR-CALNAME']) || `Calendar ${ci + 1}`;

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
              description: text(ev.description).trim() || undefined,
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
      } catch (err) {
        warnings.push(`Couldn't read calendar ${ci + 1}: ${(err as Error).message}`);
      }
    }),
  );

  events.sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes);
  return { events, warnings };
}
