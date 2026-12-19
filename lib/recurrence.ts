import { addDays, weekday } from './time';

/**
 * Repeating rules, written the way Todoist writes them ("every other day",
 * "every monday", "every 2 weeks", "every! 3 days", "every weekday", "every month on the 15th").
 */
export type Rule =
  | { kind: 'interval'; n: number; unit: 'day' | 'week' | 'month' | 'year'; fromCompletion: boolean; monthDay?: number }
  | { kind: 'weekdays'; days: number[]; fromCompletion: boolean };

const DAY_NAMES: Record<string, number> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
};
const UNITS: Record<string, 'day' | 'week' | 'month' | 'year'> = {
  day: 'day', days: 'day', week: 'week', weeks: 'week', month: 'month', months: 'month', year: 'year', years: 'year',
};
const WORD_NUM: Record<string, number> = { other: 2, two: 2, three: 3, four: 4, five: 5, six: 6 };

export function parseRule(input: string | null | undefined): Rule | null {
  if (!input) return null;
  let s = input.toLowerCase().trim();
  if (s === 'daily') s = 'every day';
  if (s === 'weekly') s = 'every week';
  if (s === 'monthly') s = 'every month';
  if (s === 'yearly' || s === 'annually') s = 'every year';
  const m = s.match(/^(every!?|ev!?)\s+(.*)$/);
  if (!m) return null;
  const fromCompletion = m[1].includes('!');
  // Drop trailing times, start/end dates ("at 9am", "starting dec 1", "until ...", "for 3 weeks").
  let rest = m[2]
    .replace(/\s+(at|@)\s+.*$/, '')
    .replace(/\s+(starting|from|until|ending|for)\s+.*$/, '')
    .replace(/\s+\d{1,2}(:\d{2})?\s*(am|pm)\s*$/, '')
    .trim();

  if (rest === 'weekday' || rest === 'workday' || rest === 'weekdays' || rest === 'workdays') {
    return { kind: 'weekdays', days: [1, 2, 3, 4, 5], fromCompletion };
  }
  if (rest === 'weekend' || rest === 'weekends') return { kind: 'weekdays', days: [0, 6], fromCompletion };

  const dayList = rest.split(/\s*(?:,|and)\s*/).filter(Boolean);
  if (dayList.length && dayList.every((d) => d in DAY_NAMES)) {
    return { kind: 'weekdays', days: [...new Set(dayList.map((d) => DAY_NAMES[d]))].sort(), fromCompletion };
  }

  const monthDay = rest.match(/^month(?:\s+on)?\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?$/) || rest.match(/^(\d{1,2})(?:st|nd|rd|th)$/);
  if (monthDay) return { kind: 'interval', n: 1, unit: 'month', fromCompletion, monthDay: Number(monthDay[1]) };

  const iv = rest.match(/^(?:(\d+|other|two|three|four|five|six)\s+)?(day|days|week|weeks|month|months|year|years)$/);
  if (iv) {
    const n = iv[1] ? (WORD_NUM[iv[1]] ?? Number(iv[1])) : 1;
    if (n >= 1 && n <= 365) return { kind: 'interval', n, unit: UNITS[iv[2]], fromCompletion };
  }
  return null;
}

function addMonths(key: string, n: number, day?: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day ?? d, last));
  return target.toISOString().slice(0, 10);
}

function step(key: string, rule: Rule): string {
  if (rule.kind === 'weekdays') {
    let k = addDays(key, 1);
    for (let i = 0; i < 7 && !rule.days.includes(weekday(k)); i++) k = addDays(k, 1);
    return k;
  }
  switch (rule.unit) {
    case 'day': return addDays(key, rule.n);
    case 'week': return addDays(key, 7 * rule.n);
    case 'month': return addMonths(key, rule.n, rule.monthDay);
    case 'year': return addMonths(key, 12 * rule.n);
  }
}

/** The next due date after completing a repeating task. Always later than today. */
export function nextDue(rule: Rule, currentDue: string | null | undefined, today: string): string {
  let base = rule.fromCompletion || !currentDue ? today : currentDue;
  let next = step(base, rule);
  for (let i = 0; i < 1000 && next <= today; i++) next = step(next, rule);
  return next;
}
