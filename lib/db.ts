import 'server-only';
import postgres from 'postgres';

declare global {
  // Reuse one pool across hot reloads and warm serverless invocations.
  var __sql: postgres.Sql | undefined;
  var __migrated: Promise<void> | undefined;
}

export function hasDatabase(): boolean {
  return !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
}

export function sql(): postgres.Sql {
  if (!globalThis.__sql) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error('No database configured');
    const local = /localhost|127\.0\.0\.1/.test(url);
    globalThis.__sql = postgres(url, {
      max: 3,
      prepare: false, // works through connection poolers
      ssl: local ? false : 'require',
      idle_timeout: 20,
      onnotice: () => {},
    });
  }
  return globalThis.__sql;
}

const SCHEMA = `
create table if not exists clients (
  id text primary key,
  name text not null,
  color text not null,
  sort int not null default 0,
  todoist_id text unique,
  created_at timestamptz not null default now()
);
create table if not exists projects (
  id text primary key,
  client_id text not null references clients(id) on delete cascade,
  parent_id text references projects(id) on delete cascade,
  name text not null,
  sort int not null default 0,
  todoist_id text unique,
  created_at timestamptz not null default now()
);
create table if not exists tasks (
  id text primary key,
  client_id text not null references clients(id) on delete cascade,
  project_id text references projects(id) on delete cascade,
  parent_id text references tasks(id) on delete cascade,
  title text not null,
  notes text,
  section text not null default 'todo' check (section in ('todo','waiting')),
  priority int not null default 4 check (priority between 1 and 4),
  due_date date,
  due_minutes int,
  duration_minutes int,
  recurrence text,
  sort int not null default 0,
  completed_at timestamptz,
  todoist_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tasks_open on tasks (completed_at) where completed_at is null;
create table if not exists comments (
  id text primary key,
  task_id text not null references tasks(id) on delete cascade,
  body text not null,
  posted_at timestamptz not null default now(),
  todoist_id text unique
);
`;

export function migrate(): Promise<void> {
  if (!globalThis.__migrated) {
    globalThis.__migrated = sql()
      .unsafe(SCHEMA)
      .then(() => undefined)
      .catch((err) => {
        globalThis.__migrated = undefined;
        throw err;
      });
  }
  return globalThis.__migrated;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}
