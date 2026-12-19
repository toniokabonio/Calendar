import 'server-only';
import { getAll, parseDue, type TdProject, type TdSection, type TdTask } from './todoist';
import { migrate, newId, sql } from './db';
import { parseRule } from './recurrence';
import { clientColor } from './colors';

interface TdComment {
  id: string;
  content: string;
  posted_at: string;
  item_id?: string;
  task_id?: string;
  is_deleted?: boolean;
}

export interface ImportSummary {
  clients: number;
  projects: number;
  tasks: number;
  comments: number;
  /** Repeating tasks whose rule the app can't read yet; they won't repeat until fixed */
  unreadRepeats: { title: string; rule: string }[];
}

/**
 * Copies clients, projects, sections, open tasks (with subtasks, priorities, dates,
 * repeat rules and descriptions) and task comments from Todoist into the app's database.
 * Safe to run again: items already imported are updated, nothing is deleted.
 */
export async function importFromTodoist(token: string): Promise<ImportSummary> {
  await migrate();
  const db = sql();
  const [projects, sections, tasks] = await Promise.all([
    getAll<TdProject>('/projects', token),
    getAll<TdSection>('/sections', token),
    getAll<TdTask>('/tasks', token),
  ]);

  const live = projects.filter((p) => !p.is_archived);
  const byId = new Map(live.map((p) => [p.id, p]));
  const isInbox = (p: TdProject) => !!(p.inbox_project || p.is_inbox_project);
  const rootOf = (p: TdProject): TdProject => {
    let cur = p;
    for (let i = 0; i < 20 && cur.parent_id && byId.has(cur.parent_id); i++) cur = byId.get(cur.parent_id)!;
    return cur;
  };

  // Todoist id → app id, reusing earlier imports.
  const existing = async (table: 'clients' | 'projects' | 'tasks') => {
    const rows = await db`select id, todoist_id from ${db(table)} where todoist_id is not null`;
    return new Map(rows.map((r) => [r.todoist_id as string, r.id as string]));
  };
  const clientIds = await existing('clients');
  const projectIds = await existing('projects');
  const taskIds = await existing('tasks');

  const tops = live.filter((p) => !p.parent_id);
  const summary: ImportSummary = { clients: 0, projects: 0, tasks: 0, comments: 0, unreadRepeats: [] };

  await db.begin(async (tx) => {
    for (const [i, p] of tops.entries()) {
      const name = isInbox(p) ? 'Inbox' : p.name;
      const id = clientIds.get(p.id) ?? newId('c');
      clientIds.set(p.id, id);
      await tx`
        insert into clients (id, name, color, sort, todoist_id)
        values (${id}, ${name}, ${clientColor(isInbox(p) ? 'inbox' : name, i)}, ${isInbox(p) ? -1 : (p.child_order ?? i)}, ${p.id})
        on conflict (todoist_id) do update set name = excluded.name, sort = excluded.sort`;
      summary.clients++;
    }

    // Parents before children.
    const depth = (p: TdProject) => {
      let d = 0;
      for (let cur = p; cur.parent_id && byId.has(cur.parent_id); cur = byId.get(cur.parent_id)!) d++;
      return d;
    };
    const subs = live.filter((p) => p.parent_id).sort((a, b) => depth(a) - depth(b));
    for (const p of subs) {
      const id = projectIds.get(p.id) ?? newId('p');
      projectIds.set(p.id, id);
      const clientId = clientIds.get(rootOf(p).id)!;
      const parent = byId.get(p.parent_id!);
      const parentId = parent && parent.parent_id ? projectIds.get(parent.id) ?? null : null;
      await tx`
        insert into projects (id, client_id, parent_id, name, sort, todoist_id)
        values (${id}, ${clientId}, ${parentId}, ${p.name}, ${p.child_order ?? 0}, ${p.id})
        on conflict (todoist_id) do update set client_id = excluded.client_id, parent_id = excluded.parent_id,
          name = excluded.name, sort = excluded.sort`;
      summary.projects++;
    }

    const sectionName = new Map(sections.map((s) => [s.id, s.name]));
    const open = tasks.filter((t) => !t.checked && byId.has(t.project_id));
    for (const t of open) {
      const id = taskIds.get(t.id) ?? newId('t');
      taskIds.set(t.id, id);
    }
    // Parents before subtasks so the references hold.
    const level = (t: TdTask) => {
      let d = 0;
      const byTask = new Map(open.map((x) => [x.id, x]));
      for (let cur: TdTask | undefined = t; cur?.parent_id && d < 10; cur = byTask.get(cur.parent_id)) d++;
      return d;
    };
    open.sort((a, b) => level(a) - level(b));

    for (const t of open) {
      const project = byId.get(t.project_id)!;
      const clientId = clientIds.get(rootOf(project).id)!;
      const projectId = project.parent_id ? projectIds.get(project.id)! : null;
      const due = t.due ? parseDue(t.due) : undefined;
      const recurrence = t.due?.is_recurring ? t.due.string ?? null : null;
      if (recurrence && !parseRule(recurrence)) summary.unreadRepeats.push({ title: t.content, rule: recurrence });
      const section = t.section_id && /wait/i.test(sectionName.get(t.section_id) ?? '') ? 'waiting' : 'todo';
      const duration = t.duration ? (t.duration.unit === 'day' ? t.duration.amount * 1440 : t.duration.amount) : null;
      const parentId = t.parent_id ? taskIds.get(t.parent_id) ?? null : null;
      await tx`
        insert into tasks (id, client_id, project_id, parent_id, title, notes, section, priority, due_date, due_minutes,
                           duration_minutes, recurrence, sort, todoist_id)
        values (${taskIds.get(t.id)!}, ${clientId}, ${projectId}, ${parentId}, ${t.content}, ${t.description || null}, ${section},
                ${5 - Math.min(4, Math.max(1, t.priority))}, ${due?.dueDate ?? null}, ${due?.dueMinutes ?? null}, ${duration},
                ${recurrence}, ${t.child_order ?? 0}, ${t.id})
        on conflict (todoist_id) do update set client_id = excluded.client_id, project_id = excluded.project_id,
          parent_id = excluded.parent_id, title = excluded.title, notes = excluded.notes, section = excluded.section,
          priority = excluded.priority, due_date = excluded.due_date, due_minutes = excluded.due_minutes,
          duration_minutes = excluded.duration_minutes, recurrence = excluded.recurrence, updated_at = now()`;
      summary.tasks++;
    }
  });

  // Comments, only for tasks that have some (one request per task).
  const withNotes = tasks.filter((t) => !t.checked && taskIds.has(t.id) && (t.note_count ?? 1) > 0);
  for (const t of withNotes.slice(0, 400)) {
    let comments: TdComment[] = [];
    try {
      comments = await getAll<TdComment>(`/comments?task_id=${encodeURIComponent(t.id)}`, token);
    } catch {
      continue;
    }
    for (const c of comments) {
      if (c.is_deleted || !c.content) continue;
      await db`
        insert into comments (id, task_id, body, posted_at, todoist_id)
        values (${newId('c')}, ${taskIds.get(t.id)!}, ${c.content}, ${c.posted_at}, ${c.id})
        on conflict (todoist_id) do update set body = excluded.body`;
      summary.comments++;
    }
  }
  return summary;
}
