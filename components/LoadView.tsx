import { NavLink as Link } from './NavLink';
import type { Client, PlannerData, Task } from '@/lib/model';
import { nextDue, parseRule } from '@/lib/recurrence';
import { addDays, dayLabel, shortDate, todayKey } from '@/lib/time';

export const LOAD_WEEKS = 6;
/** A task with no length counts as this many minutes. */
const DEFAULT_TASK_MIN = 30;
/** Hours in a full working day; the darkest colour starts here. */
const FULL_DAY_H = 6;

interface DayLoad {
  date: string;
  eventMin: number;
  byClient: Map<string, number>;
  taskCount: number;
  titles: string[];
}

const hours = (min: number) => {
  const h = Math.round((min / 60) * 2) / 2;
  return h === 0 && min > 0 ? '<½h' : `${h}h`;
};

function level(min: number) {
  const h = min / 60;
  if (h === 0) return 0;
  if (h < FULL_DAY_H * 0.34) return 1;
  if (h < FULL_DAY_H * 0.67) return 2;
  if (h < FULL_DAY_H) return 3;
  return h < FULL_DAY_H * 1.34 ? 4 : 5;
}

/** Every date a task falls on between `from` and `to`, following its repeat rule. */
function occurrences(t: Task, from: string, to: string): string[] {
  if (!t.dueDate) return [];
  const rule = t.recurring ? parseRule(t.recurrence) : null;
  const out: string[] = [];
  let d = t.dueDate;
  for (let i = 0; i < 400 && d <= to; i++) {
    if (d >= from) out.push(d);
    if (!rule) break;
    d = nextDue({ ...rule, fromCompletion: false }, d, d);
  }
  return out;
}

