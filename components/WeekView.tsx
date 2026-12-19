import { NavLink as Link } from './NavLink';
import { JoinLink } from './JoinLink';
import type { CalEvent, Client, PlannerData, SubProject, Task } from '@/lib/model';
import { addDays, dayLabel, formatMinutes, shortDate, todayKey, zoned } from '@/lib/time';
import { isPriority, priorityFirst, urgencyClass } from '@/lib/urgency';

const HOUR_PX = 48;
const DEFAULT_TASK_MIN = 30;
/** Short items are drawn at least this tall so their title stays readable. */
const MIN_DRAW_MIN = 30;

type Item =
  | { kind: 'event'; id: string; start: number; end: number; event: CalEvent }
  | { kind: 'task'; id: string; start: number; end: number; task: Task };

interface Placed {
  item: Item;
  col: number;
  cols: number;
}

/** Side-by-side columns for overlapping blocks within one day. */
function layout(items: Item[]): Placed[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const placed: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const n = Math.max(1, ...cluster.map((p) => p.col + 1));
    cluster.forEach((p) => (p.cols = n));
    placed.push(...cluster);
    cluster = [];
  };
  for (const item of sorted) {
    if (item.start >= clusterEnd && cluster.length) flush();
    const used = new Set(cluster.filter((p) => p.item.end > item.start).map((p) => p.col));
    let col = 0;
    while (used.has(col)) col++;
    cluster.push({ item, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  if (cluster.length) flush();
  return placed;
}

function TaskChip({ task, client, project, compact, editable, today }: { task: Task; client?: Client; project?: SubProject; compact?: boolean; editable?: boolean; today: string }) {
  const className = `task-chip ${task.section === 'waiting' ? 'waiting' : ''} ${urgencyClass(task, today)}`;
  const style = { '--c': client?.color ?? '#888' } as React.CSSProperties;
  const title = `${task.title}${project ? ` · ${project.name}` : client ? ` · ${client.name}` : ''}`;
  const body = (
    <>
      <span className="chip-title">
        {isPriority(task, today) && <span className="pri-mark" aria-label="Priority">⚑ </span>}
        {task.title}
        {task.recurring && <span className="recur" aria-label="Repeats"> ↻</span>}
      </span>
      {!compact && <span className="chip-meta">{project?.name ?? client?.name}</span>}
    </>
  );
  if (editable) {
    return (
      <div className={`${className} editable`} style={style} title={title} data-task-id={task.id} draggable="true">
        <button className="check" data-complete={task.id} aria-label="Complete task" />
        <div className="chip-body">{body}</div>
      </div>
    );
  }
  return (
    <a className={className} style={style} href={task.url} target="_blank" rel="noreferrer" title={title}>
      {body}
    </a>
  );
}

export function WeekView({ data, weekStart, rolling = false }: { data: PlannerData; weekStart: string; rolling?: boolean }) {
  const editable = data.source === 'app';
  const today = todayKey();
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const weekEnd = days[6];
  const clientById = new Map(data.clients.map((c) => [c.id, c]));
  const projectById = new Map(data.projects.map((p) => [p.id, p]));

  const inWeek = data.tasks.filter((t) => t.dueDate && t.dueDate >= weekStart && t.dueDate <= weekEnd);
  const overdue = data.tasks
    .filter((t) => t.dueDate && t.dueDate < today && t.section === 'todo')
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  const showOverdue = today >= weekStart && today <= weekEnd && overdue.length > 0;

  const timed: Record<string, Item[]> = {};
  const allDay: Record<string, { events: CalEvent[]; tasks: Task[] }> = {};
  days.forEach((d) => {
    timed[d] = [];
    allDay[d] = { events: [], tasks: [] };
  });
  for (const e of data.events) {
    if (!timed[e.date]) continue;
    if (e.allDay) allDay[e.date].events.push(e);
    else timed[e.date].push({ kind: 'event', id: e.id, start: e.startMinutes, end: Math.min(1440, Math.max(e.endMinutes, e.startMinutes + MIN_DRAW_MIN)), event: e });
  }
  for (const t of inWeek) {
    if (t.dueMinutes == null) allDay[t.dueDate!].tasks.push(t);
    else {
      const dur = Math.min(t.durationMinutes ?? DEFAULT_TASK_MIN, 1440 - t.dueMinutes);
      timed[t.dueDate!].push({ kind: 'task', id: t.id, start: t.dueMinutes, end: Math.min(1440, t.dueMinutes + Math.max(dur, MIN_DRAW_MIN)), task: t });
    }
  }
  days.forEach((d) => (allDay[d].tasks = priorityFirst(allDay[d].tasks.sort((a, b) => Number(a.section === 'waiting') - Number(b.section === 'waiting')), today)));

  // Visible hours: 8am–7pm, stretched to fit anything earlier or later.
  const allTimed = Object.values(timed).flat();
  let startHour = 8;
  let endHour = 19;
  for (const it of allTimed) {
    startHour = Math.min(startHour, Math.floor(it.start / 60));
    endHour = Math.max(endHour, Math.ceil(it.end / 60));
  }
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const gridHeight = hours.length * HOUR_PX;
  const now = zoned(new Date());

  const priorityWeek = inWeek.filter((t) => isPriority(t, today)).length;
  const meetingMin = data.events.filter((e) => !e.allDay && e.date >= weekStart && e.date <= weekEnd).reduce((s, e) => s + (e.endMinutes - e.startMinutes), 0);
  const waiting = data.tasks.filter((t) => t.section === 'waiting' && !t.parentId).length;

  const first = dayLabel(weekStart);
  const last = dayLabel(weekEnd);
  const title = first.month === last.month ? `${first.month} ${first.day} – ${last.day}` : `${first.month} ${first.day} – ${last.month} ${last.day}`;

  return (
    <div className="week">
      <header className="page-head">
        <div>
          <h1>{title}</h1>
          <div className="stats">
            <span><b>{inWeek.filter((t) => t.section === 'todo').length}</b> tasks due</span>
            <span><b>{priorityWeek}</b> priority</span>
            <span><b>{Math.round((meetingMin / 60) * 10) / 10}h</b> in meetings</span>
            <span><b>{waiting}</b> waiting on others</span>
          </div>
        </div>
        <div className="week-nav">
          <div className="seg week-mode" role="group" aria-label="Week layout">
            <a href="/api/weekmode?mode=calendar" className={rolling ? '' : 'on'} title="Monday to Sunday">Mon–Sun</a>
            <a href="/api/weekmode?mode=rolling" className={rolling ? 'on' : ''} title="Yesterday first, then today and the next five days">From yesterday</a>
          </div>
          <Link href={`/week?start=${addDays(weekStart, -7)}`} aria-label="Previous week">‹</Link>
          <Link href="/week" className="today-btn">Today</Link>
          <Link href={`/week?start=${addDays(weekStart, 7)}`} aria-label="Next week">›</Link>
        </div>
      </header>

      {showOverdue && (
        <section className="overdue">
          <div className="overdue-label">Overdue · {overdue.length}</div>
          <div className="overdue-list">
            {overdue.slice(0, 12).map((t) => (
              <div key={t.id} className="overdue-item">
                <span className="overdue-date">{shortDate(t.dueDate!)}</span>
                <TaskChip today={today} task={t} client={clientById.get(t.clientId)} project={projectById.get(t.projectId)} compact editable={editable} />
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="cal">
        <div className="cal-head">
          <div className="gutter" />
          {days.map((d) => {
            const l = dayLabel(d);
            const load = timed[d].length + allDay[d].tasks.length;
            return (
              <div key={d} className={`day-head ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}`}>
                <span className="dow">{l.dow}</span>
                <span className="dnum">{l.day}</span>
                <span className="load" title={`${load} items`}>
                  {Array.from({ length: Math.min(load, 8) }, (_, i) => (
                    <i key={i} />
                  ))}
                </span>
              </div>
            );
          })}
        </div>

        <div className="cal-allday">
          <div className="gutter label">All day</div>
          {days.map((d) => (
            <div key={d} className={`allday-cell ${d === today ? 'today' : ''}`} data-drop-date={editable ? d : undefined}>
              {allDay[d].events.map((e) => (
                <div key={e.id} className="allday-event" title={e.title} data-event-id={e.id}>
                  {e.title}
                  {e.note && <span className="has-note" aria-label="Has your notes"> ✎</span>}
                  <JoinLink meeting={e.meeting} compact />
                </div>
              ))}
              {editable && (
                <button className="cell-add" data-new-task="" data-date={d} aria-label="Add task on this day">＋</button>
              )}
              {allDay[d].tasks.map((t) => (
                <TaskChip today={today} key={t.id} task={t} client={clientById.get(t.clientId)} project={projectById.get(t.projectId)} editable={editable} />
              ))}
            </div>
          ))}
        </div>

        <div className="cal-body" style={{ height: gridHeight }}>
          <div className="gutter hours">
            {hours.map((h) => (
              <div key={h} className="hour-label" style={{ top: (h - startHour) * HOUR_PX }}>
                {formatMinutes(h * 60)}
              </div>
            ))}
          </div>
          {days.map((d) => (
            <div
              key={d}
              className={`day-col ${d === today ? 'today' : ''}`}
              data-drop-date={editable ? d : undefined}
              data-drop-timed={editable ? '1' : undefined}
              data-start-hour={startHour}
            >
              {hours.map((h) => (
                <div key={h} className="hour-line" style={{ top: (h - startHour) * HOUR_PX }} />
              ))}
              {d === today && now.minutes >= startHour * 60 && now.minutes <= endHour * 60 && (
                <div className="now-line" style={{ top: ((now.minutes - startHour * 60) / 60) * HOUR_PX }} />
              )}
              {layout(timed[d]).map(({ item, col, cols }) => {
                const top = ((item.start - startHour * 60) / 60) * HOUR_PX;
                const height = Math.max(((item.end - item.start) / 60) * HOUR_PX - 2, 18);
                const style = { top, height, left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)` };
                if (item.kind === 'event') {
                  const e = item.event;
                  return (
                    <div key={item.id} className={`block event ${height <= 30 ? 'short' : ''}`} style={style} data-event-id={e.id}>
                      <span className="block-title">
                        {e.title}
                        {e.note && <span className="has-note" aria-label="Has your notes"> ✎</span>}
                      </span>
                      {height > 30 && <span className="block-time">{formatMinutes(e.startMinutes)}–{formatMinutes(e.endMinutes)}</span>}
                      <JoinLink meeting={e.meeting} compact={height <= 30} />
                    </div>
                  );
                }
                const t = item.task;
                const client = clientById.get(t.clientId);
                const cls = `block task ${height <= 30 ? 'short' : ''} ${t.section === 'waiting' ? 'waiting' : ''} ${urgencyClass(t, today)}`;
                const bstyle = { ...style, '--c': client?.color ?? '#888' } as React.CSSProperties;
                const btitle = `${t.title}\n${projectById.get(t.projectId)?.name ?? client?.name ?? ''}`;
                const inner = (
                  <>
                    <span className="block-title">
                      {isPriority(t, today) && <span className="pri-mark" aria-label="Priority">⚑ </span>}
                      {t.title}
                      {t.recurring && <span className="recur"> ↻</span>}
                    </span>
                    {height > 30 && <span className="block-time">{formatMinutes(t.dueMinutes!)} · {projectById.get(t.projectId)?.name ?? client?.name}</span>}
                  </>
                );
                if (editable) {
                  return (
                    <div key={item.id} className={`${cls} editable`} style={bstyle} title={btitle} data-task-id={t.id} draggable="true">
                      <button className="check" data-complete={t.id} aria-label="Complete task" />
                      {inner}
                    </div>
                  );
                }
                return (
                  <a key={item.id} href={t.url} target="_blank" rel="noreferrer" className={cls} style={bstyle} title={btitle}>
                    {inner}
                  </a>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="legend-note">
        <span className="key-event" /> Calendar event <span className="key-task" /> Task, coloured by client <span className="key-waiting" /> Waiting on someone
      </p>
    </div>
  );
}
