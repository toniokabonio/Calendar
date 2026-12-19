import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { mutate, readDoc, type Doc } from './docstore';
import * as store from './store';
import { parseRule } from './recurrence';
import { addDays, formatMinutes, isValidKey, shortDate, todayKey, TZ, zoned } from './time';
import { interpretCommand } from './commands';
import { assistantSettings, type AssistantModel } from './localsettings';

/**
 * "Ask Claude" (the Q box): you type a request in plain words, Claude reads a
 * summary of the planner and makes the changes through the tools below. Every
 * request can be undone in one step.
 */

export const MODEL_IDS: Record<AssistantModel, string> = {
  opus: 'claude-opus-5-5',
  haiku: 'claude-haiku-5-5',
};

const MAX_ROUNDS = 6;

const SYSTEM = `You manage a freelance designer and illustrator's planner app ("Studio Planner") for them. They type short requests into a command box; you carry them out with the tools, then reply.

How the planner is organised:
- Clients (e.g. Stillfleet Studio) hold projects; projects can have sub-projects (shown as "Eclipse › SWOMP"). A client can also hold tasks directly (use the client's id as project_id), e.g. the "Life" client for personal to-dos.
- Each project has two sections: "todo" (To do, the default for new to-dos) and "waiting" (waiting on someone else).
- To-dos can have a due date, a time, a length in minutes, a repeat rule, notes, subtasks, comments and a Priority tag.
- Every project has a work log: dated entries describing work done ("Inked pages 3 and 4").
- The Hourly builder plans 1-hour slots on a day, either with an existing to-do or a short free-text item.

Rules:
- Use the ids from the planner summary. Match names loosely (case, typos, partial names) but if two things fit equally well, or nothing fits, ask instead of guessing. Never invent ids.
- Dates are YYYY-MM-DD in the user's time zone; use the date list in the summary to turn "Friday" or "next week" into dates. "Next week" with no day means that Monday. Times are 24-hour HH:MM.
- Unless the user says otherwise: new to-dos go in To do with no due date; "remind me" or a time of day without a date means today if that time is still ahead, otherwise tomorrow; a reminder with a date but no time is due 09:00.
- Repeat rules are written the way Todoist writes them: "every day", "every other day", "every monday", "every 2 weeks", "every weekday", "every month on the 15th". A repeating to-do needs a due date (its first occurrence).
- When the user says they did some work on a project ("worked on…", "log…", "update X's work log"), add a work log entry: a short past-tense description in their words. Leave out "at" unless they say when.
- Several changes in one request are fine: make all of them. A tool result gives the id of anything new, so you can, for example, create a project and then add to-dos to it.
- Questions about the planner ("what's due this week?") are answered from the summary without tools.
- Reply in one or two short sentences of plain text (no markdown, no ids): what you did, or your question. Don't repeat details the user can already see, and don't offer further help.`;

// ---------- Tools ----------

