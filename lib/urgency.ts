import type { Task } from './model';
import { daysBetween } from './time';

export type Urgency = 'none' | 'soon' | 'near' | 'due';

/**
 * How close a To do task is to its date: yellow from 5 days away, orange from
 * 3 days, red at 1 day or less (including overdue). Waiting items aren't tinted.
 */
export function urgency(t: Pick<Task, 'dueDate' | 'section'>, today: string): Urgency {
  if (!t.dueDate || t.section !== 'todo') return 'none';
  const d = daysBetween(today, t.dueDate);
  if (d <= 1) return 'due';
  if (d <= 3) return 'near';
  if (d <= 5) return 'soon';
  return 'none';
}

/** Marked Priority by you, or automatically once it's due within a day. */
export function isPriority(t: Pick<Task, 'dueDate' | 'section' | 'flagged'>, today: string): boolean {
  return !!t.flagged || urgency(t, today) === 'due';
}

/** Classes every task chip gets, wherever it's shown. */
export function urgencyClass(t: Pick<Task, 'dueDate' | 'section' | 'flagged'>, today: string): string {
  const u = urgency(t, today);
  return `${u === 'none' ? '' : `u-${u}`} ${isPriority(t, today) ? 'is-priority' : ''}`.trim();
}

/** Priority first, keeping the existing order otherwise. */
export function priorityFirst<T extends Pick<Task, 'dueDate' | 'section' | 'flagged'>>(list: T[], today: string): T[] {
  return list
    .map((t, i) => ({ t, i, p: isPriority(t, today) ? 0 : 1 }))
    .sort((a, b) => a.p - b.p || a.i - b.i)
    .map((x) => x.t);
}
