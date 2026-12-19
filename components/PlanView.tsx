import { NavLink as Link } from './NavLink';
import type { CalEvent, PlannerData, Task } from '@/lib/model';
import type { PlanBlock } from '@/lib/store';
import { addDays, formatMinutes, shortDate, todayKey, zoned } from '@/lib/time';
import { isPriority, priorityFirst, urgencyClass } from '@/lib/urgency';
import { QuickBlock, QuickHour } from './PlanQuick';
import { JoinLink } from './JoinLink';

const FIRST_HOUR = 7;
const LAST_HOUR = 21; // the last hour row starts at 9pm

const hourName = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`;

function ListItem({ task, color, project, today, logged }: { task: Task; color: string; project: string; today: string; logged: number }) {
  return (
    <li
      className={`plan-item ${urgencyClass(task, today)}`}
      style={{ '--c': color } as React.CSSProperties}
      data-task-id={task.id}
      draggable="true"
    >
      <button className="check round" data-complete={task.id} aria-label="Complete task" />
      <span className="plan-item-main">
        <span className="plan-item-title">
          {isPriority(task, today) && <span className="pri-mark" aria-label="Priority">⚑ </span>}
          {task.title}
          {task.recurring && <span className="recur"> ↻</span>}
        </span>
        <span className="plan-item-meta">
          {project}
          {task.dueDate && ` · ${task.dueDate === today ? 'Today' : shortDate(task.dueDate).replace(/^\w+ /, '')}`}
        </span>
      </span>
      {logged > 0 && <span className="logged-badge" title="Hours logged in the Hourly builder">{logged}h</span>}
    </li>
  );
}

export function PlanView({
  data,
  date,
  blocks,
  loggedByTask,
}: {
  data: PlannerData;
  date: string;
  blocks: PlanBlock[];
  loggedByTask: Record<string, number>;
}) {
  const today = todayKey();
  const editable = data.source === 'app';
  const clientById = new Map(data.clients.map((c) => [c.id, c]));
  const projectName = new Map(data.projects.map((p) => [p.id, p.name]));
  const nameOf = (t: Task) => projectName.get(t.projectId) ?? clientById.get(t.clientId)?.name ?? '';

  // To do list: Priority first, then by date, undated last.
  const todo = priorityFirst(
    data.tasks
      .filter((t) => t.section === 'todo')
      .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')),
    today,
  );
  const groups = data.clients.map((c) => ({ client: c, tasks: todo.filter((t) => t.clientId === c.id) })).filter((g) => g.tasks.length);
  const topPicks = todo.filter((t) => isPriority(t, today)).slice(0, 8);

  const events = data.events.filter((e) => e.date === date);
  const allDay = events.filter((e) => e.allDay);
  const timed = events.filter((e) => !e.allDay);
  let first = FIRST_HOUR;
  let last = LAST_HOUR;
  for (const b of blocks) (first = Math.min(first, b.hour)), (last = Math.max(last, b.hour));
  for (const e of timed) (first = Math.min(first, Math.floor(e.startMinutes / 60))), (last = Math.max(last, Math.ceil(e.endMinutes / 60) - 1));
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const nowHour = date === today ? Math.floor(zoned(new Date()).minutes / 60) : -1;
  const eventsIn = (h: number): CalEvent[] => timed.filter((e) => e.startMinutes < (h + 1) * 60 && e.endMinutes > h * 60);

  const planned = blocks.length;
  const logged = blocks.filter((b) => b.logged).length;
  const done = new Set(blocks.filter((b) => b.done).map((b) => b.taskId ?? b.id)).size;
  const label = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : date === addDays(today, -1) ? 'Yesterday' : '';

  if (!editable) {
    return (
      <div className="empty-state">
        <h2>Hourly builder</h2>
        <p>Copy your tasks from Todoist first (Settings). Then you can plan your day here hour by hour.</p>
      </div>
    );
  }

  return (
    <div className="plan">
      <header className="page-head">
        <div>
          <h1>
            {label && <span className="plan-label">{label} · </span>}
            {shortDate(date)}
          </h1>
          <div className="stats">
            <span><b>{planned}h</b> planned</span>
            <span><b>{logged}h</b> worked</span>
            <span><b>{done}</b> completed</span>
          </div>
        </div>
        <div className="week-nav">
          <Link href={`/plan?date=${addDays(date, -1)}`} aria-label="Previous day">‹</Link>
          <Link href="/plan" className="today-btn">Today</Link>
          <Link href={`/plan?date=${addDays(date, 1)}`} aria-label="Next day">›</Link>
        </div>
      </header>

      <div className="plan-cols">
        <aside className="plan-list" data-drop-unplan="1" aria-label="To do">
          <div className="plan-list-head">
            <h2>To do</h2>
            <span className="kbd-hint">Drag onto an hour</span>
          </div>
          {topPicks.length > 0 && (
            <section className="plan-group">
              <div className="plan-group-title pri">⚑ Priority</div>
              <ul>
                {topPicks.map((t) => (
                  <ListItem key={`p-${t.id}`} task={t} color={clientById.get(t.clientId)?.color ?? '#888'} project={nameOf(t)} today={today} logged={loggedByTask[t.id] ?? 0} />
                ))}
              </ul>
            </section>
          )}
          {groups.map(({ client, tasks }) => (
            <details key={client.id} className="plan-group" open style={{ '--c': client.color } as React.CSSProperties}>
              <summary className="plan-group-title"><span className="swatch" />{client.name}<span className="client-count">{tasks.length}</span></summary>
              <ul>
                {tasks.map((t) => (
                  <ListItem key={t.id} task={t} color={client.color} project={nameOf(t)} today={today} logged={loggedByTask[t.id] ?? 0} />
                ))}
              </ul>
            </details>
          ))}
          {todo.length === 0 && <p className="peek-empty">Nothing to do. Nice.</p>}
        </aside>

        <section className="plan-day">
          {allDay.length > 0 && (
            <div className="plan-allday">
              {allDay.map((e) => (
                <span key={e.id} className="plan-event" data-event-id={e.id}>
                  {e.title}
                  <JoinLink meeting={e.meeting} />
                </span>
              ))}
            </div>
          )}
          {hours.map((h) => {
            const inHour = blocks.filter((b) => b.hour === h);
            const evs = eventsIn(h);
            return (
              <div key={h} className={`plan-row ${h === nowHour ? 'now' : ''} ${date < today || (date === today && h < nowHour) ? 'past' : ''}`}>
                <div className="plan-hour">
                  {hourName(h)}
                  <button
                    className="timer-start"
                    data-timer-start=""
                    data-timer-label={
                      inHour.length ? inHour.map((b) => b.title).join(' + ') : `${hourName(h)}–${hourName(h + 1)} focus hour`
                    }
                    data-timer-plans={inHour.filter((b) => b.taskId && !b.logged).map((b) => b.id).join(',')}
                    title="Start a one-hour countdown for this hour"
                  >
                    ▶ Start timer
                  </button>
                </div>
                <div className="plan-slot" data-drop-hour={h} data-plan-date={date}>
                  {evs.map((e) => (
                    <span key={e.id} className="plan-event" data-event-id={e.id}>
                      {e.title} <small>{formatMinutes(e.startMinutes)}–{formatMinutes(e.endMinutes)}</small>
                      <JoinLink meeting={e.meeting} />
                    </span>
                  ))}
                  {inHour.map((b) => {
                    if (!b.taskId) return <QuickBlock key={b.id} id={b.id} text={b.title} done={b.done} />;
                    const c = clientById.get(b.clientId);
                    return (
                      <div
                        key={b.id}
                        className={`plan-block ${b.logged ? 'logged' : ''} ${b.done ? 'done' : ''} ${b.flagged ? 'is-priority' : ''}`}
                        style={{ '--c': c?.color ?? '#888' } as React.CSSProperties}
                        data-task-id={b.taskId}
                        data-plan-id={b.id}
                        draggable="true"
                      >
                        <span className="plan-block-main">
                          <span className="plan-block-title">{b.title}</span>
                          <span className="plan-item-meta">{b.projectName}</span>
                        </span>
                        <button
                          className={`plan-log ${b.logged ? 'on' : ''}`}
                          data-plan-log={b.id}
                          data-logged={b.logged ? '1' : ''}
                          title={b.logged ? 'Undo: remove this hour from the notes' : 'I worked on this for this hour (adds it to the notes)'}
                        >
                          {b.logged ? '✓ Worked 1h' : 'Worked 1h'}
                        </button>
                        {b.done ? (
                          <span className="plan-done">Completed</span>
                        ) : (
                          <button className="plan-complete" data-complete={b.taskId} title="The task is finished">Complete</button>
                        )}
                        <button className="plan-remove" data-plan-remove={b.id} aria-label="Remove from this hour" title="Remove from this hour">×</button>
                      </div>
                    );
                  })}
                  <QuickHour date={date} hour={h} hasItems={inHour.length + evs.length > 0} />
                </div>
              </div>
            );
          })}
          <p className="legend-note">
            "Worked 1h" adds a line to the task's notes, for example "Worked 1h · {shortDate(date)}, 1pm–2pm". "Complete" finishes the task. Drag a block to
            another hour to move it, or back onto the list to remove it. Click an open part of an hour to type a quick task that only lives here.
          </p>
        </section>
      </div>
    </div>
  );
}
