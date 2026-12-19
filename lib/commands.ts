/**
 * The free Q box: a handful of typed commands, no AI. Turns what you typed into
 * the same actions Claude would use (see lib/assistant.ts), or an answer.
 * Pure: reads the planner, changes nothing.
 */
import type { Doc } from './docstore';
import { parseQuickAdd } from './quickadd';
import { addDays, shortDate, formatMinutes } from './time';

export interface Action {
  name: 'add_task' | 'update_task' | 'complete_task' | 'delete_task' | 'add_work_log' | 'set_project_priority' | 'plan_hour';
  input: Record<string, unknown>;
}

export type Interpretation = { kind: 'actions'; actions: Action[] } | { kind: 'answer'; text: string };

export const HELP = `Commands (Q box):
• add Color flats to Punderworld friday 2pm   (or "Punderworld: Color flats tomorrow")
• log Hopewell: inked pages 3 and 4
• done Layout fancying
• wait Layout fancying   ·   todo Layout fancying
• move Layout fancying to friday   ·   move Layout fancying to Eclipse
• priority Layout fancying   ·   no priority Layout fancying
• plan Layout fancying 2pm tomorrow   (Hourly builder)
• delete Layout fancying
• due today · due tomorrow · due this week · overdue
Anything else is added as a new to-do (dates, times, #Project and "every monday" work as in New task).`;

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

interface Place {
  id: string;
  /** "Eclipse", "Eclipse › SWOMP", or the client's name */
  name: string;
  path: string;
}

function places(doc: Doc): Place[] {
  const byId = new Map(doc.projects.map((p) => [p.id, p]));
  const clientName = new Map(doc.clients.map((c) => [c.id, c.name]));
  const pathOf = (id: string) => {
    const names: string[] = [];
    for (let cur = byId.get(id), i = 0; cur && i < 10; cur = cur.parentId ? byId.get(cur.parentId) : undefined, i++) names.unshift(cur.name);
    return names.join(' › ');
  };
  return [
    ...doc.projects.map((p) => ({ id: p.id, name: p.name, path: `${clientName.get(p.clientId) ?? ''} › ${pathOf(p.id)}` })),
    ...doc.clients.map((c) => ({ id: c.id, name: c.name, path: c.name })),
  ];
}

/** A project or client by name: exact first, then a name that starts with what you typed. */
function findPlace(doc: Doc, query: string, loose = true): Place | 'many' | undefined {
  const q = norm(query);
  if (!q) return undefined;
  const all = places(doc);
  const tiers = [
    (p: Place) => norm(p.name) === q || norm(p.path) === q || norm(p.path.split('›').slice(1).join(' ')) === q,
    (p: Place) => norm(p.name).startsWith(q),
    ...(loose ? [(p: Place) => norm(p.name).includes(q) || norm(p.path).includes(q)] : []),
  ];
  for (const tier of tiers) {
    const hits = all.filter(tier);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) {
      // A project wins over a client of the same name.
      const projects = hits.filter((h) => h.path.includes('›'));
      return projects.length === 1 ? projects[0] : 'many';
    }
  }
  return undefined;
}

type TaskHit = { kind: 'one'; id: string; title: string } | { kind: 'many'; titles: string[] } | { kind: 'none' };

/** An open to-do by (part of) its title. */
function findTask(doc: Doc, query: string): TaskHit {
  const q = norm(query);
  if (!q) return { kind: 'none' };
  const open = doc.tasks.filter((t) => !t.completedAt);
  const words = q.split(' ');
  const tiers = [
    (title: string) => title === q,
    (title: string) => title.startsWith(q),
    (title: string) => title.includes(q),
    (title: string) => words.every((w) => title.split(' ').some((tw) => tw.startsWith(w))),
  ];
  for (const tier of tiers) {
    const hits = open.filter((t) => tier(norm(t.title)));
    if (hits.length === 1) return { kind: 'one', id: hits[0].id, title: hits[0].title };
    if (hits.length > 1) {
      // The same title twice (a repeating copy, say): take the one due first.
      if (new Set(hits.map((h) => norm(h.title))).size === 1) {
        const first = [...hits].sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))[0];
        return { kind: 'one', id: first.id, title: first.title };
      }
      return { kind: 'many', titles: hits.slice(0, 5).map((h) => h.title) };
    }
  }
  return { kind: 'none' };
}