export function LoadView({ data, start }: { data: PlannerData; start: string }) {
  const today = todayKey();
  const days = Array.from({ length: LOAD_WEEKS * 7 }, (_, i) => addDays(start, i));
  const end = days[days.length - 1];
  const loads = new Map<string, DayLoad>(days.map((d) => [d, { date: d, eventMin: 0, byClient: new Map(), taskCount: 0, titles: [] }]));
  const clientById = new Map(data.clients.map((c) => [c.id, c]));

  for (const e of data.events) {
    const l = loads.get(e.date);
    if (!l || e.allDay) continue;
    l.eventMin += Math.max(0, e.endMinutes - e.startMinutes);
    l.titles.push(e.title);
  }
  let overdueMin = 0;
  let overdueCount = 0;
  for (const t of data.tasks) {
    if (t.section !== 'todo' || !t.dueDate) continue;
    const min = t.durationMinutes ?? DEFAULT_TASK_MIN;
    if (t.dueDate < today) {
      overdueMin += min;
      overdueCount++;
    }
    // Overdue work lands on today, since that's when it still has to happen.
    const dates = t.dueDate < today ? (today >= start && today <= end ? [today] : []) : occurrences(t, start, end);
    for (const d of dates) {
      const l = loads.get(d)!;
      l.byClient.set(t.clientId, (l.byClient.get(t.clientId) ?? 0) + min);
      l.taskCount++;
      l.titles.push(t.title);
    }
  }

  const total = (l: DayLoad) => l.eventMin + [...l.byClient.values()].reduce((a, b) => a + b, 0);
  const weeks = Array.from({ length: LOAD_WEEKS }, (_, w) => days.slice(w * 7, w * 7 + 7));
  const future = days.filter((d) => d >= today && dayLabel(d).dow !== 'Sat' && dayLabel(d).dow !== 'Sun');
  const busiest = future.reduce<string | null>((best, d) => (!best || total(loads.get(d)!) > total(loads.get(best)!) ? d : best), null);
  const overbooked = future.filter((d) => total(loads.get(d)!) / 60 >= FULL_DAY_H).length;
  const clientTotals = new Map<string, number>();
  loads.forEach((l) => l.byClient.forEach((m, c) => clientTotals.set(c, (clientTotals.get(c) ?? 0) + m)));
  const clientOrder = data.clients.filter((c) => clientTotals.get(c.id));

  const span = `${shortDate(start).replace(/^\w+ /, '')} – ${shortDate(end).replace(/^\w+ /, '')}`;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Workload</h1>
          <div className="stats">
            <span>{span}</span>
            {busiest && total(loads.get(busiest)!) > 0 && (
              <span>Busiest <b>{shortDate(busiest)}</b> · {hours(total(loads.get(busiest)!))}</span>
            )}
            {overbooked > 0 && <span className="stat-late"><b>{overbooked}</b> {overbooked === 1 ? 'day' : 'days'} over {FULL_DAY_H}h</span>}
            {overdueCount > 0 && <span className="stat-late"><b>{overdueCount}</b> overdue counted on today ({hours(overdueMin)})</span>}
          </div>
        </div>
        <nav className="week-nav" aria-label="Move through weeks">
          <Link href={`/load?start=${addDays(start, -7 * LOAD_WEEKS)}`} aria-label="Earlier">‹</Link>
          <Link href="/load" className="today-btn">This week</Link>
          <Link href={`/load?start=${addDays(start, 7 * LOAD_WEEKS)}`} aria-label="Later">›</Link>
        </nav>
      </div>

      <div className="heat">
        <div className="heat-row heat-head">
          <span />
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="heat-dow">{d}</span>)}
          <span className="heat-dow">Week</span>
        </div>
        {weeks.map((week) => {
          const weekMin = week.reduce((a, d) => a + total(loads.get(d)!), 0);
          return (
            <div key={week[0]} className="heat-row">
              <Link href={`/week?start=${week[0]}`} className="heat-week">{shortDate(week[0]).replace(/^\w+ /, '')}</Link>
              {week.map((d) => {
                const l = loads.get(d)!;
                const min = total(l);
                const tip = `${shortDate(d)} · ${hours(min)}${l.eventMin ? ` (${hours(l.eventMin)} meetings)` : ''}${l.titles.length ? '\n' + l.titles.slice(0, 8).join('\n') : ''}${l.titles.length > 8 ? `\n+${l.titles.length - 8} more` : ''}`;
                const segs: { c: Client | undefined; m: number; key: string }[] = [
                  ...[...l.byClient.entries()].sort((a, b) => b[1] - a[1]).map(([c, m]) => ({ c: clientById.get(c), m, key: c })),
                ];
                return (
                  <Link
                    key={d}
                    href={`/week?start=${week[0]}`}
                    className={`heat-cell l${level(min)} ${d < today ? 'past' : ''} ${d === today ? 'today' : ''}`}
                    title={tip}
                  >
                    <span className="heat-date">{dayLabel(d).day === '1' ? `${dayLabel(d).month} 1` : dayLabel(d).day}</span>
                    {min > 0 && <span className="heat-hours">{hours(min)}</span>}
                    {min > 0 && (
                      <span className="heat-bar">
                        {l.eventMin > 0 && <i style={{ flex: l.eventMin, background: 'var(--event)' }} />}
                        {segs.map((s) => <i key={s.key} style={{ flex: s.m, background: s.c?.color ?? '#999' }} />)}
                      </span>
                    )}
                    {l.taskCount > 0 && <span className="heat-count">{l.taskCount} {l.taskCount === 1 ? 'task' : 'tasks'}</span>}
                  </Link>
                );
              })}
              <span className="heat-total">{weekMin ? hours(weekMin) : '–'}</span>
            </div>
          );
        })}
      </div>

      <div className="heat-legend">
        <span className="heat-scale">
          Less
          {[0, 1, 2, 3, 4, 5].map((n) => <i key={n} className={`l${n}`} />)}
          {FULL_DAY_H}h+
        </span>
        <span className="heat-clients">
          <span><i style={{ background: 'var(--event)' }} />Meetings</span>
          {clientOrder.map((c) => (
            <span key={c.id}><i style={{ background: c.color }} />{c.name} · {hours(clientTotals.get(c.id)!)}</span>
          ))}
        </span>
      </div>
      <p className="legend-note">
        Counts timed calendar events plus To do tasks (a task without a length counts as {DEFAULT_TASK_MIN} min). Repeating tasks are counted on every
        day they repeat. Waiting items aren't counted. Hover a day to see what's on it, or click to open that week.
      </p>
    </>
  );
}