const str = (description: string) => ({ type: 'string', description });
const nullableStr = (description: string) => ({ type: ['string', 'null'], description });

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'add_task',
    description: 'Add a to-do (or a subtask, with parent_task_id) to a project or client.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'project_id'],
      properties: {
        title: str('The to-do, short, in the user\'s words.'),
        project_id: str('Project id, or a client id for a to-do directly in the client. For a subtask, the parent\'s project.'),
        section: { type: 'string', enum: ['todo', 'waiting'], description: 'Default todo.' },
        due_date: str('YYYY-MM-DD'),
        due_time: str('HH:MM, 24-hour'),
        duration_minutes: { type: 'integer', description: 'How long it takes, in minutes.' },
        repeat: str('Repeat rule, e.g. "every other day". Needs due_date.'),
        notes: str('Longer details, links.'),
        priority: { type: 'boolean', description: 'Tag as Priority.' },
        parent_task_id: str('Make it a subtask of this to-do.'),
      },
    },
  },
  {
    name: 'update_task',
    description: 'Change a to-do: rename, move to another project or section, change or clear (null) its date, time, length, repeat rule or notes, add to its notes, or tag/untag Priority. Only pass what changes.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['task_id'],
      properties: {
        task_id: str('The to-do\'s id.'),
        title: str('New title.'),
        project_id: str('Move to this project (or client) id.'),
        section: { type: 'string', enum: ['todo', 'waiting'] },
        due_date: nullableStr('YYYY-MM-DD, or null to clear the date (also clears the time).'),
        due_time: nullableStr('HH:MM 24-hour, or null to clear the time.'),
        duration_minutes: { type: ['integer', 'null'], description: 'Length in minutes, or null to clear.' },
        repeat: nullableStr('New repeat rule, or null to stop repeating.'),
        notes: nullableStr('Replace the notes (null clears them).'),
        append_note: str('Add this as a new line at the end of the notes.'),
        priority: { type: 'boolean', description: 'true tags it Priority, false removes the tag.' },
      },
    },
  },
  {
    name: 'complete_task',
    description: 'Mark a to-do done. A repeating to-do moves on to its next date instead.',
    strict: true,
    input_schema: { type: 'object', additionalProperties: false, required: ['task_id'], properties: { task_id: str('The to-do\'s id.') } },
  },
  {
    name: 'delete_task',
    description: 'Delete a to-do and its subtasks. Only when the user clearly asks to delete or remove it (finishing it is complete_task).',
    strict: true,
    input_schema: { type: 'object', additionalProperties: false, required: ['task_id'], properties: { task_id: str('The to-do\'s id.') } },
  },
  {
    name: 'add_comment',
    description: 'Add a comment to a to-do.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['task_id', 'text'],
      properties: { task_id: str('The to-do\'s id.'), text: str('The comment.') },
    },
  },
  {
    name: 'add_work_log',
    description: 'Add an entry to a project\'s work log: what the user did.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['project_id', 'text'],
      properties: {
        project_id: str('Project (or client) id.'),
        text: str('Short past-tense description, e.g. "Inked pages 3 and 4".'),
        at: str('When it happened, YYYY-MM-DDTHH:MM local time. Leave out for now.'),
      },
    },
  },
  {
    name: 'add_project',
    description: 'Create a project under a client, or a sub-project under another project.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['client_id', 'name'],
      properties: {
        client_id: str('The client\'s id.'),
        name: str('Project name.'),
        parent_project_id: str('Make it a sub-project of this project.'),
      },
    },
  },
  {
    name: 'add_client',
    description: 'Create a new client.',
    strict: true,
    input_schema: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: str('Client name.') } },
  },
  {
    name: 'set_project_priority',
    description: 'Tag or untag a whole project as Priority.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['project_id', 'priority'],
      properties: { project_id: str('The project\'s id.'), priority: { type: 'boolean' } },
    },
  },
  {
    name: 'plan_hour',
    description: 'Put a to-do (task_id) or a short free-text item (text) into an hour of the Hourly builder.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['date', 'hour'],
      properties: {
        date: str('YYYY-MM-DD'),
        hour: { type: 'integer', description: 'Start hour, 0-23 (14 = 2pm-3pm).' },
        task_id: str('A to-do to plan.'),
        text: str('Or a short free-text item.'),
      },
    },
  },
];

// ---------- Planner summary ----------

const SECTION_NAME = { todo: 'To do', waiting: 'Waiting' } as const;

function namer(doc: Doc) {
  const clients = new Map(doc.clients.map((c) => [c.id, c]));
  const projects = new Map(doc.projects.map((p) => [p.id, p]));
  const projectPath = (id: string): string => {
    const names: string[] = [];
    for (let cur = projects.get(id), i = 0; cur && i < 10; cur = cur.parentId ? projects.get(cur.parentId) : undefined, i++) names.unshift(cur.name);
    return names.join(' › ');
  };
  /** "Stillfleet Studio › Eclipse", or the client name for its own to-dos */
  const where = (id: string | null | undefined): string => {
    if (!id) return '?';
    const c = clients.get(id);
    if (c) return c.name;
    const p = projects.get(id);
    return p ? `${clients.get(p.clientId)?.name ?? '?'} › ${projectPath(id)}` : '?';
  };
  return { clients, projects, where };
}