const which = (titles: string[]) => `More than one to-do matches: ${titles.map((t) => `"${t}"`).join(', ')}. Type more of the name.`;
const notFound = (q: string) => `No open to-do matches "${q}".`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Runs one task command, or explains why it can't. */
function onTask(doc: Doc, query: string, make: (id: string) => Action): Interpretation {
  const hit = findTask(doc, query);
  if (hit.kind === 'one') return { kind: 'actions', actions: [make(hit.id)] };
  return { kind: 'answer', text: hit.kind === 'many' ? which(hit.titles) : notFound(query.trim()) };
}

/** "friday 2pm", "tomorrow", "dec 24" alone: a date (and time), or nothing. */
function onlyDate(text: string, today: string): { date: string; minutes?: number } | undefined {
  const p = parseQuickAdd(text, today);
  if (!p.dueDate || p.title || p.projectQuery || p.recurrence) return undefined;
  return { date: p.dueDate, minutes: p.dueMinutes };
}

function listDue(doc: Doc, from: string | null, to: string, label: string): Interpretation {
  const place = new Map(places(doc).map((p) => [p.id, p.path]));
  const hits = doc.tasks
    .filter((t) => !t.completedAt && !t.parentId && t.dueDate && t.dueDate <= to && (from === null || t.dueDate >= from))
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!) || (a.dueMinutes ?? 0) - (b.dueMinutes ?? 0));
  if (!hits.length) return { kind: 'answer', text: `Nothing ${label}.` };
  const lines = hits.slice(0, 15).map((t) => {
    const when = from === to ? (t.dueMinutes != null ? `${formatMinutes(t.dueMinutes)} · ` : '') : `${shortDate(t.dueDate!)} · `;
    return `• ${when}${t.title} (${place.get(t.projectId ?? t.clientId) ?? '?'})`;
  });
  if (hits.length > 15) lines.push(`…and ${hits.length - 15} more`);
  return { kind: 'answer', text: `${cap(label)}:\n${lines.join('\n')}` };
}

