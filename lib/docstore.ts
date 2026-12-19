import 'server-only';
import { promises as fs } from 'node:fs';
import { BlobPreconditionFailedError, get, put } from '@vercel/blob';
import { todayKey } from './time';

// All of the app's data is one small JSON document. On Vercel it lives in the
// project's private Blob store; locally (DATA_FILE=path) it's a plain file.

export interface ClientRec { id: string; name: string; color: string; sort: number; todoistId?: string }
export interface ProjectRec { id: string; clientId: string; parentId: string | null; name: string; sort: number; todoistId?: string }
export interface TaskRec {
  id: string;
  clientId: string;
  projectId: string | null;
  parentId: string | null;
  title: string;
  notes: string | null;
  section: 'todo' | 'waiting';
  priority: 1 | 2 | 3 | 4;
  dueDate: string | null;
  dueMinutes: number | null;
  durationMinutes: number | null;
  recurrence: string | null;
  sort: number;
  completedAt: string | null;
  todoistId?: string;
  createdAt: string;
  updatedAt: string;
}
export interface CommentRec { id: string; taskId: string; body: string; postedAt: string; todoistId?: string }

export interface Doc {
  version: 1;
  clients: ClientRec[];
  projects: ProjectRec[];
  tasks: TaskRec[];
  comments: CommentRec[];
  lastBackup?: string;
}

const PATH = 'planner/data.json';
const empty = (): Doc => ({ version: 1, clients: [], projects: [], tasks: [], comments: [] });

export function hasStorage(): boolean {
  return !!(process.env.DATA_FILE || process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

interface Backend {
  read(): Promise<{ doc: Doc; etag: string | null }>;
  /** Writes if nobody else wrote since `etag`; returns false on a conflict. */
  write(doc: Doc, etag: string | null): Promise<boolean>;
  backup(doc: Doc, day: string): Promise<void>;
}

const fileBackend = (file: string): Backend => ({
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
  async write(doc, etag) {
    const current = await fs.stat(file).then((s) => String(s.mtimeMs)).catch(() => null);
    if (current !== etag) return false;
    await fs.writeFile(file, JSON.stringify(doc));
    return true;
  },
  async backup(doc, day) {
    await fs.writeFile(`${file}.${day}.bak`, JSON.stringify(doc));
  },
});

const blobBackend: Backend = {
  async read() {
    const res = await get(PATH, { access: 'private', useCache: false });
    if (!res || !res.stream) return { doc: empty(), etag: null };
    const text = await new Response(res.stream).text();
    return { doc: JSON.parse(text), etag: res.blob.etag ?? null };
  },
  async write(doc, etag) {
    try {
      await put(PATH, JSON.stringify(doc), {
        access: 'private',
        contentType: 'application/json',
        addRandomSuffix: false,
        cacheControlMaxAge: 60,
        ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
      });
      return true;
    } catch (err) {
      if (err instanceof BlobPreconditionFailedError || /already exists|precondition/i.test((err as Error).message)) return false;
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
  return (await backend().read()).doc;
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
    if (await b.write(doc, etag)) {
      if (needsBackup) await b.backup(doc, day).catch(() => {});
      return result;
    }
  }
  throw new Error('Someone else was saving at the same moment. Please try again.');
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}
