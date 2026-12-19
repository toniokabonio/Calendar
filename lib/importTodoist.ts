import 'server-only';
import { getAll, parseDue, type TdProject, type TdSection, type TdTask } from './todoist';
import { mutate, newId, type TaskRec } from './docstore';
import { parseRule } from './recurrence';
import { clientColor } from './colors';
import { todayKey, zoned } from './time';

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
 * repeat rules and descriptions) and task comments from Todoist into the app's storage.
 * Safe to run again: items already imported are updated, nothing is deleted.
 */
export async function importFromTodoist(token: string): Promise<ImportSummary> {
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
  const depth = (p: TdProject) => {
    let d = 0;
    for (let cur = p; cur.parent_id && byId.has(cur.parent_id) && d < 20; cur = byId.get(cur.parent_id)!) d++;
    return d;
  };
  const tops = live.filter((p) => !p.parent_id);
  const subs = live.filter((p) => p.parent_id).sort((a, b) => depth(a) - depth(b));
  const sectionName = new Map(sections.map((s) => [s.id, s.name]));
  const open = tasks.filter((t) => !t.checked && byId.has(t.project_id));

  // Comments are fetched before saving so the write itself is quick.
  const fetched = new Map<string, TdComment[]>();
  for (const t of open.filter((x) => (x.note_count ?? 1) > 0).slice(0, 400)) {
    try {
      fetched.set(t.id, await getAll<TdComment>(`/comments?task_id=${encodeURIComponent(t.id)}`, token));
    } catch {
      /* skip this task's comments */
    }
  }

  return mutate((doc) => {
    const summary: ImportSummary = { clients: 0, projects: 0, tasks: 0, comments: 0, unreadRepeats: [] };
    const now = new Date().toISOString();
    const clientIds = new Map<string, string>();
    const projectIds = new Map<string, string>();
    const taskIds = new Map<string, string>();

    const clientsByTd = new Map(doc.clients.filter((c) => c.todoistId).map((c) => [c.todoistId!, c]));
    for (const [i, p] of tops.entries()) {
      const name = isInbox(p) ? 'Inbox' : p.name;
      const sort = isInbox(p) ? -1 : (p.child_order ?? i);
      let rec = clientsByTd.get(p.id);
      if (rec) Object.assign(rec, { name, sort });
      else {
        rec = { id: newId('c'), name, color: clientColor(isInbox(p) ? 'inbox' : name, i), sort, todoistId: p.id };
        doc.clients.push(rec);
      }
      clientIds.set(p.id, rec.id);
      summary.clients++;
    }

    const projectsByTd = new Map(doc.projects.filter((x) => x.todoistId).map((x) => [x.todoistId!, x]));
    for (const p of subs) {
      const clientId = clientIds.get(rootOf(p).id)!;
      const parent = byId.get(p.parent_id!);
      const parentId = parent && parent.parent_id ? projectIds.get(parent.id) ?? null : null;
      const fields = { clientId, parentId, name: p.name, sort: p.child_order ?? 0 };
      let rec = projectsByTd.get(p.id);
      if (rec) Object.assign(rec, fields);
      else {
        rec = { id: newId('p'), ...fields, todoistId: p.id };
        doc.projects.push(rec);
      }
      projectIds.set(p.id, rec.id);
      summary.projects++;
    }

    const tasksByTd = new Map(doc.tasks.filter((x) => x.todoistId).map((x) => [x.todoistId!, x]));
    for (const t of open) taskIds.set(t.id, tasksByTd.get(t.id)?.id ?? newId('t'));
    for (const t of open) {
      const project = byId.get(t.project_id)!;
      const due = t.due ? parseDue(t.due) : undefined;
      const recurrence = t.due?.is_recurring ? t.due.string ?? null : null;
      if (recurrence && !parseRule(recurrence)) summary.unreadRepeats.push({ title: t.content, rule: recurrence });
      const fields = {
        clientId: clientIds.get(rootOf(project).id)!,
        projectId: project.parent_id ? projectIds.get(project.id)! : null,
        parentId: t.parent_id ? taskIds.get(t.parent_id) ?? null : null,
        title: t.content,
        notes: t.description || null,
        section: (t.section_id && /wait/i.test(sectionName.get(t.section_id) ?? '') ? 'waiting' : 'todo') as TaskRec['section'],
        priority: (5 - Math.min(4, Math.max(1, t.priority))) as TaskRec['priority'],
        dueDate: due?.dueDate ?? null,
        dueMinutes: due?.dueMinutes ?? null,
        durationMinutes: t.duration ? (t.duration.unit === 'day' ? t.duration.amount * 1440 : t.duration.amount) : null,
        recurrence,
        updatedAt: now,
      };
      const rec = tasksByTd.get(t.id);
      // Best guess at when it went into Waiting: Todoist's last change to it.
      const waitingSince =
        fields.section !== 'waiting' ? null
        : rec?.section === 'waiting' && rec.waitingSince ? rec.waitingSince
        : t.updated_at ? zoned(new Date(t.updated_at)).date : todayKey();
      if (rec) Object.assign(rec, fields, { waitingSince });
      else
        doc.tasks.push({
          id: taskIds.get(t.id)!,
          ...fields,
          sort: t.child_order ?? 0,
          completedAt: null,
          waitingSince,
          todoistId: t.id,
          createdAt: now,
        });
      summary.tasks++;
    }

    const commentsByTd = new Map(doc.comments.filter((c) => c.todoistId).map((c) => [c.todoistId!, c]));
    for (const [tdTask, list] of fetched) {
      for (const c of list) {
        if (c.is_deleted || !c.content) continue;
        const rec = commentsByTd.get(c.id);
        if (rec) rec.body = c.content;
        else doc.comments.push({ id: newId('m'), taskId: taskIds.get(tdTask)!, body: c.content, postedAt: c.posted_at, todoistId: c.id });
        summary.comments++;
      }
    }
    return summary;
  });
}
