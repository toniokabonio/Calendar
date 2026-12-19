import 'server-only';
import type { Client, PlannerData, Priority, SectionKind, SubProject, Task } from './model';
import { migrate, newId, sql } from './db';
import { nextDue, parseRule } from './recurrence';
import { todayKey } from './time';
import { clientColor } from './colors';

interface TaskRow {
  id: string;
  client_id: string;
  project_id: string | null;
  parent_id: string | null;
  title: string;
  notes: string | null;
  section: SectionKind;
  priority: number;
  due_date: string | null;
  due_minutes: number | null;
  duration_minutes: number | null;
  recurrence: string | null;
  comment_count: number;
}

function toTask(r: TaskRow): Task {
  return {
    id: r.id,
    title: r.title,
    clientId: r.client_id,
    projectId: r.project_id ?? r.client_id,
    section: r.section,
    priority: r.priority as Priority,
    dueDate: r.due_date ?? undefined,
    dueMinutes: r.due_minutes ?? undefined,
    durationMinutes: r.duration_minutes ?? undefined,
    recurring: !!r.recurrence,
    recurrence: r.recurrence ?? undefined,
    parentId: r.parent_id ?? undefined,
    notes: r.notes ?? undefined,
    commentCount: Number(r.comment_count) || 0,
  };
}

/** True once anything has been imported or created in the app's database. */
export async function storeHasData(): Promise<boolean> {
  await migrate();
  const [row] = await sql()`select exists(select 1 from clients) as has`;
  return !!row.has;
}

