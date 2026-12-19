/**
 * The Heatmap's arithmetic: how much you did on each project, per day.
 * One point each for an hour logged in the Hourly builder, a work log entry
 * and a finished to-do.
 */
export type HeatKind = 'hour' | 'log' | 'done';

export interface HeatEvent {
  projectId: string;
  /** YYYY-MM-DD in the app's time zone */
  day: string;
  kind: HeatKind;
}

export interface HeatCell {
  hours: number;
  logs: number;
  done: number;
  score: number;
}

export interface HeatRow {
  projectId: string;
  days: Record<string, HeatCell>;
  total: HeatCell;
}

export const WEIGHT: Record<HeatKind, number> = { hour: 1, log: 1, done: 1 };

const emptyCell = (): HeatCell => ({ hours: 0, logs: 0, done: 0, score: 0 });

function add(cell: HeatCell, kind: HeatKind) {
  if (kind === 'hour') cell.hours++;
  else if (kind === 'log') cell.logs++;
  else cell.done++;
  cell.score += WEIGHT[kind];
}

/** Totals per project and per day, for events from `from` to `to` (inclusive). */
export function buildHeat(events: HeatEvent[], from: string, to: string): Map<string, HeatRow> {
  const rows = new Map<string, HeatRow>();
  for (const e of events) {
    if (e.day < from || e.day > to) continue;
    let row = rows.get(e.projectId);
    if (!row) rows.set(e.projectId, (row = { projectId: e.projectId, days: {}, total: emptyCell() }));
    add((row.days[e.day] ??= emptyCell()), e.kind);
    add(row.total, e.kind);
  }
  return rows;
}

/** 0 (nothing) to 5 (the most of anything shown), compared with the busiest. */
export function heatLevel(score: number, max: number): number {
  if (score <= 0 || max <= 0) return 0;
  return Math.max(1, Math.min(5, Math.ceil((score / max) * 5)));
}

export function describe(cell: HeatCell | undefined): string {
  if (!cell || cell.score === 0) return 'Nothing logged';
  const parts = [];
  if (cell.hours) parts.push(`${cell.hours}h worked`);
  if (cell.logs) parts.push(`${cell.logs} log ${cell.logs === 1 ? 'entry' : 'entries'}`);
  if (cell.done) parts.push(`${cell.done} done`);
  return parts.join(' · ');
}