export function plannerSummary(doc: Doc, now = new Date()): string {
  const { where } = namer(doc);
  const z = zoned(now);
  const lines: string[] = [];
  lines.push(`Now: ${shortDate(z.date)} ${z.date}, ${formatMinutes(z.minutes)} (${TZ})`);
  lines.push(`Next days: ${Array.from({ length: 15 }, (_, i) => `${shortDate(addDays(z.date, i)).slice(0, 3)} ${addDays(z.date, i)}`).join(', ')}`);
  lines.push('', 'Clients and projects (id · name):');
  const byClient = [...doc.clients].sort((a, b) => a.sort - b.sort);
  const kids = (clientId: string, parentId: string | null) =>
    doc.projects.filter((p) => p.clientId === clientId && (p.parentId ?? null) === parentId).sort((a, b) => a.sort - b.sort);
  const walk = (clientId: string, parentId: string | null, depth: number) => {
    for (const p of kids(clientId, parentId)) {
      lines.push(`${'  '.repeat(depth)}- ${p.id} · ${p.name}${p.flagged ? ' [Priority]' : ''}`);
      walk(clientId, p.id, depth + 1);
    }
  };
  for (const c of byClient) {
    lines.push(`- ${c.id} · ${c.name} (client)`);
    walk(c.id, null, 1);
  }
  const open = doc.tasks.filter((t) => !t.completedAt).sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.sort - b.sort);
  lines.push('', `Open to-dos (${open.length}; id · title · where · section · details):`);
  for (const t of open.slice(0, 500)) {
    const bits: string[] = [SECTION_NAME[t.section]];
    if (t.dueDate) bits.push(`due ${t.dueDate}${t.dueMinutes != null ? ` ${String(Math.floor(t.dueMinutes / 60)).padStart(2, '0')}:${String(t.dueMinutes % 60).padStart(2, '0')}` : ''}`);
    if (t.durationMinutes) bits.push(`${t.durationMinutes} min`);
    if (t.recurrence) bits.push(`repeats ${t.recurrence}`);
    if (t.flagged) bits.push('Priority');
    if (t.parentId) bits.push(`subtask of ${t.parentId}`);
    if (t.notes) bits.push(`notes: ${t.notes.replace(/\s+/g, ' ').slice(0, 80)}`);
    lines.push(`- ${t.id} · ${t.title} · ${where(t.projectId ?? t.clientId)} · ${bits.join(' · ')}`);
  }
  if (open.length > 500) lines.push(`(${open.length - 500} more not shown)`);
  return lines.join('\n');
}

// ---------- Running the tools ----------

type Input = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v.trim() : undefined);
const has = (o: Input, k: string) => Object.prototype.hasOwnProperty.call(o, k);

function parseTime(v: unknown): number | undefined {
  const m = typeof v === 'string' ? v.trim().match(/^(\d{1,2}):(\d{2})$/) : null;
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(`"${v}" isn't a time like 14:30.`);
  return Number(m[1]) * 60 + Number(m[2]);
}
function checkDate(v: unknown): string {
  if (typeof v !== 'string' || !isValidKey(v)) throw new Error(`"${v}" isn't a date like 2026-12-24.`);
  return v;
}
function checkRepeat(v: unknown): string {
  const rule = s(v) ?? '';
  if (!parseRule(rule)) throw new Error(`The planner can't follow the repeat rule "${rule}". Use one like "every other day" or "every monday".`);
  return rule;
}

/** Local "YYYY-MM-DDTHH:MM" in the app's time zone to an ISO instant. */
export function localToIso(v: string): string {
  const m = v.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})$/);
  if (!m) throw new Error(`"${v}" isn't a time like 2026-12-19T14:30.`);
  const [y, mo, d] = m[1].split('-').map(Number);
  const want = Number(m[2]) * 60 + Number(m[3]);
  let t = Date.UTC(y, mo - 1, d, Number(m[2]), Number(m[3]));
  for (let i = 0; i < 3; i++) {
    const z = zoned(new Date(t));
    const diff = (Date.UTC(y, mo - 1, d) - Date.parse(`${z.date}T00:00:00Z`)) / 60000 + (want - z.minutes);
    if (!diff) break;
    t += diff * 60000;
  }
  return new Date(t).toISOString();
}

const describeDue = (date?: string, time?: number) =>
  date ? `due ${shortDate(date)}${time !== undefined ? ` ${formatMinutes(time)}` : ''}` : '';

