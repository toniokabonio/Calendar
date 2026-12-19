import type { Client, Priority, SectionKind, SubProject, Task } from './model';
import { clientColor } from './colors';
import { zoned } from './time';

const API = process.env.TODOIST_API_BASE || 'https://api.todoist.com/api/v1';

export interface TdProject {
  id: string;
  name: string;
  parent_id: string | null;
  child_order?: number;
  inbox_project?: boolean;
  is_inbox_project?: boolean;
  is_archived?: boolean;
}
export interface TdSection {
  id: string;
  name: string;
  project_id: string;
}
export interface TdDue {
  string?: string;
  date: string;
  datetime?: string | null;
  is_recurring?: boolean;
}
export interface TdTask {
  id: string;
  content: string;
  project_id: string;
  section_id: string | null;
  parent_id: string | null;
  priority: number; // API: 4 = P1 … 1 = P4
  due: TdDue | null;
  duration: { amount: number; unit: 'minute' | 'day' } | null;
  checked?: boolean;
  description?: string;
  note_count?: number;
  child_order?: number;
  added_at?: string;
  updated_at?: string;
}

export async function getAll<T>(path: string, token: string): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 50; page++) {
    const url = new URL(API + path);
    url.searchParams.set('limit', '200');
    if (cursor) url.searchParams.set('cursor', cursor);
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Todoist ${path} answered ${res.status}`);
    const body = await res.json();
    if (Array.isArray(body)) return body as T[];
    out.push(...(body.results as T[]));
    cursor = body.next_cursor ?? null;
    if (!cursor) break;
  }
  return out;
}

export function parseDue(due: TdDue): { dueDate: string; dueMinutes?: number } {
  const raw = due.datetime || due.date;
  if (raw.length <= 10) return { dueDate: raw };
  // A fixed instant ("…Z" or with an offset) is converted; a floating time is already local.
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(raw)) {
    const z = zoned(new Date(raw));
    return { dueDate: z.date, dueMinutes: z.minutes };
  }
  const [d, t] = raw.split('T');
  const [h, m] = t.split(':').map(Number);
  return { dueDate: d, dueMinutes: h * 60 + m };
}

function sectionKind(name: string | undefined): SectionKind {
  return name && /wait/i.test(name) ? 'waiting' : 'todo';
}

export async function loadTodoist(token: string): Promise<{
  clients: Client[];
  projects: SubProject[];
  tasks: Task[];
}> {
  const [projects, sections, tasks] = await Promise.all([
    getAll<TdProject>('/projects', token),
    getAll<TdSection>('/sections', token),
    getAll<TdTask>('/tasks', token),
  ]);

  const live = projects.filter((p) => !p.is_archived);
  const byId = new Map(live.map((p) => [p.id, p]));
  const isInbox = (p: TdProject) => !!(p.inbox_project || p.is_inbox_project);

  // Top-level projects are clients. The inbox is its own client.
  const tops = live
    .filter((p) => !p.parent_id)
    .sort((a, b) => Number(isInbox(b)) - Number(isInbox(a)) || (a.child_order ?? 0) - (b.child_order ?? 0));
  const clients: Client[] = tops.map((p, i) => ({
    id: p.id,
    name: isInbox(p) ? 'Inbox' : p.name,
    color: clientColor(isInbox(p) ? 'inbox' : p.name, i),
  }));

  const rootOf = (p: TdProject): TdProject => {
    let cur = p;
    for (let i = 0; i < 20 && cur.parent_id && byId.has(cur.parent_id); i++) cur = byId.get(cur.parent_id)!;
    return cur;
  };
  const pathName = (p: TdProject): string => {
    const names: string[] = [];
    let cur: TdProject | undefined = p;
    while (cur && cur.parent_id) {
      names.unshift(cur.name);
      cur = byId.get(cur.parent_id);
    }
    return names.join(' › ');
  };

  const subProjects: SubProject[] = live
    .filter((p) => p.parent_id)
    .sort((a, b) => (a.child_order ?? 0) - (b.child_order ?? 0))
    .map((p) => ({ id: p.id, clientId: rootOf(p).id, name: pathName(p) }));

  const sectionName = new Map(sections.map((s) => [s.id, s.name]));

  const outTasks: Task[] = tasks
    .filter((t) => !t.checked && byId.has(t.project_id))
    .map((t) => {
      const project = byId.get(t.project_id)!;
      const due = t.due ? parseDue(t.due) : undefined;
      let durationMinutes: number | undefined;
      if (t.duration) durationMinutes = t.duration.unit === 'day' ? t.duration.amount * 1440 : t.duration.amount;
      return {
        id: t.id,
        title: t.content,
        clientId: rootOf(project).id,
        projectId: project.id,
        section: sectionKind(t.section_id ? sectionName.get(t.section_id) : undefined),
        priority: (5 - Math.min(4, Math.max(1, t.priority))) as Priority,
        dueDate: due?.dueDate,
        dueMinutes: due?.dueMinutes,
        durationMinutes,
        recurring: !!t.due?.is_recurring,
        parentId: t.parent_id ?? undefined,
        waitingSince: t.updated_at && sectionKind(t.section_id ? sectionName.get(t.section_id) : undefined) === 'waiting' ? zoned(new Date(t.updated_at)).date : undefined,
        url: `https://app.todoist.com/app/task/${t.id}`,
      };
    });

  return { clients, projects: subProjects, tasks: outTasks };
}
