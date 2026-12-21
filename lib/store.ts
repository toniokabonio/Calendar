import 'server-only';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Client, MeetingNote, PlannerData, Priority, SectionKind, SubProject, Task, WorkLogEntry } from './model';
import type { HeatEvent } from './heat';
import { mutate, newId, readDoc, type Doc, type NoteItemRec, type TaskRec } from './docstore';
import { noteToText, parseNoteText, parseTime, relink, type NoteLine } from './notes';
import { nextDue, parseRule } from './recurrence';
import { todayKey, zoned } from './time';
import { clientColor } from './colors';

const bySort = <T extends { sort: number }>(a: T, b: T) => a.sort - b.sort;

function toTask(t: TaskRec, commentCount: number): Task {
  return {
    id: t.id,
    title: t.title,
    clientId: t.clientId,
    projectId: t.projectId ?? t.clientId,
    section: t.section,
    priority: t.priority,
    flagged: !!t.flagged,
    dueDate: t.dueDate ?? undefined,
    dueMinutes: t.dueMinutes ?? undefined,
    durationMinutes: t.durationMinutes ?? undefined,
    recurring: !!t.recurrence,
    recurrence: t.recurrence ?? undefined,
    parentId: t.parentId ?? undefined,
    notes: t.notes ?? undefined,
    commentCount,
    waitingSince: t.section === 'waiting' ? t.waitingSince ?? zoned(new Date(t.updatedAt)).date : undefined,
  };
}

/** True once anything has been imported or created in the app. */
let knownToHaveData = false;
export async function storeHasData(): Promise<boolean> {
  // Once something is imported the store never goes back to empty, so skip the read.
  if (knownToHaveData) return true;
  knownToHaveData = (await readDoc()).clients.length > 0;
  return knownToHaveData;
}

export function viewOf(doc: Doc): Pick<PlannerData, 'clients' | 'projects' | 'tasks'> {
  const clients: Client[] = [...doc.clients].sort(bySort).map((c) => ({ id: c.id, name: c.name, color: c.color }));
  const byId = new Map(doc.projects.map((p) => [p.id, p]));
  const pathName = (id: string) => {
    const names: string[] = [];
    for (let cur = byId.get(id), i = 0; cur && i < 10; cur = cur.parentId ? byId.get(cur.parentId) : undefined, i++) names.unshift(cur.name);
    return names.join(' › ');
  };
  // Order projects by client, then parent before its children.
  const projects: SubProject[] = [];
  const add = (parentId: string | null, clientId: string) => {
    doc.projects
      .filter((p) => p.clientId === clientId && p.parentId === parentId)
      .sort(bySort)
      .forEach((p) => {
        projects.push({ id: p.id, clientId: p.clientId, name: pathName(p.id), sort: p.sort, flagged: !!p.flagged });
        add(p.id, clientId);
      });
  };
  clients.forEach((c) => add(null, c.id));

  const counts = new Map<string, number>();
  doc.comments.forEach((c) => counts.set(c.taskId, (counts.get(c.taskId) ?? 0) + 1));
  const tasks = doc.tasks
    .filter((t) => !t.completedAt)
    .sort(bySort)
    .map((t) => toTask(t, counts.get(t.id) ?? 0));
  return { clients, projects, tasks };
}

export async function loadStore() {
  await applyInbox().catch((err) => console.error('Inbox:', err));
  const doc = await readDoc();
  const worklog: WorkLogEntry[] = (doc.worklog ?? [])
    .map(({ id, projectId, at, text }) => ({ id, projectId, at, text }))
    .sort((a, b) => b.at.localeCompare(a.at));
  const noteDays = [...new Set((doc.notes ?? []).map((n) => n.date))];
  return { ...viewOf(doc), worklog, noteDays, eventNotes: doc.eventNotes ?? {}, movedAt: doc.movedAt };
}