export async function loadStore(): Promise<Pick<PlannerData, 'clients' | 'projects' | 'tasks'>> {
  await migrate();
  const db = sql();
  const [clientRows, projectRows, taskRows] = await Promise.all([
    db`select id, name, color from clients order by sort, created_at`,
    db`select id, client_id, parent_id, name from projects order by sort, created_at`,
    db<TaskRow[]>`
      select t.id, t.client_id, t.project_id, t.parent_id, t.title, t.notes, t.section, t.priority,
             to_char(t.due_date, 'YYYY-MM-DD') as due_date, t.due_minutes, t.duration_minutes, t.recurrence,
             (select count(*) from comments c where c.task_id = t.id)::int as comment_count
      from tasks t
      where t.completed_at is null
      order by t.sort, t.created_at`,
  ]);

  const clients: Client[] = clientRows.map((c) => ({ id: c.id, name: c.name, color: c.color }));
  const byId = new Map(projectRows.map((p) => [p.id as string, p]));
  const pathName = (id: string): string => {
    const names: string[] = [];
    let cur = byId.get(id);
    for (let i = 0; cur && i < 10; i++) {
      names.unshift(cur.name);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return names.join(' › ');
  };
  const projects: SubProject[] = projectRows.map((p) => ({ id: p.id, clientId: p.client_id, name: pathName(p.id) }));
  return { clients, projects, tasks: taskRows.map(toTask) };
}

// ---------- Task detail ----------

export interface TaskDetail extends Task {
  comments: { id: string; body: string; postedAt: string }[];
}

export async function getTask(id: string): Promise<TaskDetail | null> {
  await migrate();
  const db = sql();
  const [row] = await db<TaskRow[]>`
    select id, client_id, project_id, parent_id, title, notes, section, priority,
           to_char(due_date, 'YYYY-MM-DD') as due_date, due_minutes, duration_minutes, recurrence, 0 as comment_count
    from tasks where id = ${id}`;
  if (!row) return null;
  const comments = await db`select id, body, posted_at from comments where task_id = ${id} order by posted_at`;
  return {
    ...toTask(row),
    commentCount: comments.length,
    comments: comments.map((c) => ({ id: c.id, body: c.body, postedAt: new Date(c.posted_at).toISOString() })),
  };
}

// ---------- Changes ----------

export interface TaskInput {
  title: string;
  /** A project id, or a client id for tasks that sit directly in the client */
  projectId: string;
  section?: SectionKind;
  priority?: Priority;
  dueDate?: string | null;
  dueMinutes?: number | null;
  durationMinutes?: number | null;
  recurrence?: string | null;
  notes?: string | null;
  parentId?: string | null;
}

async function resolveContainer(projectId: string): Promise<{ clientId: string; projectId: string | null }> {
  const db = sql();
  const [p] = await db`select client_id from projects where id = ${projectId}`;
  if (p) return { clientId: p.client_id, projectId };
  const [c] = await db`select id from clients where id = ${projectId}`;
  if (c) return { clientId: c.id, projectId: null };
  throw new Error('That project no longer exists');
}

export async function createTask(input: TaskInput): Promise<string> {
  await migrate();
  const title = input.title.trim();
  if (!title) throw new Error('A task needs a title');
  const where = await resolveContainer(input.projectId);
  const id = newId('t');
  await sql()`
    insert into tasks (id, client_id, project_id, parent_id, title, notes, section, priority, due_date, due_minutes, duration_minutes, recurrence)
    values (${id}, ${where.clientId}, ${where.projectId}, ${input.parentId ?? null}, ${title}, ${input.notes ?? null},
            ${input.section ?? 'todo'}, ${input.priority ?? 4}, ${input.dueDate ?? null}, ${input.dueMinutes ?? null},
            ${input.durationMinutes ?? null}, ${input.recurrence?.trim() || null})`;
  return id;
}

export async function updateTask(id: string, input: Partial<TaskInput>): Promise<void> {
  await migrate();
  const db = sql();
  const patch: Record<string, unknown> = {};
  if (input.title !== undefined) {
    if (!input.title.trim()) throw new Error('A task needs a title');
    patch.title = input.title.trim();
  }
  if (input.projectId !== undefined) {
    const where = await resolveContainer(input.projectId);
    patch.client_id = where.clientId;
    patch.project_id = where.projectId;
  }
  if (input.section !== undefined) patch.section = input.section;
  if (input.priority !== undefined) patch.priority = input.priority;
  if (input.dueDate !== undefined) patch.due_date = input.dueDate || null;
  if (input.dueMinutes !== undefined) patch.due_minutes = input.dueMinutes;
  if (input.durationMinutes !== undefined) patch.duration_minutes = input.durationMinutes;
  if (input.recurrence !== undefined) patch.recurrence = input.recurrence?.trim() || null;
  if (input.notes !== undefined) patch.notes = input.notes?.trim() || null;
  if (!Object.keys(patch).length) return;
  patch.updated_at = new Date();
  await db`update tasks set ${db(patch)} where id = ${id}`;
  // Subtasks follow their parent when it moves to another project.
  if (patch.client_id) {
    await db`update tasks set client_id = ${patch.client_id as string}, project_id = ${patch.project_id as string | null} where parent_id = ${id}`;
  }
}

/**
 * Completes a task. A repeating task moves to its next date instead,
 * as long as its rule is understood. Returns the new due date for repeating tasks.
 */
export async function completeTask(id: string): Promise<{ nextDate?: string }> {
  await migrate();
  const db = sql();
  const [t] = await db`select recurrence, to_char(due_date, 'YYYY-MM-DD') as due_date from tasks where id = ${id}`;
  if (!t) throw new Error('Task not found');
  const rule = parseRule(t.recurrence);
  if (rule) {
    const next = nextDue(rule, t.due_date, todayKey());
    await db`update tasks set due_date = ${next}, updated_at = now() where id = ${id}`;
    return { nextDate: next };
  }
  await db`update tasks set completed_at = now(), updated_at = now() where id = ${id} or parent_id = ${id}`;
  return {};
}

export async function reopenTask(id: string): Promise<void> {
  await migrate();
  await sql()`update tasks set completed_at = null, updated_at = now() where id = ${id}`;
}

export async function deleteTask(id: string): Promise<void> {
  await migrate();
  await sql()`delete from tasks where id = ${id}`;
}

export async function addComment(taskId: string, body: string): Promise<void> {
  await migrate();
  if (!body.trim()) return;
  await sql()`insert into comments (id, task_id, body) values (${newId('c')}, ${taskId}, ${body.trim()})`;
}

export async function createProject(clientId: string, name: string, parentId?: string | null): Promise<string> {
  await migrate();
  if (!name.trim()) throw new Error('A project needs a name');
  const id = newId('p');
  await sql()`
    insert into projects (id, client_id, parent_id, name, sort)
    values (${id}, ${clientId}, ${parentId ?? null}, ${name.trim()},
            (select coalesce(max(sort), 0) + 1 from projects where client_id = ${clientId}))`;
  return id;
}

export async function createClient(name: string): Promise<string> {
  await migrate();
  if (!name.trim()) throw new Error('A client needs a name');
  const db = sql();
  const [{ n }] = await db`select count(*)::int as n from clients`;
  const id = newId('c');
  await db`insert into clients (id, name, color, sort) values (${id}, ${name.trim()}, ${clientColor(name, n)}, ${n})`;
  return id;
}

/** Everything in the database, for a downloadable backup. */
export async function exportAll() {
  await migrate();
  const db = sql();
  const [clients, projects, tasks, comments] = await Promise.all([
    db`select * from clients order by sort`,
    db`select * from projects order by client_id, sort`,
    db`select * from tasks order by created_at`,
    db`select * from comments order by posted_at`,
  ]);
  return { exportedAt: new Date().toISOString(), clients, projects, tasks, comments };
}
