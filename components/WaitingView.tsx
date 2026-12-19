import type { Client, PlannerData, SubProject, Task } from '@/lib/model';
import { daysBetween, shortDate, todayKey } from '@/lib/time';

/** Ages at which a waiting item turns amber, then red. */
const AGING = 3;
const STALE = 7;
const BAR_DAYS = 21;

function ageClass(days: number | null) {
  if (days == null) return 'fresh';
  return days >= STALE ? 'stale' : days >= AGING ? 'aging' : 'fresh';
}

function ageText(days: number | null) {
  if (days == null) return 'Waiting';
  if (days <= 0) return 'Since today';
  return days === 1 ? '1 day' : `${days} days`;
}

function Row({ task, project, client, today, editable }: { task: Task; project?: SubProject; client: Client; today: string; editable: boolean }) {
  const days = task.waitingSince ? Math.max(0, daysBetween(task.waitingSince, today)) : null;
  const followUpLate = task.dueDate && task.dueDate <= today;
  return (
    <li
      className={`wrow ${ageClass(days)} ${editable ? 'editable' : ''} ${task.flagged ? 'is-priority' : ''}`}
      style={{ '--c': client.color } as React.CSSProperties}
      data-task-id={editable ? task.id : undefined}
      draggable={editable ? 'true' : undefined}
    >
      {editable ? <button className="check round" data-complete={task.id} aria-label="Complete task" /> : <span className="prio-dot" />}
      <div className="wrow-main">
        {editable ? (
          <span className="wrow-title">
            {task.flagged && <span className="pri-mark" aria-label="Priority">⚑ </span>}
            {task.title}
            {!!task.commentCount && <span className="subcount"> 💬{task.commentCount}</span>}
          </span>
        ) : (
          <a className="wrow-title" href={task.url} target="_blank" rel="noreferrer">{task.title}</a>
        )}
        <span className="wrow-project">{project?.name ?? client.name}</span>
      </div>
      <div className="wrow-age" title={task.waitingSince ? `Waiting since ${shortDate(task.waitingSince)}` : undefined}>
        <span className="age-bar"><i style={{ width: `${Math.min(100, ((days ?? 0) / BAR_DAYS) * 100)}%` }} /></span>
        <span className="age-text">{ageText(days)}</span>
      </div>
      <span className={`wrow-follow ${followUpLate ? 'late' : ''}`}>
        {task.dueDate ? (task.dueDate === today ? 'Follow up today' : `Follow up ${shortDate(task.dueDate).replace(/^\w+ /, '')}`) : ''}
      </span>
      {editable && (
        <button className="btn small ghost" data-set-section="todo" data-task={task.id} title="They replied: move it back to To do">
          Back to To do
        </button>
      )}
    </li>
  );
}

export function WaitingView({ data }: { data: PlannerData }) {
  const today = todayKey();
  const editable = data.source === 'app';
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  const age = (t: Task) => (t.waitingSince ? daysBetween(t.waitingSince, today) : -1);
  const waiting = data.tasks.filter((t) => t.section === 'waiting' && !t.parentId).sort((a, b) => Number(!a.flagged) - Number(!b.flagged) || age(b) - age(a));
  const stale = waiting.filter((t) => age(t) >= STALE).length;
  const followUps = waiting.filter((t) => t.dueDate && t.dueDate <= today).length;
  const oldest = waiting[0] && waiting[0].waitingSince ? age(waiting[0]) : null;

  const groups = data.clients
    .map((c) => ({ client: c, tasks: waiting.filter((t) => t.clientId === c.id) }))
    .filter((g) => g.tasks.length)
    .sort((a, b) => age(b.tasks[0]) - age(a.tasks[0]));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Waiting</h1>
          <div className="stats">
            <span><b>{waiting.length}</b> waiting on others</span>
            {stale > 0 && <span className="stat-stale"><b>{stale}</b> over a week</span>}
            {followUps > 0 && <span className="stat-late"><b>{followUps}</b> to follow up</span>}
            {oldest != null && oldest > 0 && <span>Oldest <b>{oldest} days</b></span>}
          </div>
        </div>
        <div className="age-key">
          <span className="fresh">Under {AGING} days</span>
          <span className="aging">{AGING}–{STALE - 1} days</span>
          <span className="stale">{STALE}+ days</span>
        </div>
      </div>

      {waiting.length === 0 ? (
        <div className="empty-state">
          <h2>Nothing waiting</h2>
          <p>Tasks in a project's Waiting section show up here, oldest first. Set a date on one to get a follow-up reminder.</p>
        </div>
      ) : (
        <div className="wgroups">
          {groups.map(({ client, tasks }) => (
            <section key={client.id} className="wgroup" style={{ '--c': client.color } as React.CSSProperties}>
              <header className="wgroup-head">
                <span className="swatch" />
                <h2>{client.name}</h2>
                <span className="client-count">{tasks.length}</span>
              </header>
              <ul className="wlist">
                {tasks.map((t) => (
                  <Row key={t.id} task={t} project={projects.get(t.projectId)} client={client} today={today} editable={editable} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {editable && waiting.length > 0 && (
        <p className="legend-note">Click a task to see its notes and subtasks, double-click to open it. Give it a date to set a follow-up day. "Back to To do" moves it to the project's To do list.</p>
      )}
    </>
  );
}
