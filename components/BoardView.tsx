import type { Client, PlannerData, Task } from '@/lib/model';
import { shortDate, todayKey } from '@/lib/time';

function byUrgency(a: Task, b: Task): number {
  if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
  if (!!a.dueDate !== !!b.dueDate) return a.dueDate ? -1 : 1;
  return a.priority - b.priority;
}

function TaskLine({ task, today, subCount, editable }: { task: Task; today: string; subCount: number; editable: boolean }) {
  const late = task.dueDate && task.dueDate < today && task.section === 'todo';
  const dueToday = task.dueDate === today;
  return (
    <li
      className={`tline ${task.priority === 1 ? 'p1' : task.priority === 2 ? 'p2' : ''} ${editable ? 'editable' : ''}`}
      data-task-id={editable ? task.id : undefined}
      draggable={editable ? 'true' : undefined}
    >
      {editable ? (
        <button className="check round" data-complete={task.id} aria-label="Complete task" />
      ) : (
        <span className="prio-dot" aria-label={task.priority <= 2 ? `P${task.priority}` : undefined} />
      )}
      {editable ? (
        <span className="tline-title">
          {task.title}
          {task.recurring && <span className="recur"> ↻</span>}
          {subCount > 0 && <span className="subcount"> +{subCount}</span>}
          {!!task.commentCount && <span className="subcount"> 💬{task.commentCount}</span>}
        </span>
      ) : (
        <a href={task.url} target="_blank" rel="noreferrer" className="tline-title">
          {task.title}
          {task.recurring && <span className="recur"> ↻</span>}
          {subCount > 0 && <span className="subcount"> +{subCount}</span>}
        </a>
      )}
      {task.dueDate && (
        <span className={`tline-due ${late ? 'late' : ''} ${dueToday ? 'now' : ''}`}>{dueToday ? 'Today' : shortDate(task.dueDate).replace(/^\w+ /, '')}</span>
      )}
    </li>
  );
}

function ProjectCard({
  id,
  name,
  tasks,
  client,
  today,
  editable,
}: {
  id: string;
  name: string;
  tasks: Task[];
  client: Client;
  today: string;
  editable: boolean;
}) {
  const top = tasks.filter((t) => !t.parentId);
  const subs = new Map<string, number>();
  tasks.forEach((t) => t.parentId && subs.set(t.parentId, (subs.get(t.parentId) ?? 0) + 1));
  const todo = top.filter((t) => t.section === 'todo').sort(byUrgency);
  const waiting = top.filter((t) => t.section === 'waiting').sort(byUrgency);
  const p1 = todo.filter((t) => t.priority === 1).length;
  const next = todo.find((t) => t.dueDate);
  const late = todo.some((t) => t.dueDate && t.dueDate < today);
  const shown = todo.slice(0, 5);

  return (
    <article
      className={`pcard ${top.length === 0 ? 'empty' : ''}`}
      style={{ '--c': client.color } as React.CSSProperties}
      data-drop-project={editable ? id : undefined}
    >
      <header className="pcard-head">
        <h3>{name}</h3>
        {p1 > 0 && <span className="pflag">P1 ×{p1}</span>}
      </header>
      <div className="pcard-counts">
        <span className="count todo"><b>{todo.length}</b> to do</span>
        <span className={`count wait ${waiting.length ? 'has' : ''}`}><b>{waiting.length}</b> waiting</span>
        {next && <span className={`count next ${late ? 'late' : ''}`}>{late ? 'Overdue' : `Next ${next.dueDate === today ? 'today' : shortDate(next.dueDate!).replace(/^\w+ /, '')}`}</span>}
      </div>
      {shown.length > 0 && (
        <ul className="tlist" data-drop-project={editable ? id : undefined} data-drop-section={editable ? 'todo' : undefined}>
          {shown.map((t) => (
            <TaskLine key={t.id} task={t} today={today} subCount={subs.get(t.id) ?? 0} editable={editable} />
          ))}
        </ul>
      )}
      {todo.length > shown.length && (
        <details className="more">
          <summary>{todo.length - shown.length} more to do</summary>
          <ul className="tlist">
            {todo.slice(shown.length).map((t) => (
              <TaskLine key={t.id} task={t} today={today} subCount={subs.get(t.id) ?? 0} editable={editable} />
            ))}
          </ul>
        </details>
      )}
      {waiting.length > 0 && (
        <details className="more waiting" data-drop-project={editable ? id : undefined} data-drop-section={editable ? 'waiting' : undefined}>
          <summary>Waiting on others · {waiting.length}</summary>
          <ul className="tlist">
            {waiting.map((t) => (
              <TaskLine key={t.id} task={t} today={today} subCount={subs.get(t.id) ?? 0} editable={editable} />
            ))}
          </ul>
        </details>
      )}
      {top.length === 0 && <p className="pcard-empty">Nothing open</p>}
      {editable && (
        <button className="card-add" data-new-task="" data-project={id}>
          ＋ Add task
        </button>
      )}
    </article>
  );
}

export function BoardView({ data }: { data: PlannerData }) {
  const today = todayKey();
  const editable = data.source === 'app';
  return (
    <div className="board">
      <header className="page-head">
        <div>
          <h1>Clients</h1>
          <div className="stats">
            <span><b>{data.clients.length}</b> clients</span>
            <span><b>{data.projects.length}</b> projects</span>
            <span><b>{data.tasks.filter((t) => !t.parentId && t.section === 'todo').length}</b> to do</span>
            <span><b>{data.tasks.filter((t) => !t.parentId && t.section === 'waiting').length}</b> waiting</span>
          </div>
        </div>
      </header>
      <div className="board-cols">
        {data.clients.map((c) => {
          const projects = data.projects.filter((p) => p.clientId === c.id);
          const direct = data.tasks.filter((t) => t.projectId === c.id);
          if (!projects.length && !direct.length && c.name === 'Inbox') return null;
          const clientTasks = data.tasks.filter((t) => t.clientId === c.id && !t.parentId);
          return (
            <section key={c.id} id={`client-${c.id}`} className="client-col" style={{ '--c': c.color } as React.CSSProperties}>
              <header className="client-head">
                <span className="swatch" />
                <h2>{c.name}</h2>
                <span className="client-count">{clientTasks.length}</span>
              </header>
              <div className="client-cards">
                {(direct.length > 0 || projects.length === 0) && (
                  <ProjectCard id={c.id} name={projects.length ? 'General' : c.name} tasks={direct} client={c} today={today} editable={editable} />
                )}
                {projects.map((p) => (
                  <ProjectCard key={p.id} id={p.id} name={p.name} tasks={data.tasks.filter((t) => t.projectId === p.id)} client={c} today={today} editable={editable} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
