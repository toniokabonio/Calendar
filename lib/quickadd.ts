// Turns "Cover sketch tomorrow 2pm p1 #Hopewell every monday 2h" into task fields.
// Pure functions: used in the browser for the live preview and on the server.

import { addDays, weekday } from './time';

export interface Parsed {
  title: string;
  dueDate?: string;
  dueMinutes?: number;
  durationMinutes?: number;
  priority?: 1 | 2 | 3 | 4;
  /** "!" or "!priority" tags the task Priority */
  flagged?: boolean;
  recurrence?: string;
  projectQuery?: string;
  waiting?: boolean;
}

const DOW: Record<string, number> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
};
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};

function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** A date in the future (this year, or next year if already past). */
function upcoming(today: string, m: number, d: number): string {
  const y = Number(today.slice(0, 4));
  const k = ymd(y, m, d);
  return k < today ? ymd(y + 1, m, d) : k;
}

function nextWeekday(today: string, dow: number, forceNextWeek = false): string {
  let diff = (dow - weekday(today) + 7) % 7;
  if (diff === 0 || forceNextWeek) diff += diff === 0 ? 7 : 7;
  return addDays(today, forceNextWeek ? ((dow - weekday(today) + 7) % 7) + 7 : diff);
}

const TIME = /\b(?:at\s+|@)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\b(?:at\s+|@)(\d{1,2}):(\d{2})\b|\b(noon|midnight)\b/i;

function takeTime(s: string): { s: string; minutes?: number } {
  const m = s.match(TIME);
  if (!m) return { s };
  let minutes: number | undefined;
  if (m[6]) minutes = m[6].toLowerCase() === 'noon' ? 720 : 0;
  else if (m[3]) {
    let h = Number(m[1]) % 12;
    if (m[3].toLowerCase() === 'pm') h += 12;
    minutes = h * 60 + Number(m[2] ?? 0);
  } else if (m[4]) minutes = Number(m[4]) * 60 + Number(m[5]);
  if (minutes == null || minutes >= 1440) return { s };
  return { s: s.replace(m[0], ' '), minutes };
}

export function parseQuickAdd(input: string, today: string): Parsed {
  let s = ` ${input} `;
  const out: Parsed = { title: '' };

  // #Project or #"Project with spaces"
  const proj = s.match(/\s#"([^"]+)"|\s#(\S+)/);
  if (proj) {
    out.projectQuery = (proj[1] ?? proj[2]).trim();
    s = s.replace(proj[0], ' ');
  }

  const pr = s.match(/\s[pP]([1-4])(?=\s)/);
  if (pr) {
    out.priority = Number(pr[1]) as 1 | 2 | 3 | 4;
    s = s.replace(pr[0], ' ');
  }

  if (/\s(!|!priority)(?=\s)/i.test(s)) {
    out.flagged = true;
    s = s.replace(/\s(!|!priority)(?=\s)/i, ' ');
  }

  if (/\s(waiting|!waiting)(?=\s)/i.test(s)) {
    out.waiting = true;
    s = s.replace(/\s(waiting|!waiting)(?=\s)/i, ' ');
  }

  // Duration: "for 2h", "for 30m", "for 1.5 hours"
  const dur = s.match(/\sfor\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minutes)(?=\s)/i);
  if (dur) {
    const n = Number(dur[1]);
    out.durationMinutes = Math.round(/^h/i.test(dur[2]) ? n * 60 : n);
    s = s.replace(dur[0], ' ');
  }

  // Repeats: "every ..." up to the next known keyword or the end
  const rep = s.match(/\s(every!?\s+(?:other\s+|\d+\s+)?(?:weekday|workday|weekend|day|days|week|weeks|month|months|year|years|(?:(?:mon|tue|tues|wed|thu|thurs|fri|sat|sun)[a-z]*(?:\s*(?:,|and)\s*)?)+)(?:\s+on\s+the\s+\d{1,2}(?:st|nd|rd|th)?)?)(?=\s)/i)
    || s.match(/\s(daily|weekly|monthly|yearly)(?=\s)/i);
  if (rep) {
    out.recurrence = rep[1].trim().replace(/\s+/g, ' ');
    s = s.replace(rep[0], ' ');
  }

  const t = takeTime(s);
  s = t.s;
  if (t.minutes != null) out.dueMinutes = t.minutes;

  const rules: [RegExp, (m: RegExpMatchArray) => string | undefined][] = [
    [/\s(today|tod)(?=\s)/i, () => today],
    [/\s(tomorrow|tmr|tmrw)(?=\s)/i, () => addDays(today, 1)],
    [/\snext\s+week(?=\s)/i, () => nextWeekday(today, 1)],
    [/\sin\s+(\d+)\s+(day|days|week|weeks)(?=\s)/i, (m) => addDays(today, Number(m[1]) * (/^w/i.test(m[2]) ? 7 : 1))],
    [/\snext\s+(mon|tue|tues|wed|thu|thurs|fri|sat|sun)[a-z]*(?=\s)/i, (m) => nextWeekday(today, DOW[m[1].toLowerCase()], true)],
    [/\s(?:on\s+)?(mon|tue|tues|wed|thu|thurs|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?(?=\s)/i, (m) => nextWeekday(today, DOW[m[1].toLowerCase()])],
    [/\s(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?=\s)/i, (m) => upcoming(today, MONTHS[m[1].toLowerCase()], Number(m[2]))],
    [/\s(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*(?=\s)/i, (m) => upcoming(today, MONTHS[m[2].toLowerCase()], Number(m[1]))],
    [/\s(\d{1,2})\/(\d{1,2})(?=\s)/, (m) => upcoming(today, Number(m[1]), Number(m[2]))],
    [/\s(\d{4}-\d{2}-\d{2})(?=\s)/, (m) => m[1]],
  ];
  for (const [re, fn] of rules) {
    const m = s.match(re);
    if (!m) continue;
    const d = fn(m);
    if (d) {
      out.dueDate = d;
      s = s.replace(m[0], ' ');
      break;
    }
  }
  if (out.dueMinutes != null && !out.dueDate) out.dueDate = today;
  if (out.recurrence && !out.dueDate) out.dueDate = today;

  out.title = s.replace(/\s+/g, ' ').trim();
  return out;
}

/** Finds the project or client a "#query" means. Matches ignore case, spaces and punctuation. */
export function matchProject<T extends { id: string; name: string }>(query: string, options: T[]): T | undefined {
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  const q = norm(query);
  if (!q) return undefined;
  return (
    options.find((o) => norm(o.name) === q) ??
    options.find((o) => norm(o.name.split('›').pop() ?? '') === q) ??
    options.find((o) => norm(o.name.split('›').pop() ?? '').startsWith(q)) ??
    options.find((o) => norm(o.name).includes(q))
  );
}