/** Saves (or clears, when empty) your note on a calendar event. */
export async function setEventNote(key: string, text: string): Promise<void> {
  if (!key) throw new Error('Missing event');
  await mutate((doc) => {
    doc.eventNotes ??= {};
    if (text.trim()) doc.eventNotes[key] = { text: text.trim(), updatedAt: new Date().toISOString() };
    else delete doc.eventNotes[key];
  });
}

// ---------- Task detail ----------

export interface TaskDetail extends Task {
  comments: { id: string; body: string; postedAt: string }[];
  subtasks: { id: string; title: string; done: boolean; dueDate?: string }[];
  parent?: { id: string; title: string };
  clientName: string;
  clientColor: string;
  projectName: string;
}

export async function getTask(id: string): Promise<TaskDetail | null> {
  const doc = await readDoc();
  const t = doc.tasks.find((x) => x.id === id);
  if (!t) return null;
  const comments = doc.comments
    .filter((c) => c.taskId === id)
    .sort((a, b) => a.postedAt.localeCompare(b.postedAt))
    .map((c) => ({ id: c.id, body: c.body, postedAt: c.postedAt }));
  const subtasks = doc.tasks
    .filter((s) => s.parentId === id)
    .sort((a, b) => Number(!!a.completedAt) - Number(!!b.completedAt) || a.sort - b.sort)
    .map((s) => ({ id: s.id, title: s.title, done: !!s.completedAt, dueDate: s.dueDate ?? undefined }));
  const parentRec = t.parentId ? doc.tasks.find((x) => x.id === t.parentId) : undefined;
  const client = doc.clients.find((c) => c.id === t.clientId);
  const view = viewOf({ ...doc, tasks: [] });
  const project = t.projectId ? view.projects.find((p) => p.id === t.projectId) : undefined;
  return {
    ...toTask(t, comments.length),
    comments,
    subtasks,
    parent: parentRec ? { id: parentRec.id, title: parentRec.title } : undefined,
    clientName: client?.name ?? '',
    clientColor: client?.color ?? '#888',
    projectName: project?.name ?? client?.name ?? '',
  };
}

// ---------- Changes ----------

export interface TaskInput {
  title: string;
  /** A project id, or a client id for tasks that sit directly in the client */
  projectId: string;
  section?: SectionKind;
  priority?: Priority;
  flagged?: boolean;
  dueDate?: string | null;
  dueMinutes?: number | null;
  durationMinutes?: number | null;
  recurrence?: string | null;
  notes?: string | null;
  parentId?: string | null;
}

function resolveContainer(doc: Doc, id: string): { clientId: string; projectId: string | null } {
  const p = doc.projects.find((x) => x.id === id);
  if (p) return { clientId: p.clientId, projectId: p.id };
  const c = doc.clients.find((x) => x.id === id);
  if (c) return { clientId: c.id, projectId: null };
  throw new Error('That project no longer exists');
}

function findTask(doc: Doc, id: string): TaskRec {
  const t = doc.tasks.find((x) => x.id === id);
  if (!t) throw new Error('Task not found');
  return t;
}

export async function createTask(input: TaskInput): Promise<string> {
  if (!input.title.trim()) throw new Error('A task needs a title');
  return mutate((doc) => insertTask(doc, input));
}