async function runTool(name: string, input: Input): Promise<{ summary: string; id?: string }> {
  const doc = await readDoc();
  const { where, clients, projects } = namer(doc);
  const task = (id: unknown) => {
    const t = doc.tasks.find((x) => x.id === id);
    if (!t) throw new Error(`No to-do with id ${id}.`);
    return t;
  };
  const container = (id: unknown) => {
    if (typeof id !== 'string' || (!clients.has(id) && !projects.has(id))) throw new Error(`No project or client with id ${id}.`);
    return id;
  };

  switch (name) {
    case 'add_task': {
      const title = s(input.title);
      if (!title) throw new Error('The to-do needs a title.');
      let projectId = container(input.project_id);
      const parent = input.parent_task_id ? task(input.parent_task_id) : undefined;
      if (parent) projectId = parent.projectId ?? parent.clientId;
      const dueDate = input.due_date ? checkDate(input.due_date) : undefined;
      const dueMinutes = input.due_time ? parseTime(input.due_time) : undefined;
      const recurrence = input.repeat ? checkRepeat(input.repeat) : undefined;
      if (recurrence && !dueDate) throw new Error('A repeating to-do needs a first due date.');
      const id = await store.createTask({
        title,
        projectId,
        section: input.section === 'waiting' ? 'waiting' : 'todo',
        dueDate: dueDate ?? null,
        dueMinutes: dueDate && dueMinutes !== undefined ? dueMinutes : null,
        durationMinutes: typeof input.duration_minutes === 'number' && input.duration_minutes > 0 ? Math.round(input.duration_minutes) : null,
        recurrence: recurrence ?? null,
        notes: s(input.notes) || null,
        flagged: input.priority === true,
        parentId: parent?.id ?? null,
      });
      const extra = [input.section === 'waiting' ? 'Waiting' : '', describeDue(dueDate, dueMinutes), recurrence ?? '', input.priority ? 'Priority' : '']
        .filter(Boolean)
        .join(', ');
      return {
        id,
        summary: parent ? `Added subtask "${title}" under "${parent.title}"` : `Added "${title}" to ${where(projectId)}${extra ? ` (${extra})` : ''}`,
      };
    }
    case 'update_task': {
      const t = task(input.task_id);
      const change: Partial<store.TaskInput> = {};
      const said: string[] = [];
      if (s(input.title)) {
        change.title = s(input.title);
        said.push(`renamed to "${change.title}"`);
      }
      if (input.project_id) {
        change.projectId = container(input.project_id);
        said.push(`moved to ${where(change.projectId)}`);
      }
      if (input.section === 'todo' || input.section === 'waiting') {
        change.section = input.section;
        said.push(`moved to ${SECTION_NAME[input.section]}`);
      }
      if (has(input, 'due_date')) {
        change.dueDate = input.due_date === null ? null : checkDate(input.due_date);
        if (input.due_date === null) change.dueMinutes = null;
      }
      if (has(input, 'due_time')) {
        if (input.due_time === null) change.dueMinutes = null;
        else {
          if (!(change.dueDate ?? t.dueDate)) throw new Error('Give the to-do a date before a time.');
          change.dueMinutes = parseTime(input.due_time);
        }
      }
      if (has(input, 'due_date') || has(input, 'due_time')) {
        const date = change.dueDate === undefined ? t.dueDate ?? undefined : change.dueDate ?? undefined;
        const time = change.dueMinutes === undefined ? t.dueMinutes ?? undefined : change.dueMinutes ?? undefined;
        said.push(date ? describeDue(date, time) : 'no due date');
      }
      if (has(input, 'duration_minutes')) {
        change.durationMinutes = typeof input.duration_minutes === 'number' && input.duration_minutes > 0 ? Math.round(input.duration_minutes) : null;
        said.push(change.durationMinutes ? `${change.durationMinutes} min` : 'no length');
      }
      if (has(input, 'repeat')) {
        change.recurrence = input.repeat === null ? null : checkRepeat(input.repeat);
        if (change.recurrence && !(change.dueDate ?? t.dueDate)) throw new Error('A repeating to-do needs a due date.');
        said.push(change.recurrence ? `repeats ${change.recurrence}` : 'no longer repeats');
      }
      if (has(input, 'notes')) {
        change.notes = s(input.notes) || null;
        said.push(change.notes ? 'notes updated' : 'notes cleared');
      }
      if (s(input.append_note)) {
        const base = change.notes !== undefined ? change.notes ?? '' : t.notes ?? '';
        change.notes = base ? `${base}\n${s(input.append_note)}` : s(input.append_note)!;
        said.push('added to the notes');
      }
      if (typeof input.priority === 'boolean') {
        change.flagged = input.priority;
        said.push(input.priority ? 'tagged Priority' : 'Priority removed');
      }
      if (!said.length) throw new Error('Nothing to change.');
      await store.updateTask(t.id, change);
      return { summary: `"${change.title ?? t.title}": ${said.join(', ')}` };
    }
    case 'complete_task': {
      const t = task(input.task_id);
      const res = await store.completeTask(t.id);
      return { summary: res.nextDate ? `Done: "${t.title}" (next on ${shortDate(res.nextDate)})` : `Done: "${t.title}"` };
    }
    case 'delete_task': {
      const t = task(input.task_id);
      await store.deleteTask(t.id);
      return { summary: `Deleted "${t.title}"` };
    }
    case 'add_comment': {
      const t = task(input.task_id);
      const text = s(input.text);
      if (!text) throw new Error('The comment is empty.');
      await store.addComment(t.id, text);
      return { summary: `Comment on "${t.title}"` };
    }
    case 'add_work_log': {
      const projectId = container(input.project_id);
      const text = s(input.text);
      if (!text) throw new Error('The entry is empty.');
      const at = s(input.at) ? localToIso(s(input.at)!) : undefined;
      const id = await store.addWorkLog(projectId, text, at);
      return { id, summary: `Work log, ${where(projectId)}: ${text}` };
    }
    case 'add_project': {
      const clientId = s(input.client_id) ?? '';
      if (!clients.has(clientId)) throw new Error(`No client with id ${input.client_id}.`);
      const parentId = s(input.parent_project_id) || null;
      if (parentId && projects.get(parentId)?.clientId !== clientId) throw new Error(`No project ${parentId} under that client.`);
      const name = s(input.name) ?? '';
      const id = await store.createProject(clientId, name, parentId);
      return { id, summary: `New project ${where(id)}` };
    }
    case 'add_client': {
      const name = s(input.name) ?? '';
      const id = await store.createClient(name);
      return { id, summary: `New client ${name}` };
    }
    case 'set_project_priority': {
      const id = s(input.project_id) ?? '';
      if (!projects.has(id)) throw new Error(`No project with id ${input.project_id}.`);
      await store.setProjectFlag(id, input.priority === true);
      return { summary: `${where(id)}: ${input.priority ? 'tagged Priority' : 'Priority removed'}` };
    }
    case 'plan_hour': {
      const date = checkDate(input.date);
      const hour = Number(input.hour);
      const label = `${shortDate(date)} ${formatMinutes(hour * 60)}`;
      if (input.task_id) {
        const t = task(input.task_id);
        const id = await store.addPlanBlock(date, hour, t.id);
        return { id, summary: `Planned "${t.title}" for ${label}` };
      }
      const text = s(input.text);
      if (!text) throw new Error('Give a to-do or some text to plan.');
      const id = await store.addQuickBlock(date, hour, text);
      return { id, summary: `Planned "${text}" for ${label}` };
    }
    default:
      throw new Error(`Unknown tool ${name}.`);
  }
}