export function interpretCommand(input: string, doc: Doc, today: string): Interpretation {
  const text = input.trim().replace(/\s+/g, ' ');
  if (!text) return { kind: 'answer', text: 'Type a command, or "help".' };
  let m: RegExpMatchArray | null;

  if (/^(help|\?|commands|what can you do\??)$/i.test(text)) return { kind: 'answer', text: HELP };

  // What's due
  m = text.match(/^(?:what(?:'|’)?s|whats|show)?\s*(?:due\s+)?(today|tomorrow|this week|overdue)\??$/i);
  if (m || /^due\??$/i.test(text)) {
    const what = (m?.[1] ?? 'today').toLowerCase();
    if (what === 'today') return listDue(doc, null, today, 'due today or overdue');
    if (what === 'tomorrow') return listDue(doc, addDays(today, 1), addDays(today, 1), 'due tomorrow');
    if (what === 'overdue') return listDue(doc, null, addDays(today, -1), 'overdue');
    return listDue(doc, null, addDays(today, 6), 'due in the next 7 days (and overdue)');
  }

  // Work log: "log Hopewell: inked p4", "log on Hopewell - …", "update Hopewell's work log: …", "Hopewell log: …"
  m =
    text.match(/^log\s+(?:on\s+|for\s+|to\s+|in\s+)?(.+?)\s*[:\-–—]\s*(.+)$/i) ??
    text.match(/^update\s+(?:the\s+)?(.+?)(?:'s|’s)?\s+(?:work\s*)?log\s*(?:with\s*)?[:\-–—]?\s*(.+)$/i);
  // "Hopewell log: …" only when the start really is a project (else it's a to-do with "log" in it).
  const tail = !m && text.match(/^(.+?)\s+(?:work\s*)?log\s*[:\-–—]\s*(.+)$/i);
  if (tail && findPlace(doc, tail[1], false) && findPlace(doc, tail[1], false) !== 'many') m = tail;
  if (m) {
    const place = findPlace(doc, m[1]);
    if (place === 'many') return { kind: 'answer', text: `More than one project matches "${m[1]}". Type more of the name.` };
    if (!place) return { kind: 'answer', text: `No project called "${m[1]}".` };
    return { kind: 'actions', actions: [{ name: 'add_work_log', input: { project_id: place.id, text: cap(m[2].trim()) } }] };
  }

  m = text.match(/^(?:done|complete|completed|finish|finished|tick|check off)\s*[:\-]?\s+(.+)$/i);
  if (m) return onTask(doc, m[1], (id) => ({ name: 'complete_task', input: { task_id: id } }));

  m = text.match(/^(?:delete|remove)\s*[:\-]?\s+(.+)$/i);
  if (m) return onTask(doc, m[1], (id) => ({ name: 'delete_task', input: { task_id: id } }));

  m = text.match(/^(?:wait|waiting)\s*[:\-]?\s+(.+)$/i) ?? text.match(/^move\s+(.+?)\s+to\s+waiting$/i);
  if (m) return onTask(doc, m[1], (id) => ({ name: 'update_task', input: { task_id: id, section: 'waiting' } }));

  m = text.match(/^(?:todo|to do|unwait)\s*[:\-]?\s+(.+)$/i) ?? text.match(/^move\s+(.+?)\s+(?:back\s+)?to\s+(?:to\s*do|todo)$/i);
  if (m) return onTask(doc, m[1], (id) => ({ name: 'update_task', input: { task_id: id, section: 'todo' } }));

  m = text.match(/^(?:no priority|unpriority|unflag|not priority)\s*[:\-]?\s+(.+)$/i);
  if (m) {
    const hit = findTask(doc, m[1]);
    if (hit.kind === 'one') return { kind: 'actions', actions: [{ name: 'update_task', input: { task_id: hit.id, priority: false } }] };
    const place = findPlace(doc, m[1], false);
    if (place && place !== 'many' && place.path.includes('›')) return { kind: 'actions', actions: [{ name: 'set_project_priority', input: { project_id: place.id, priority: false } }] };
    return { kind: 'answer', text: hit.kind === 'many' ? which(hit.titles) : notFound(m[1]) };
  }
  m = text.match(/^(?:priority|prio|flag)\s*[:\-]?\s+(.+)$/i);
  if (m) {
    const hit = findTask(doc, m[1]);
    if (hit.kind === 'one') return { kind: 'actions', actions: [{ name: 'update_task', input: { task_id: hit.id, priority: true } }] };
    const place = findPlace(doc, m[1], false);
    if (place && place !== 'many' && place.path.includes('›')) return { kind: 'actions', actions: [{ name: 'set_project_priority', input: { project_id: place.id, priority: true } }] };
    return { kind: 'answer', text: hit.kind === 'many' ? which(hit.titles) : notFound(m[1]) };
  }

  // Plan an hour: "plan Layout fancying 2pm tomorrow"
  m = text.match(/^plan\s+(.+)$/i);
  if (m) {
    const p = parseQuickAdd(m[1], today);
    if (p.dueMinutes == null) return { kind: 'answer', text: 'Say which hour, e.g. "plan Layout fancying 2pm tomorrow".' };
    const date = p.dueDate ?? today;
    const hour = Math.floor(p.dueMinutes / 60);
    const hit = findTask(doc, p.title);
    if (hit.kind === 'many') return { kind: 'answer', text: which(hit.titles) };
    if (!p.title) return { kind: 'answer', text: 'Say what to plan, e.g. "plan Layout fancying 2pm".' };
    return {
      kind: 'actions',
      actions: [{ name: 'plan_hour', input: hit.kind === 'one' ? { date, hour, task_id: hit.id } : { date, hour, text: p.title } }],
    };
  }

  // Move: to a date, to another project
  m = text.match(/^(?:move|reschedule|push|due)\s+(.+?)\s+(?:to|for|on)\s+(.+)$/i);
  if (m) {
    const when = onlyDate(m[2], today);
    if (when) {
      return onTask(doc, m[1], (id) => ({
        name: 'update_task',
        input: { task_id: id, due_date: when.date, ...(when.minutes != null ? { due_time: hhmm(when.minutes) } : {}) },
      }));
    }
    const place = findPlace(doc, m[2]);
    if (place && place !== 'many') return onTask(doc, m[1], (id) => ({ name: 'update_task', input: { task_id: id, project_id: place.id } }));
    return { kind: 'answer', text: `"${m[2]}" isn't a date or a project I know.` };
  }

  // Add: "add X to Project …", "Project: X …", or just "X …"
  m = text.match(/^(?:add|new)\s+(.+)$/i);
  let rest = m ? m[1] : text;
  let placeId: string | undefined;
  const colon = rest.match(/^([^:]{2,60}):\s*(.+)$/);
  if (colon) {
    const place = findPlace(doc, colon[1], false);
    if (place && place !== 'many') {
      placeId = place.id;
      rest = colon[2];
    }
  }
  // "…, due Friday" / "by tomorrow": the date words are enough.
  rest = rest.replace(/,?\s+(?:due|by)\s+(?=(?:today|tomorrow|tmrw?|next|in \d|on |(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\d))/i, ' ');
  const parsed = parseQuickAdd(rest, today);
  let title = parsed.title;
  if (parsed.projectQuery) {
    const place = findPlace(doc, parsed.projectQuery);
    if (place === 'many' || !place) return { kind: 'answer', text: `No single project matches "#${parsed.projectQuery}".` };
    placeId = place.id;
  } else if (!placeId) {
    // "… to/in/under Punderworld": the last such phrase that names a project.
    const re = /\s(?:to|in|under|for|on)\s+/gi;
    const cuts = [...title.matchAll(re)].reverse();
    for (const cut of cuts) {
      const place = findPlace(doc, title.slice(cut.index! + cut[0].length), false);
      if (place && place !== 'many') {
        placeId = place.id;
        title = title.slice(0, cut.index);
        break;
      }
    }
  }
  title = title.replace(/[,;]+$/, '').trim().replace(/^["“](.*)["”]$/, '$1').trim();
  if (!title) return { kind: 'answer', text: 'What should the to-do say?' };
  const inbox = doc.clients.find((c) => norm(c.name) === 'inbox')?.id ?? doc.clients[0]?.id;
  if (!placeId && !inbox) return { kind: 'answer', text: 'Make a client first (Settings or New task).' };
  return {
    kind: 'actions',
    actions: [
      {
        name: 'add_task',
        input: {
          title: cap(title),
          project_id: placeId ?? inbox,
          ...(parsed.waiting ? { section: 'waiting' } : {}),
          ...(parsed.dueDate ? { due_date: parsed.dueDate } : {}),
          ...(parsed.dueMinutes != null ? { due_time: hhmm(parsed.dueMinutes) } : {}),
          ...(parsed.durationMinutes ? { duration_minutes: parsed.durationMinutes } : {}),
          ...(parsed.recurrence ? { repeat: parsed.recurrence } : {}),
          ...(parsed.flagged ? { priority: true } : {}),
        },
      },
    ],
  };
}
