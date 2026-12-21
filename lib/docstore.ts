import 'server-only';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { BlobNotFoundError, BlobPreconditionFailedError, get, head, put } from '@vercel/blob';
import { todayKey } from './time';

// All of the app's data is one small JSON document. On Vercel it lives in the
// project's private Blob store; locally (DATA_FILE=path) it's a plain file.

export interface ClientRec { id: string; name: string; color: string; sort: number; todoistId?: string }
export interface ProjectRec { id: string; clientId: string; parentId: string | null; name: string; sort: number; flagged?: boolean; todoistId?: string }
export interface TaskRec {
  id: string;
  clientId: string;
  projectId: string | null;
  parentId: string | null;
  title: string;
  notes: string | null;
  section: 'todo' | 'waiting';
  priority: 1 | 2 | 3 | 4;
  flagged?: boolean;
  dueDate: string | null;
  dueMinutes: number | null;
  durationMinutes: number | null;
  recurrence: string | null;
  sort: number;
  completedAt: string | null;
  /** Local date the task went into Waiting */
  waitingSince?: string | null;
  todoistId?: string;
  createdAt: string;
  updatedAt: string;
}
export interface CommentRec { id: string; taskId: string; body: string; postedAt: string; todoistId?: string }

/** One hour of the day you planned to spend on a task (Hourly builder). */
export interface PlanRec {
  id: string;
  date: string;
  hour: number;
  /** null for a quick task typed straight into the hour; it lives only here */
  taskId: string | null;
  text?: string;
  done?: boolean;
  logged?: boolean;
  logLine?: string;
  createdAt: string;
}

export interface WorkLogRec {
  id: string;
  projectId: string;
  at: string;
  text: string;
  createdAt: string;
}

/** One line of meeting notes: a heading or a bullet (level 0 = top). */
export interface NoteItemRec {
  text: string;
  level: number;
  heading?: boolean;
  /** A heading can name the project it's about (shown in its colour) */
  projectId?: string | null;
  /** The to-do or calendar chip made from this bullet */
  taskId?: string | null;
}

/** Meeting notes, tied to the day they were added. */
export interface NoteRec {
  id: string;
  /** Local date YYYY-MM-DD the notes belong to */
  date: string;
  title: string;
  items: NoteItemRec[];
  createdAt: string;
  updatedAt: string;
}

export interface Doc {
  version: 1;
  clients: ClientRec[];
  projects: ProjectRec[];
  tasks: TaskRec[];
  comments: CommentRec[];
  /** Your notes on Google Calendar events, by event occurrence */
  eventNotes?: Record<string, { text: string; updatedAt: string }>;
  plan?: PlanRec[];
  /** Work log entries per project */
  worklog?: WorkLogRec[];
  /** Every time a to-do was ticked off (repeating ones too), for the Heatmap */
  completions?: { taskId: string; projectId: string; at: string }[];
  /** Meeting notes */
  notes?: NoteRec[];
  lastBackup?: string;
  /** Set on the online copy when the planner moved to the Mac */
  movedAt?: string;
}

const PATH = 'planner/data.json';
const empty = (): Doc => ({ version: 1, clients: [], projects: [], tasks: [], comments: [] });

export function hasStorage(): boolean {
  return !!(process.env.DATA_FILE || process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

interface Backend {
  read(): Promise<{ doc: Doc; etag: string | null }>;
  /** Just the data, without the version check that saving needs (one request instead of two). */
  peek(): Promise<Doc>;
  /** Writes if nobody else wrote since `etag`; returns false on a conflict. */
  write(doc: Doc, etag: string | null, force?: boolean): Promise<boolean>;
  backup(doc: Doc, day: string): Promise<void>;
}

const fileBackend = (file: string): Backend => ({
  async peek() {
    return (await this.read()).doc;
  },
  async read() {
    try {
      const text = await fs.readFile(file, 'utf8');
      const stat = await fs.stat(file);
      return { doc: JSON.parse(text), etag: String(stat.mtimeMs) };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { doc: empty(), etag: null };
      throw err;
    }
  },
  async write(doc, etag, force) {
    const current = await fs.stat(file).then((s) => String(s.mtimeMs)).catch(() => null);
    if (current !== etag && !force) return false;
    // Write a new file and swap it in, so a crash mid-save can't leave half a file.
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(doc));
    await fs.rename(tmp, file);
    return true;
  },
  async backup(doc, day) {
    await fs.writeFile(`${file}.${day}.bak`, JSON.stringify(doc));
    // Keep the last 60 daily copies.
    const dir = path.dirname(file);
    const base = path.basename(file);
    const old = (await fs.readdir(dir)).filter((n) => n.startsWith(`${base}.`) && n.endsWith('.bak')).sort();
    for (const name of old.slice(0, Math.max(0, old.length - 60))) await fs.unlink(path.join(dir, name)).catch(() => {});
  },
});

const blobBackend: Backend = {
  async peek() {
    const res = await get(PATH, { access: 'private', useCache: false });
    if (!res || !res.stream) return empty();
    return JSON.parse(await new Response(res.stream).text());
  },
  async read() {
    // The etag comes from the Blob API (the same place `put` checks it); the
    // download URL can report its own etag format, which never matches.
    let etag: string;
    try {
      etag = (await head(PATH)).etag;
    } catch (err) {
      if (err instanceof BlobNotFoundError) return { doc: empty(), etag: null };
      throw err;
    }
    const res = await get(PATH, { access: 'private', useCache: false });
    if (!res || !res.stream) return { doc: empty(), etag: null };
    const text = await new Response(res.stream).text();
    return { doc: JSON.parse(text), etag };
  },
  async write(doc, etag, force) {
    try {
      await put(PATH, JSON.stringify(doc), {
        access: 'private',
        contentType: 'application/json',
        addRandomSuffix: false,
        cacheControlMaxAge: 60,
        ...(force ? { allowOverwrite: true } : etag ? { ifMatch: etag } : { allowOverwrite: false }),
      });
      return true;
    } catch (err) {
      if (err instanceof BlobPreconditionFailedError || /already exists|precondition/i.test((err as Error).message)) {
        console.warn('Blob save conflict', { etag, message: (err as Error).message });
        return false;
      }
      throw err;
    }
  },
  async backup(doc, day) {
    await put(`planner/backups/${day}.json`, JSON.stringify(doc), {
      access: 'private',
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  },
};

function backend(): Backend {
  if (process.env.DATA_FILE) return fileBackend(process.env.DATA_FILE);
  return blobBackend;
}

export async function readDoc(): Promise<Doc> {
  return backend().peek();
}

/**
 * Reads the document, applies a change and writes it back. If something else
 * wrote in between, it starts again from the newer copy (up to 4 tries).
 */
export async function mutate<T>(change: (doc: Doc) => T | Promise<T>): Promise<T> {
  const b = backend();
  for (let attempt = 0; attempt < 4; attempt++) {
    const { doc, etag } = await b.read();
    const result = await change(doc);
    const day = todayKey();
    const needsBackup = doc.lastBackup !== day && doc.clients.length > 0;
    if (needsBackup) doc.lastBackup = day;
    // Only one person uses this app, so if the checked save keeps failing,
    // the last try saves anyway rather than losing the change.
    if (await b.write(doc, etag, attempt === 3)) {
      if (needsBackup) await b.backup(doc, day).catch(() => {});
      return result;
    }
  }
  throw new Error('Someone else was saving at the same moment. Please try again.');
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}
