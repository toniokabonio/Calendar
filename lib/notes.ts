// Meeting notes as text: one line per bullet, "  " per level, "# " for a
// heading. Used to edit notes in a plain text box without losing which
// bullets became to-dos.

export interface NoteLine {
  text: string;
  level: number;
  heading?: boolean;
  projectId?: string | null;
  taskId?: string | null;
}

const MAX_LEVEL = 4;
const MAX_ITEMS = 300;

/** Text box → lines. "- ", "* ", "• " and "1. " are bullet marks; tabs or 2 spaces per level. */
export function parseNoteText(text: string): NoteLine[] {
  const out: NoteLine[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!raw.trim()) continue;
    const indent = raw.match(/^[ \t]*/)![0].replace(/\t/g, '  ').length;
    let line = raw.trim();
    const heading = /^#{1,6}\s+/.test(line);
    if (heading) line = line.replace(/^#{1,6}\s+/, '');
    else line = line.replace(/^([-*•‣◦]|\d+[.)])\s+/, '');
    line = line.replace(/\s+/g, ' ').trim().slice(0, 1000);
    if (!line) continue;
    out.push(heading ? { text: line, level: 0, heading: true } : { text: line, level: Math.min(MAX_LEVEL, Math.floor(indent / 2)) });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/** Lines → text box. */
export function noteToText(items: NoteLine[]): string {
  return items.map((it) => (it.heading ? `# ${it.text}` : `${'  '.repeat(it.level)}- ${it.text}`)).join('\n');
}

/**
 * After an edit, keeps each line's link (to-do, project) when its words are
 * unchanged, matching in order so two identical lines keep their own links.
 */
export function relink(before: NoteLine[], after: NoteLine[]): NoteLine[] {
  const key = (l: NoteLine) => `${l.heading ? '#' : '-'}${l.text.toLowerCase()}`;
  const pool = new Map<string, NoteLine[]>();
  for (const l of before) {
    if (!l.taskId && !l.projectId) continue;
    const k = key(l);
    pool.set(k, [...(pool.get(k) ?? []), l]);
  }
  return after.map((l) => {
    const old = pool.get(key(l))?.shift();
    if (!old) return l;
    return { ...l, ...(old.taskId ? { taskId: old.taskId } : {}), ...(old.projectId ? { projectId: old.projectId } : {}) };
  });
}

/** "12:00", "2pm", "11:30 AM", "14:30" → minutes after midnight. */
export function parseTime(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = s.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?$/);
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = m[3]?.[0];
  if (min > 59 || h > 23 || (ap && (h < 1 || h > 12))) return undefined;
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  return h * 60 + min;
}
