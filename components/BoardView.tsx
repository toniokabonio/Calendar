import { NavLink as Link } from './NavLink';
import { WorkLog } from './WorkLog';
import type { Client, PlannerData, SubProject, Task, WorkLogEntry } from '@/lib/model';
import { TZ, shortDate, todayKey } from '@/lib/time';
import { isPriority, priorityFirst, urgencyClass } from '@/lib/urgency';

function byUrgency(a: Task, b: Task): number {
  if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
  if (!!a.dueDate !== !!b.dueDate) return a.dueDate ? -1 : 1;
  return 0;
}

function TaskLine({ task, today, subCount, editable, depth = 0 }: { task: Task; today: string; subCount: number; editable: boolean; depth?: number }) {
  const late = task.dueDate && task.dueDate < today && task.section === 'todo';
  const dueToday = task.dueDate === today;
  return (
    <li
      className={`tline ${editable ? 'editable' : ''} ${depth ? 'sub' : ''} ${urgencyClass(task, today)}`}
      style={depth ? ({ '--depth': depth } as React.CSSProperties) : undefined}
      data-task-id={editable ? task.id : undefined}
      draggable={editable ? 'true' : undefined}
    >
      {editable ? (
        <button className="check round" data-complete={task.id} aria-label="Complete task" />
      ) : (
        <span className="prio-dot" />
      )}
      {editable ? (
        <span className="tline-title">
          {isPriority(task, today) && <span className="pri-mark" aria-label="Priority">⚑ </span>}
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
  flagged = false,
  reorderable = false,
  worklog,
  full = false,
}: {
  id: string;
  name: string;
  tasks: Task[];
  client: Client;
  today: string;
  editable: boolean;
  flagged?: boolean;
  reorderable?: boolean;
  /** This project's work log, newest first (undefined when tasks aren't in the app) */
  worklog?: WorkLogEntry[];
  /** The expanded client view: every to-do with its subtasks, everything open */
  full?: boolean;
}) {
  const top = tasks.filter((t) => !t.parentId);
  const subs = new Map<string, number>();
  tasks.forEach((t) => t.parentId && subs.set(t.parentId, (subs.get(t.parentId) ?? 0) + 1));
  const todo = priorityFirst(top.filter((t) => t.section === 'todo').sort(byUrgency), today);
  const waiting = priorityFirst(top.filter((t) => t.section === 'waiting').sort(byUrgency), today);
  const next = todo.find((t) => t.dueDate);
  const late = todo.some((t) => t.dueDate && t.dueDate < today);
  const shown = full ? todo : todo.slice(0, 5);
  // In the expanded view, subtasks sit under their parent.
  const childrenOf = (parentId: string) => tasks.filter((t) => t.parentId === parentId);
  const withSubs = (list: Task[]) => {
    const out: { task: Task; depth: number }[] = [];
    const walk = (t: Task, depth: number) => {
      out.push({ task: t, depth });
      if (full && depth < 4) childrenOf(t.id).forEach((c) => walk(c, depth + 1));
    };
    list.forEach((t) => walk(t, 0));
    return out;
  };

  return (
    <article
      className={`pcard ${todo.length === 0 ? 'empty' : ''} ${flagged ? 'is-priority' : ''}`}
      style={{ '--c': client.color } as React.CSSProperties}
      data-drop-project={editable ? id : undefined}
      data-reorder-id={editable && reorderable ? id : undefined}
      data-client={client.id}
    >
      <header className="pcard-head">
        {editable && reorderable && (
          <span className="pcard-handle" draggable="true" data-project-drag={id} title="Drag to reorder" aria-label="Drag to reorder">⠿</span>
        )}
        <h3>{name}</h3>
        {flagged && <span className="ptag">Priority</span>}
        {editable && reorderable && (
          <button className={`flag-btn ${flagged ? 'on' : ''}`} data-project-flag={id} data-flagged={flagged ? '1' : ''} title={flagged ? 'Remove Priority' : 'Mark as Priority'} aria-label={flagged ? 'Remove Priority' : 'Mark as Priority'}>
            ⚑
          </button>
        )}
      </header>
      <div className="pcard-counts">
        <span className="count todo"><b>{todo.length}</b> to do</span>
        <span className={`count wait ${waiting.length ? 'has' : ''}`}><b>{waiting.length}</b> waiting</span>
        {next && <span className={`count next ${late ? 'late' : ''}`}>{late ? 'Overdue' : `Next ${next.dueDate === today ? 'today' : shortDate(next.dueDate!).replace(/^\w+ /, '')}`}</span>}
      </div>
      {shown.length > 0 && (
        <ul className="tlist" data-drop-project={editable ? id : undefined} data-drop-section={editable ? 'todo' : undefined}>
          {withSubs(shown).map(({ task: t, depth }) => (
            <TaskLine key={t.id} task={t} today={today} subCount={full ? 0 : subs.get(t.id) ?? 0} editable={editable} depth={depth} />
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
        <details className="more waiting" open={full} data-drop-project={editable ? id : undefined} data-drop-section={editable ? 'waiting' : undefined}>
          <summary>Waiting on others · {waiting.length}</summary>
          <ul className="tlist">
            {withSubs(waiting).map(({ task: t, depth }) => (
              <TaskLine key={t.id} task={t} today={today} subCount={full ? 0 : subs.get(t.id) ?? 0} editable={editable} depth={depth} />
            ))}
          </ul>
        </details>
      )}
      {worklog && (
        <details className="more worklog" open={full}>
          <summary>
            Work log{worklog.length ? ` · ${worklog.length}` : ''}
            {!full && worklog[0] && <span className="wlog-last"> — {worklog[0].text}</span>}
          </summary>
          <WorkLog projectId={id} entries={worklog} timeZone={TZ} limit={full ? 10 : 5} editable={editable} />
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

/**
 * A client's cards: projects with something to do first (Priority ones on top,
 * then your own order), projects with nothing to do at the bottom.
 */
function cardsFor(c: Client, projects: SubProject[], tasks: Task[]) {
  const direct = tasks.filter((t) => t.projectId === c.id);
  const cards = projects.map((p, i) => ({
    id: p.id,
    name: p.name,
    general: false,
    flagged: !!p.flagged,
    sort: p.sort ?? i,
    tasks: tasks.filter((t) => t.projectId === p.id),
  }));
  if (direct.length > 0 || projects.length === 0) cards.unshift({ id: c.id, name: c.name, general: true, flagged: false, sort: -1, tasks: direct });
  const hasTodo = (x: (typeof cards)[number]) => x.tasks.some((t) => !t.parentId && t.section === 'todo');
  return cards.sort(
    (a, b) => Number(!hasTodo(a)) - Number(!hasTodo(b)) || Number(!a.flagged) - Number(!b.flagged) || a.sort - b.sort,
  );
}

/** One client, opened up: every project with all its to-dos, subtasks, waiting items and work log. */
function ClientFocus({ data, client }: { data: PlannerData; client: Client }) {
  const today = todayKey();
  const editable = data.source === 'app';
  const projects = data.projects.filter((p) => p.clientId === client.id);
  const tasks = data.tasks.filter((t) => t.clientId === client.id);
  const top = tasks.filter((t) => !t.parentId);
  const todo = top.filter((t) => t.section === 'todo');
  const logFor = (pid: string) => (data.worklog ? data.worklog.filter((e) => e.projectId === pid) : undefined);
  const cards = cardsFor(client, projects, data.tasks);
  return (
    <div className="board client-focus" style={{ '--c': client.color } as React.CSSProperties}>
      <header className="page-head">
        <div>
          <Link href="/board" className="back-link">‹ All clients</Link>
          <h1 className="focus-title">
            <Link href={`/board#client-${client.id}`} title="Back to all clients">
              <span className="swatch" /> {client.name}
            </Link>
          </h1>
          <div className="stats">
            <span><b>{projects.length}</b> projects</span>
            <span><b>{todo.length}</b> to do</span>
            <span><b>{top.filter((t) => t.section === 'waiting').length}</b> waiting</span>
            <span><b>{todo.filter((t) => t.dueDate && t.dueDate < today).length}</b> overdue</span>
            <span><b>{tasks.length - top.length}</b> subtasks</span>
          </div>
        </div>
      </header>
      <div className="focus-grid">
        {cards.map((card) => (
          <ProjectCard
            key={card.id}
            id={card.id}
            name={card.general ? (projects.length ? 'General' : client.name) : card.name}
            tasks={card.tasks}
            client={client}
            today={today}
            editable={editable}
            flagged={card.flagged}
            reorderable={!card.general}
            worklog={logFor(card.id)}
            full
          />
        ))}
      </div>
    </div>
  );
}

export function BoardView({ data, focus }: { data: PlannerData; focus?: string }) {
  const today = todayKey();
  const editable = data.source === 'app';
  const focused = focus ? data.clients.find((c) => c.id === focus) : undefined;
  if (focused) return <ClientFocus data={data} client={focused} />;
  const logFor = (pid: string) => (data.worklog ? data.worklog.filter((e) => e.projectId === pid) : undefined);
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
                <h2>
                  <Link href={`/board?client=${c.id}`} title={`Open ${c.name}: every to-do, subtask and work log`}>
                    {c.name}
                  </Link>
                </h2>
                <span className="client-count">{clientTasks.length}</span>
              </header>
              <div className="client-cards">
                {cardsFor(c, projects, data.tasks).map((card) =>
                  card.general ? (
                    <ProjectCard key={card.id} id={card.id} name={projects.length ? 'General' : c.name} tasks={card.tasks} client={c} today={today} editable={editable} worklog={logFor(card.id)} />
                  ) : (
                    <ProjectCard
                      key={card.id}
                      id={card.id}
                      name={card.name}
                      tasks={card.tasks}
                      client={c}
                      today={today}
                      editable={editable}
                      flagged={card.flagged}
                      reorderable
                      worklog={logFor(card.id)}
                    />
                  ),
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