/** Adds a task to the document (inside a change that saves it). */
function insertTask(doc: Doc, input: TaskInput): string {
  const title = input.title.trim();
  if (!title) throw new Error('A task needs a title');
  const where = resolveContainer(doc, input.projectId);
  const now = new Date().toISOString();
  const id = newId('t');
  doc.tasks.push({
    id,
    ...where,
    parentId: input.parentId ?? null,
    title,
    notes: input.notes?.trim() || null,
    section: input.section ?? 'todo',
    priority: input.priority ?? 4,
    flagged: !!input.flagged,
    dueDate: input.dueDate || null,
    dueMinutes: input.dueMinutes ?? null,
    durationMinutes: input.durationMinutes ?? null,
    recurrence: input.recurrence?.trim() || null,
    sort: Math.max(0, ...doc.tasks.map((t) => t.sort)) + 1,
    completedAt: null,
    waitingSince: input.section === 'waiting' ? todayKey() : null,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export async function updateTask(id: string, input: Partial<TaskInput>): Promise<void> {
  if (input.title !== undefined && !input.title.trim()) throw new Error('A task needs a title');
  await mutate((doc) => {
    const t = findTask(doc, id);
    if (input.title !== undefined) t.title = input.title.trim();
    if (input.projectId !== undefined) {
      const where = resolveContainer(doc, input.projectId);
      t.clientId = where.clientId;
      t.projectId = where.projectId;
      // Subtasks follow their parent.
      doc.tasks.filter((s) => s.parentId === id).forEach((s) => Object.assign(s, where));
    }
    if (input.section !== undefined && input.section !== t.section) {
      t.section = input.section;
      t.waitingSince = input.section === 'waiting' ? todayKey() : null;
    }
    if (input.priority !== undefined) t.priority = input.priority;
    if (input.flagged !== undefined) t.flagged = input.flagged;
    if (input.dueDate !== undefined) t.dueDate = input.dueDate || null;
    if (input.dueMinutes !== undefined) t.dueMinutes = input.dueMinutes;
    if (input.durationMinutes !== undefined) t.durationMinutes = input.durationMinutes;
    if (input.recurrence !== undefined) t.recurrence = input.recurrence?.trim() || null;
    if (input.notes !== undefined) t.notes = input.notes?.trim() || null;
    t.updatedAt = new Date().toISOString();
  });
}

/**
 * Completes a task. A repeating task moves to its next date instead, as long as
 * its rule is understood. Returns the new due date for repeating tasks.
 */
export async function completeTask(id: string): Promise<{ nextDate?: string }> {
  return mutate((doc) => {
    const t = findTask(doc, id);
    const now = new Date().toISOString();
    (doc.completions ??= []).push({ taskId: t.id, projectId: t.projectId ?? t.clientId, at: now });
    const rule = parseRule(t.recurrence);
    if (rule) {
      t.dueDate = nextDue(rule, t.dueDate, todayKey());
      t.updatedAt = now;
      return { nextDate: t.dueDate };
    }
    t.completedAt = now;
    doc.tasks.filter((s) => s.parentId === id && !s.completedAt).forEach((s) => (s.completedAt = now));
    return {};
  });
}

export async function reopenTask(id: string): Promise<void> {
  await mutate((doc) => {
    const t = findTask(doc, id);
    const when = t.completedAt;
    t.completedAt = null;
    // It no longer counts as done on the Heatmap.
    const last = (doc.completions ?? []).map((c) => c.taskId).lastIndexOf(id);
    if (last >= 0) doc.completions!.splice(last, 1);
    // Bring back subtasks that were completed along with it.
    doc.tasks.filter((s) => s.parentId === id && s.completedAt === when).forEach((s) => (s.completedAt = null));
  });
}

export async function deleteTask(id: string): Promise<void> {
  await mutate((doc) => {
    const gone = new Set([id]);
    // Subtasks, and their subtasks, go too.
    for (let grew = true; grew; ) {
      grew = false;
      for (const t of doc.tasks) if (t.parentId && gone.has(t.parentId) && !gone.has(t.id)) gone.add(t.id), (grew = true);
    }
    doc.tasks = doc.tasks.filter((t) => !gone.has(t.id));
    doc.comments = doc.comments.filter((c) => !gone.has(c.taskId));
  });
}

export async function addComment(taskId: string, body: string): Promise<void> {
  if (!body.trim()) return;
  await mutate((doc) => {
    findTask(doc, taskId);
    doc.comments.push({ id: newId('m'), taskId, body: body.trim(), postedAt: new Date().toISOString() });
  });
}

export async function createProject(clientId: string, name: string, parentId?: string | null): Promise<string> {
  if (!name.trim()) throw new Error('A project needs a name');
  return mutate((doc) => {
    const id = newId('p');
    const sort = Math.max(0, ...doc.projects.filter((p) => p.clientId === clientId).map((p) => p.sort)) + 1;
    doc.projects.push({ id, clientId, parentId: parentId ?? null, name: name.trim(), sort });
    return id;
  });
}

export async function createClient(name: string): Promise<string> {
  if (!name.trim()) throw new Error('A client needs a name');
  return mutate((doc) => {
    const id = newId('c');
    doc.clients.push({ id, name: name.trim(), color: clientColor(name, doc.clients.length), sort: doc.clients.length });
    return id;
  });
}

export async function setProjectFlag(id: string, flagged: boolean): Promise<void> {
  await mutate((doc) => {
    const p = doc.projects.find((x) => x.id === id);
    if (!p) throw new Error('That project no longer exists');
    p.flagged = flagged;
  });
}

/** Saves your order of a client's projects on the Clients board. */
export async function reorderProjects(clientId: string, ids: string[]): Promise<void> {
  await mutate((doc) => {
    ids.forEach((id, i) => {
      const p = doc.projects.find((x) => x.id === id && x.clientId === clientId);
      if (p) p.sort = i;
    });
  });
}

// ---------- Hourly builder ----------

export interface PlanBlock {
  id: string;
  date: string;
  hour: number;
  /** null for a quick task that only lives in the Hourly builder */
  taskId: string | null;
  logged: boolean;
  title: string;
  clientId: string;
  projectName: string;
  done: boolean;
  flagged: boolean;
}

export async function getPlan(date: string): Promise<{ blocks: PlanBlock[]; loggedByTask: Record<string, number> }> {
  const doc = await readDoc();
  const view = viewOf({ ...doc, tasks: [] });
  const projectName = new Map(view.projects.map((p) => [p.id, p.name]));
  const clientName = new Map(doc.clients.map((c) => [c.id, c.name]));
  const tasks = new Map(doc.tasks.map((t) => [t.id, t]));
  const loggedByTask: Record<string, number> = {};
  for (const b of doc.plan ?? []) if (b.logged && b.taskId) loggedByTask[b.taskId] = (loggedByTask[b.taskId] ?? 0) + 1;
  const blocks = (doc.plan ?? [])
    .filter((b) => b.date === date && (b.taskId === null || tasks.has(b.taskId)))
    .sort((a, b) => a.hour - b.hour || a.createdAt.localeCompare(b.createdAt))
    .map((b) => {
      if (!b.taskId) {
        return { id: b.id, date: b.date, hour: b.hour, taskId: null, logged: false, title: b.text ?? '', clientId: '', projectName: '', done: !!b.done, flagged: false };
      }
      const t = tasks.get(b.taskId)!;
      return {
        id: b.id,
        date: b.date,
        hour: b.hour,
        taskId: b.taskId,
        logged: !!b.logged,
        title: t.title,
        clientId: t.clientId,
        projectName: (t.projectId && projectName.get(t.projectId)) || clientName.get(t.clientId) || '',
        done: !!t.completedAt,
        flagged: !!t.flagged,
      };
    });
  return { blocks, loggedByTask };
}

const validHour = (h: number) => Number.isInteger(h) && h >= 0 && h <= 23;

export async function addPlanBlock(date: string, hour: number, taskId: string): Promise<string> {
  if (!validHour(hour)) throw new Error('That hour is outside the day');
  return mutate((doc) => {
    findTask(doc, taskId);
    const id = newId('h');
    (doc.plan ??= []).push({ id, date, hour, taskId, createdAt: new Date().toISOString() });
    return id;
  });
}

export async function addQuickBlock(date: string, hour: number, text: string): Promise<string> {
  if (!validHour(hour)) throw new Error('That hour is outside the day');
  if (!text.trim()) throw new Error('Type something first');
  return mutate((doc) => {
    const id = newId('h');
    (doc.plan ??= []).push({ id, date, hour, taskId: null, text: text.trim(), createdAt: new Date().toISOString() });
    return id;
  });
}

export async function updateQuickBlock(id: string, change: { text?: string; done?: boolean }): Promise<void> {
  await mutate((doc) => {
    const b = doc.plan?.find((x) => x.id === id && x.taskId === null);
    if (!b) throw new Error('That quick task no longer exists');
    if (change.text !== undefined) {
      if (!change.text.trim()) throw new Error('Type something first');
      b.text = change.text.trim();
    }
    if (change.done !== undefined) b.done = change.done;
  });
}

export async function movePlanBlock(id: string, date: string, hour: number): Promise<void> {
  if (!validHour(hour)) throw new Error('That hour is outside the day');
  await mutate((doc) => {
    const b = doc.plan?.find((x) => x.id === id);
    if (!b) throw new Error('That block no longer exists');
    b.date = date;
    b.hour = hour;
  });
}

export async function removePlanBlock(id: string): Promise<void> {
  await mutate((doc) => {
    doc.plan = (doc.plan ?? []).filter((x) => x.id !== id);
  });
}

function hourLabel(h: number) {
  const f = (x: number) => `${x % 12 === 0 ? 12 : x % 12}${x < 12 || x === 24 ? 'am' : 'pm'}`;
  return `${f(h)}–${f(h + 1)}`;
}

/**
 * Marks an hour as worked (or not). Worked hours are written into the task's
 * notes as a line like "Worked 1h · Sat Dec 19, 1pm–2pm".
 */
export async function logPlanBlock(id: string, logged: boolean): Promise<void> {
  await mutate((doc) => {
    const b = doc.plan?.find((x) => x.id === id);
    if (!b) throw new Error('That block no longer exists');
    if (!b.taskId) throw new Error('Quick tasks have no notes to log to');
    const t = findTask(doc, b.taskId);
    if (logged && !b.logged) {
      const [y, m, d] = b.date.split('-').map(Number);
      const day = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
      const line = `Worked 1h · ${day}, ${hourLabel(b.hour)}`;
      t.notes = t.notes ? `${t.notes}\n${line}` : line;
      b.logLine = line;
      b.logged = true;
    } else if (!logged && b.logged) {
      if (b.logLine && t.notes) {
        const lines = t.notes.split('\n');
        const i = lines.lastIndexOf(b.logLine);
        if (i >= 0) lines.splice(i, 1);
        t.notes = lines.join('\n').trim() || null;
      }
      b.logged = false;
      b.logLine = undefined;
    }
    t.updatedAt = new Date().toISOString();
  });
}

/** Everything the app holds, for a downloadable backup. */
export async function exportAll() {
  return { exportedAt: new Date().toISOString(), ...(await readDoc()) };
}

// ---------- Work log ----------

const projectExists = (doc: Doc, id: string) => doc.projects.some((p) => p.id === id) || doc.clients.some((c) => c.id === id);

function cleanText(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) throw new Error('Write what you did first.');
  return t.slice(0, 1000);
}

/** Adds a line to a project's work log (now, unless another time is given). */
export async function addWorkLog(projectId: string, text: string, at?: string): Promise<string> {
  const line = cleanText(text);
  const when = at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : new Date().toISOString();
  return mutate((doc) => {
    if (!projectExists(doc, projectId)) throw new Error('That project no longer exists.');
    const id = newId('log');
    (doc.worklog ??= []).push({ id, projectId, at: when, text: line, createdAt: new Date().toISOString() });
    return id;
  });
}

export async function updateWorkLog(id: string, text: string): Promise<void> {
  const line = cleanText(text);
  await mutate((doc) => {
    const entry = doc.worklog?.find((e) => e.id === id);
    if (!entry) throw new Error('That entry was already removed.');
    entry.text = line;
  });
}

export async function removeWorkLog(id: string): Promise<void> {
  await mutate((doc) => {
    doc.worklog = (doc.worklog ?? []).filter((e) => e.id !== id);
  });
}

/**
 * Finds a project by id, or by name ("Hopewell", "Eclipse › SWOMP", or a
 * client's name for its own tasks), optionally narrowed to one client.
 */
export function resolveProject(doc: Doc, ref: { projectId?: string; project?: string; client?: string }): string {
  if (ref.projectId && projectExists(doc, ref.projectId)) return ref.projectId;
  const norm = (s: string) => s.toLowerCase().replace(/\s*[›>]\s*/g, ' › ').replace(/\s+/g, ' ').trim();
  const want = norm(ref.project ?? '');
  if (!want) throw new Error('No project given.');
  const clientWant = ref.client ? norm(ref.client) : '';
  const clients = doc.clients.filter((c) => !clientWant || norm(c.name) === clientWant);
  const allowed = new Set(clients.map((c) => c.id));
  const byId = new Map(doc.projects.map((p) => [p.id, p]));
  const fullName = (id: string) => {
    const names: string[] = [];
    for (let cur = byId.get(id), i = 0; cur && i < 10; cur = cur.parentId ? byId.get(cur.parentId) : undefined, i++) names.unshift(cur.name);
    return names.join(' › ');
  };
  const matches = doc.projects.filter((p) => allowed.has(p.clientId) && (norm(p.name) === want || norm(fullName(p.id)) === want)).map((p) => p.id);
  if (!matches.length) matches.push(...clients.filter((c) => norm(c.name) === want).map((c) => c.id));
  if (matches.length === 1) return matches[0];
  throw new Error(matches.length ? `More than one project is called "${ref.project}"; add the client.` : `No project called "${ref.project}".`);
}

interface InboxItem {
  type?: 'worklog' | 'task' | 'note';
  projectId?: string;
  project?: string;
  client?: string;
  /** worklog */
  text?: string;
  at?: string;
  /** task */
  title?: string;
  section?: 'todo' | 'waiting';
  dueDate?: string;
  notes?: string;
  flagged?: boolean;
  /** note */
  date?: string;
  items?: NoteItemInput[];
}

/**
 * Mac copy only: picks up requests dropped into the "inbox" folder next to
 * your data (this is how Claude adds work log entries and to-dos when you ask).
 * Each file is one JSON request:
 *   {"type":"worklog","project":"Hopewell","client":"Eerie Games","text":"…","at":"2026-12-19T19:59:00Z"}
 *   {"type":"task","project":"Eclipse","client":"Stillfleet Studio","title":"…","section":"todo","dueDate":"2026-12-22"}
 *   {"type":"note","date":"2026-12-21","title":"…","items":[…]}  (meeting notes: see NoteItemInput)
 * ("projectId" works instead of project/client; "at", "section", "dueDate",
 * "notes", "flagged" are optional). Done files are deleted; ones that can't be
 * used move to inbox/failed with the reason beside them.
 */
let inboxRun: Promise<number> | null = null;

export function applyInbox(): Promise<number> {
  if (!process.env.DATA_FILE) return Promise.resolve(0);
  // One pass at a time, so two page loads can't apply the same request twice.
  inboxRun ??= runInbox(path.join(path.dirname(process.env.DATA_FILE), 'inbox')).finally(() => (inboxRun = null));
  return inboxRun;
}

async function runInbox(dir: string): Promise<number> {
  const names = (await fs.readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith('.json')).sort();
  let applied = 0;
  for (const name of names) {
    const file = path.join(dir, name);
    const taken = `${file}.taking`;
    // Claim the file first; if that fails, something else already has it.
    if (!(await fs.rename(file, taken).then(() => true, () => false))) continue;
    try {
      const item = JSON.parse(await fs.readFile(taken, 'utf8')) as InboxItem;
      if (item.type === 'note') {
        await addNoteWithTasks({ date: item.date, title: item.title, items: item.items ?? [] });
        await fs.unlink(taken);
        applied++;
        continue;
      }
      const projectId = resolveProject(await readDoc(), item);
      if (item.type === 'worklog') await addWorkLog(projectId, String(item.text ?? ''), item.at);
      else if (item.type === 'task') {
        await createTask({
          title: String(item.title ?? ''),
          projectId,
          section: item.section === 'waiting' ? 'waiting' : 'todo',
          dueDate: item.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate) ? item.dueDate : undefined,
          notes: item.notes ? String(item.notes) : undefined,
          flagged: !!item.flagged,
        });
      } else throw new Error(`Unknown request type "${item.type}".`);
      await fs.unlink(taken);
      applied++;
    } catch (err) {
      await fs.mkdir(path.join(dir, 'failed'), { recursive: true });
      await fs.rename(taken, path.join(dir, 'failed', name)).catch(() => {});
      await fs.writeFile(path.join(dir, 'failed', `${name}.error.txt`), `${(err as Error).message}\n`).catch(() => {});
    }
  }
  return applied;
}

// ---------- Meeting notes ----------

const dateKey = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
const noteTitle = (t: string | undefined) => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Meeting notes';

/** Lines from the text box, keeping only links that still point somewhere. */
function cleanLines(doc: Doc, lines: NoteLine[]): NoteItemRec[] {
  const taskIds = new Set(doc.tasks.map((t) => t.id));
  return lines.map((l) => ({
    text: l.text,
    level: l.heading ? 0 : l.level,
    ...(l.heading ? { heading: true } : {}),
    ...(l.projectId && projectExists(doc, l.projectId) ? { projectId: l.projectId } : {}),
    ...(l.taskId && taskIds.has(l.taskId) ? { taskId: l.taskId } : {}),
  }));
}

/** New notes from the text box, on the given day (today unless said otherwise). */
export async function addNote(input: { date?: string; title?: string; text: string }): Promise<string> {
  const lines = parseNoteText(input.text);
  if (!lines.length) throw new Error('Write a few bullets first.');
  return mutate((doc) => {
    const now = new Date().toISOString();
    const id = newId('note');
    (doc.notes ??= []).push({ id, date: dateKey(input.date) ?? todayKey(), title: noteTitle(input.title), items: cleanLines(doc, lines), createdAt: now, updatedAt: now });
    return id;
  });
}

/** Edits notes. Bullets whose words didn't change keep their to-dos. */
export async function updateNote(id: string, input: { title?: string; text?: string }): Promise<void> {
  const lines = input.text === undefined ? undefined : parseNoteText(input.text);
  if (lines && !lines.length) throw new Error('Notes need at least one line (or delete them).');
  await mutate((doc) => {
    const note = doc.notes?.find((n) => n.id === id);
    if (!note) throw new Error('Those notes were already deleted.');
    if (input.title !== undefined) note.title = noteTitle(input.title);
    if (lines) note.items = cleanLines(doc, relink(note.items, lines));
    note.updatedAt = new Date().toISOString();
  });
}

/** Deletes notes. To-dos made from them stay. */
export async function removeNote(id: string): Promise<void> {
  await mutate((doc) => {
    doc.notes = (doc.notes ?? []).filter((n) => n.id !== id);
  });
}

/** All notes, newest day first, with where each linked to-do stands. */
export async function listNotes(): Promise<MeetingNote[]> {
  const doc = await readDoc();
  const tasks = new Map(doc.tasks.map((t) => [t.id, t]));
  return [...(doc.notes ?? [])]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map((n) => ({
      id: n.id,
      date: n.date,
      title: n.title,
      createdAt: n.createdAt,
      text: noteToText(n.items),
      items: n.items.map((it) => {
        const t = it.taskId ? tasks.get(it.taskId) : undefined;
        return {
          text: it.text,
          level: it.level,
          heading: !!it.heading,
          projectId: it.projectId ?? undefined,
          taskId: t ? t.id : undefined,
          taskDone: t ? !!t.completedAt : undefined,
        };
      }),
    }));
}

/**
 * One line of meeting notes as Claude sends it. A line with "task" also becomes
 * a to-do; with a dueDate (and a time) it shows on the calendar.
 */
export interface NoteItemInput {
  text: string;
  level?: number;
  heading?: boolean;
  /** For a heading: the project it's about (and the default for to-dos under it) */
  project?: string;
  client?: string;
  task?: {
    title?: string;
    project?: string;
    client?: string;
    section?: 'todo' | 'waiting';
    dueDate?: string;
    /** "11:30", "2pm"… */
    time?: string;
    durationMinutes?: number;
    flagged?: boolean;
    notes?: string;
  };
}

/** Notes plus the to-dos made from them, saved together (all or nothing). */
export async function addNoteWithTasks(input: { date?: string; title?: string; items: NoteItemInput[] }): Promise<string> {
  if (!Array.isArray(input.items) || !input.items.length) throw new Error('The notes have no lines.');
  return mutate((doc) => {
    const date = dateKey(input.date) ?? todayKey();
    const title = noteTitle(input.title);
    const inbox = doc.clients.find((c) => c.name.toLowerCase() === 'inbox')?.id;
    let headingProject: string | undefined;
    const items: NoteItemRec[] = [];
    for (const raw of input.items.slice(0, 300)) {
      const text = String(raw.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000);
      if (!text) continue;
      if (raw.heading) {
        headingProject = raw.project ? resolveProject(doc, { project: raw.project, client: raw.client }) : undefined;
        items.push({ text, level: 0, heading: true, ...(headingProject ? { projectId: headingProject } : {}) });
        continue;
      }
      const item: NoteItemRec = { text, level: Math.max(0, Math.min(4, Math.floor(Number(raw.level) || 0))) };
      const t = raw.task;
      if (t) {
        const projectId = t.project ? resolveProject(doc, { project: t.project, client: t.client }) : headingProject ?? inbox;
        if (!projectId) throw new Error(`No project for "${text}".`);
        const due = dateKey(t.dueDate);
        const minutes = due ? parseTime(t.time) : undefined;
        if (t.time && due && minutes === undefined) throw new Error(`Couldn't read the time "${t.time}".`);
        const from = `From meeting notes (${date}): ${title}`;
        item.taskId = insertTask(doc, {
          title: String(t.title ?? text),
          projectId,
          section: t.section === 'waiting' ? 'waiting' : 'todo',
          dueDate: due ?? null,
          dueMinutes: minutes ?? null,
          durationMinutes: minutes !== undefined && t.durationMinutes ? Math.max(5, Math.min(720, Math.round(t.durationMinutes))) : null,
          flagged: !!t.flagged,
          notes: t.notes ? `${String(t.notes).trim()}\n\n${from}` : from,
        });
      }
      items.push(item);
    }
    if (!items.length) throw new Error('The notes have no lines.');
    const now = new Date().toISOString();
    const id = newId('note');
    (doc.notes ??= []).push({ id, date, title, items, createdAt: now, updatedAt: now });
    return id;
  });
}

// ---------- Heatmap ----------

/** Everything that counts as work, per project and day: hours logged, work log entries, finished to-dos. */
export async function heatEvents(): Promise<HeatEvent[]> {
  const doc = await readDoc();
  const events: HeatEvent[] = [];
  const projectOf = new Map(doc.tasks.map((t) => [t.id, t.projectId ?? t.clientId]));
  for (const b of doc.plan ?? []) {
    const projectId = b.logged && b.taskId ? projectOf.get(b.taskId) : undefined;
    if (projectId) events.push({ projectId, day: b.date, kind: 'hour' });
  }
  for (const e of doc.worklog ?? []) events.push({ projectId: e.projectId, day: zoned(new Date(e.at)).date, kind: 'log' });
  const recorded = new Set<string>();
  for (const c of doc.completions ?? []) {
    recorded.add(c.taskId);
    events.push({ projectId: c.projectId, day: zoned(new Date(c.at)).date, kind: 'done' });
  }
  // To-dos finished before completions were recorded (not counting subtasks that went with their parent).
  const byId = new Map(doc.tasks.map((t) => [t.id, t]));
  for (const t of doc.tasks) {
    if (!t.completedAt || recorded.has(t.id)) continue;
    if (t.parentId && byId.get(t.parentId)?.completedAt === t.completedAt) continue;
    events.push({ projectId: t.projectId ?? t.clientId, day: zoned(new Date(t.completedAt)).date, kind: 'done' });
  }
  return events;
}