// ---------- Undo ----------

const fingerprint = (doc: Doc) => JSON.stringify({ ...doc, lastBackup: undefined });
const undoable = new Map<string, { before: Doc; after: string; at: number }>();

/** Remembers the planner from before a request's changes, so Undo can put it back. */
async function rememberForUndo(before: Doc): Promise<string> {
  const id = `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  undoable.set(id, { before, after: fingerprint(await readDoc()), at: Date.now() });
  for (const [k, v] of undoable) if (Date.now() - v.at > 3600_000 || undoable.size > 20) undoable.delete(k);
  return id;
}

export async function undoRequest(id: string): Promise<void> {
  const saved = undoable.get(id);
  if (!saved) throw new Error('This can no longer be undone.');
  await mutate((doc) => {
    if (fingerprint(doc) !== saved.after) throw new Error('Something else changed since, so this can no longer be undone in one step.');
    for (const k of Object.keys(doc)) delete (doc as unknown as Record<string, unknown>)[k];
    Object.assign(doc, saved.before, { lastBackup: doc.lastBackup });
  });
  undoable.delete(id);
}

// ---------- The request ----------

export interface AssistantResult {
  reply: string;
  done: string[];
  failed: string[];
  undoId?: string;
}

export class AssistantSetupError extends Error {}

async function client(): Promise<Anthropic> {
  const { apiKey } = await assistantSettings();
  // A key saved in Settings wins; otherwise the SDK's usual places
  // (ANTHROPIC_API_KEY, or an `ant auth login` sign-in on this Mac).
  return apiKey ? new Anthropic({ apiKey, maxRetries: 2 }) : new Anthropic({ maxRetries: 2 });
}

export async function askAssistant(request: string, history: { role: 'user' | 'assistant'; text: string }[] = []): Promise<AssistantResult> {
  const text = request.trim().slice(0, 2000);
  if (!text) throw new Error('Type a request first.');
  const { model } = await assistantSettings();
  const modelId = MODEL_IDS[model];
  const anthropic = await client();

  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  // Earlier turns of this conversation (so "yes, the second one" works); plain text only.
  for (const h of history.slice(-6)) messages.push({ role: h.role, content: h.text.slice(0, 2000) });
  messages.push({ role: 'user', content: `<planner>\n${plannerSummary(await readDoc())}\n</planner>\n\n<request>${text}</request>` });

  const done: string[] = [];
  const failed: string[] = [];
  let reply = '';
  /** The planner as it was just before the first change, for Undo */
  let before: Doc | undefined;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    let res: Anthropic.Beta.BetaMessage;
    try {
      res = await anthropic.beta.messages.create({
        model: modelId,
        max_tokens: 16000,
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        tools: TOOLS,
        output_config: { effort: 'low' },
        messages,
        // Opus only: if Claude declines a request, the API retries it on a fallback model.
        ...(model === 'opus' ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError)
        throw new AssistantSetupError('Claude didn\'t accept the API key. Check it in Settings.');
      if (err instanceof Anthropic.RateLimitError) throw new Error('Claude is busy right now (rate limit). Try again in a minute.');
      if (err instanceof Anthropic.APIError) {
        if (err.status === 402 || /credit|billing/i.test(err.message)) throw new AssistantSetupError('Your Anthropic account is out of credit (console.anthropic.com › Billing).');
        throw new Error(`Claude couldn't answer (${err.status ?? 'network'}). Try again.`);
      }
      if (err instanceof Anthropic.AnthropicError) throw new AssistantSetupError('Claude isn\'t set up yet: it needs an Anthropic API key.');
      throw err;
    }

    if (res.stop_reason === 'refusal') {
      reply = 'Claude declined that request.';
      break;
    }
    messages.push({ role: 'assistant', content: res.content });
    const said = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text.trim()).filter(Boolean);
    if (said.length) reply = said.join(' ');
    const calls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
    if (res.stop_reason !== 'tool_use' || !calls.length) {
      if (res.stop_reason === 'max_tokens' && !reply) reply = 'That request was too long to finish. Try splitting it up.';
      break;
    }
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    // Only the last round's problems are shown; earlier ones Claude has seen and dealt with.
    failed.length = 0;
    // One at a time, in order: later calls can depend on earlier ones.
    for (const call of calls) {
      try {
        before ??= await readDoc();
        const out = await runTool(call.name, (call.input ?? {}) as Input);
        done.push(out.summary);
        results.push({ type: 'tool_result', tool_use_id: call.id, content: out.id ? `OK. ${out.summary}. New id: ${out.id}` : `OK. ${out.summary}.` });
      } catch (err) {
        results.push({ type: 'tool_result', tool_use_id: call.id, content: (err as Error).message, is_error: true });
        failed.push((err as Error).message);
      }
    }
    if (round === MAX_ROUNDS - 1) {
      reply ||= 'I stopped partway; check the changes below.';
      break;
    }
    messages.push({ role: 'user', content: results });
  }

  const undoId = before && done.length ? await rememberForUndo(before) : undefined;
  return { reply: reply || (done.length ? 'Done.' : 'Nothing to do.'), done, failed, undoId };
}

/** The free Q box: typed commands (see lib/commands.ts), no AI involved. */
export async function runCommand(request: string): Promise<AssistantResult> {
  const before = await readDoc();
  const res = interpretCommand(request.slice(0, 2000), before, todayKey());
  if (res.kind === 'answer') return { reply: res.text, done: [], failed: [] };
  const done: string[] = [];
  const failed: string[] = [];
  for (const a of res.actions) {
    try {
      done.push((await runTool(a.name, a.input)).summary);
    } catch (err) {
      failed.push((err as Error).message);
    }
  }
  return { reply: '', done, failed, undoId: done.length ? await rememberForUndo(before) : undefined };
}

/** What the Q box calls: Claude when it's switched on in Settings, otherwise the free commands. */
export async function answerRequest(request: string, history: { role: 'user' | 'assistant'; text: string }[] = []): Promise<AssistantResult> {
  const { mode } = await assistantSettings();
  return mode === 'claude' ? askAssistant(request, history) : runCommand(request);
}

