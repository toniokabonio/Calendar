import { NavLink as Link } from './NavLink';
import type { Client, PlannerData, SubProject } from '@/lib/model';
import { describe, heatLevel, type HeatCell, type HeatRow } from '@/lib/heat';
import { addDays, dayLabel, todayKey } from '@/lib/time';

export type HeatRange = 'week' | 'month';

interface Row {
  id: string;
  name: string;
  heat?: HeatRow;
}

const monthName = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

function rowsFor(c: Client, projects: SubProject[], heat: Map<string, HeatRow>, hasDirect: boolean): Row[] {
  const rows: Row[] = projects.map((p) => ({ id: p.id, name: p.name, heat: heat.get(p.id) }));
  if (hasDirect || heat.has(c.id) || !projects.length) rows.unshift({ id: c.id, name: projects.length ? 'General' : c.name, heat: heat.get(c.id) });
  return rows.sort((a, b) => (b.heat?.total.score ?? 0) - (a.heat?.total.score ?? 0));
}

export function HeatView({
  data,
  heat,
  range,
  from,
  to,
}: {
  data: PlannerData;
  heat: Map<string, HeatRow>;
  range: HeatRange;
  from: string;
  to: string;
}) {
  const today = todayKey();
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const all = [...heat.values()];
  const maxTotal = Math.max(0, ...all.map((r) => r.total.score));
  const maxDay = Math.max(0, ...all.flatMap((r) => Object.values(r.days).map((c) => c.score)));
  const sum = (k: keyof HeatCell) => all.reduce((n, r) => n + r.total[k], 0);
  const prev = range === 'week' ? addDays(from, -7) : addDays(from, -1).slice(0, 8) + '01';
  const next = range === 'week' ? addDays(from, 7) : addDays(to, 1);
  const title = range === 'week' ? `${dayLabel(from).month} ${dayLabel(from).day} – ${dayLabel(to).month} ${dayLabel(to).day}` : monthName(from);
  const busiest = all.reduce<HeatRow | undefined>((best, r) => (!best || r.total.score > best.total.score ? r : best), undefined);
  const nameOf = (id: string) => data.projects.find((p) => p.id === id)?.name ?? data.clients.find((c) => c.id === id)?.name ?? '';

  return (
    <div className={`hm hm-${range}`}>
      <header className="page-head">
        <div>
          <h1>Heatmap</h1>
          <div className="stats">
            <span>{title}</span>
            <span><b>{sum('hours')}h</b> worked</span>
            <span><b>{sum('logs')}</b> work log entries</span>
            <span><b>{sum('done')}</b> to-dos done</span>
            {busiest && busiest.total.score > 0 && <span>Most: <b>{nameOf(busiest.projectId)}</b></span>}
          </div>
        </div>
        <div className="week-nav">
          <div className="seg week-mode" role="group" aria-label="Range">
            <Link href={`/heat?range=week`} className={range === 'week' ? 'on' : ''}>Week</Link>
            <Link href={`/heat?range=month`} className={range === 'month' ? 'on' : ''}>Month</Link>
          </div>
          <Link href={`/heat?range=${range}&start=${prev}`} aria-label={`Previous ${range}`}>‹</Link>
          <Link href={`/heat?range=${range}`} className="today-btn">{range === 'week' ? 'This week' : 'This month'}</Link>
          <Link href={`/heat?range=${range}&start=${next}`} aria-label={`Next ${range}`}>›</Link>
        </div>
      </header>

      <div className="hm-legend">
        <span>Less</span>
        {[0, 1, 2, 3, 4, 5].map((l) => (
          <i key={l} className={`hc l${l}`} />
        ))}
        <span>More</span>
        <span className="muted">· Each counts one: an hour marked worked in the Hourly builder, a work log entry, a finished to-do.</span>
      </div>

      <div className="hm-table" style={{ '--days': days.length } as React.CSSProperties}>
        <div className="hm-row hm-days">
          <span className="hm-name" />
          {days.map((d) => (
            <span key={d} className={`hm-day ${d === today ? 'today' : ''}`} title={dayLabel(d).dow}>
              {range === 'week' ? `${dayLabel(d).dow} ${dayLabel(d).day}` : dayLabel(d).day}
            </span>
          ))}
          <span className="hm-total-head">{range === 'week' ? 'Week' : 'Month'}</span>
        </div>

        {data.clients.map((c) => {
          const projects = data.projects.filter((p) => p.clientId === c.id);
          const hasDirect = data.tasks.some((t) => t.projectId === c.id);
          if (!projects.length && !hasDirect && !heat.has(c.id)) return null;
          return (
            <section key={c.id} className="hm-client" style={{ '--c': c.color } as React.CSSProperties}>
              <Link href={`/board?client=${c.id}`} className="hm-client-name">
                <span className="swatch" /> {c.name}
              </Link>
              {rowsFor(c, projects, heat, hasDirect).map((r) => {
                const total = r.heat?.total;
                const level = heatLevel(total?.score ?? 0, maxTotal);
                return (
                  <div key={r.id} className={`hm-row ${total?.score ? '' : 'idle'}`}>
                    <span className="hm-name" title={r.name}>{r.name}</span>
                    {days.map((d) => {
                      const cell = r.heat?.days[d];
                      return (
                        <span
                          key={d}
                          className={`hc l${heatLevel(cell?.score ?? 0, maxDay)} ${d === today ? 'today' : ''}`}
                          title={`${r.name} · ${dayLabel(d).dow} ${dayLabel(d).month} ${dayLabel(d).day}: ${describe(cell)}`}
                        />
                      );
                    })}
                    <span className={`hm-total l${level}`} title={describe(total)}>
                      <b>{total?.score ?? 0}</b>
                      <small>{total?.score ? describe(total) : '—'}</small>
                    </span>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}
