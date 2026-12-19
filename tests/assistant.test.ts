// Ask Claude against a stand-in for the Anthropic API (no real requests, no cost).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

type Body = { model: string; system: { text: string; cache_control?: unknown }[]; tools: { name: string; strict?: boolean }[]; messages: { role: string; content: unknown }[]; output_config?: { effort?: string }; fallbacks?: unknown };
type Reply = { status?: number; content?: unknown[]; stop_reason?: string; error?: unknown };

const seen: { body: Body; beta: string | undefined }[] = [];
let script: ((body: Body) => Reply)[] = [];
let server: http.Server;
let dir = '';
let assistant: typeof import('../lib/assistant');
let store: typeof import('../lib/store');
let readDoc: typeof import('../lib/docstore').readDoc;

const lastToolResults = (body: Body) => {
  const last = body.messages[body.messages.length - 1];
  return Array.isArray(last.content) ? (last.content as { type: string; content: string; is_error?: boolean }[]).filter((b) => b.type === 'tool_result') : [];
};
const use = (name: string, input: unknown, id = `tu_${Math.random().toString(36).slice(2, 8)}`) => ({ type: 'tool_use', id, name, input });
const say = (text: string): Reply => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' });

before(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw) as Body;
      seen.push({ body, beta: req.headers['anthropic-beta'] as string | undefined });
      const step = script.shift();
      const r = step ? step(body) : say('(no script)');
      res.writeHead(r.status ?? 200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify(
          r.error ?? {
            id: `msg_${seen.length}`,
            type: 'message',
            role: 'assistant',
            model: body.model,
            content: r.content,
            stop_reason: r.stop_reason ?? 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 100, output_tokens: 20 },
          },
        ),
      );
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test-key-not-real-0000000000';
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'planner-ask-'));
  process.env.DATA_FILE = path.join(dir, 'data.json');
  await fs.writeFile(
    process.env.DATA_FILE,
    JSON.stringify({
      version: 1,
      clients: [
        { id: 'c1', name: 'Twice Rolled Tales', color: '#000', sort: 1 },
        { id: 'c2', name: 'Life', color: '#000', sort: 2 },
      ],
      projects: [{ id: 'p1', clientId: 'c1', parentId: null, name: 'Punderworld', sort: 1 }],
      tasks: [
        { id: 't1', clientId: 'c1', projectId: 'p1', parentId: null, title: 'Chapter 3 spot art', notes: null, section: 'todo', priority: 4, flagged: false, dueDate: '2026-12-22', dueMinutes: null, durationMinutes: null, recurrence: null, sort: 1, completedAt: null, waitingSince: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' },
      ],
      comments: [],
      lastBackup: '2099-01-01',
    }),
  );
  assistant = await import('../lib/assistant');
  store = await import('../lib/store');
  ({ readDoc } = await import('../lib/docstore'));
});

after(() => server.close());

test('local times in New York become the right instant', () => {
  assert.equal(assistant.localToIso('2026-12-19T14:30'), '2026-12-19T19:30:00.000Z');
  assert.equal(assistant.localToIso('2026-07-01T09:00'), '2026-07-01T13:00:00.000Z');
  assert.throws(() => assistant.localToIso('tomorrow'));
});

test('the planner summary lists ids, dates and open to-dos', async () => {
  const text = assistant.plannerSummary(await readDoc(), new Date('2026-12-19T20:00:00Z'));
  assert.match(text, /Now: Sat Dec 19 2026-12-19, 3pm \(America\/New_York\)/);
  assert.match(text, /Tue 2026-12-22/);
  assert.match(text, /- p1 · Punderworld/);
  assert.match(text, /- t1 · Chapter 3 spot art · Twice Rolled Tales › Punderworld · To do · due 2026-12-22/);
});

test('adds a to-do, then undoes it', async () => {
  seen.length = 0;
  script = [
    () => ({ content: [{ type: 'text', text: 'Adding it.' }, use('add_task', { title: 'Color flats', project_id: 'p1', due_date: '2026-12-22', priority: true })], stop_reason: 'tool_use' }),
    (body) => {
      const [r] = lastToolResults(body);
      assert.equal(r.is_error, undefined);
      assert.match(r.content, /^OK\. Added "Color flats" to Twice Rolled Tales › Punderworld \(due Tue Dec 22, Priority\)\. New id: t_/);
      return say('Added "Color flats" to Punderworld for Tuesday.');
    },
  ];
  const res = await assistant.askAssistant('add color flats to punderworld tuesday, priority');
  assert.equal(res.reply, 'Added "Color flats" to Punderworld for Tuesday.');
  assert.deepEqual(res.done, ['Added "Color flats" to Twice Rolled Tales › Punderworld (due Tue Dec 22, Priority)']);
  assert.deepEqual(res.failed, []);
  const t = (await readDoc()).tasks.find((x) => x.title === 'Color flats');
  assert.equal(t?.projectId, 'p1');
  assert.equal(t?.flagged, true);

  // What was sent: Opus 5.5 at low effort, cached instructions, strict tools, refusal fallback on.
  const first = seen[0];
  assert.equal(first.body.model, 'claude-opus-5-5');
  assert.equal(first.body.output_config?.effort, 'low');
  assert.deepEqual(first.body.system[0].cache_control, { type: 'ephemeral' });
  assert.ok(first.body.tools.every((x) => x.strict === true));
  assert.equal(first.body.fallbacks, 'default');
  assert.match(first.beta ?? '', /server-side-fallback-2026-07-01/);
  assert.match(JSON.stringify(first.body.messages[0].content), /<request>add color flats/);
  // The second request carries the first answer back unchanged.
  assert.equal(seen[1].body.messages[1].role, 'assistant');

  await assistant.undoRequest(res.undoId!);
  assert.equal((await readDoc()).tasks.some((x) => x.title === 'Color flats'), false);
  await assert.rejects(assistant.undoRequest(res.undoId!), /no longer be undone/);
});

test('can create a project and then use its new id; a bad id comes back as an error Claude sees', async () => {
  script = [
    () => ({ content: [use('add_project', { client_id: 'c1', name: 'Punderworld 2' }), use('complete_task', { task_id: 'nope' })], stop_reason: 'tool_use' }),
    (body) => {
      const [made, bad] = lastToolResults(body);
      assert.equal(bad.is_error, true);
      assert.match(bad.content, /No to-do with id nope/);
      const id = made.content.match(/New id: (\S+)/)![1];
      return { content: [use('add_task', { title: 'Thumbnails', project_id: id }), use('add_work_log', { project_id: id, text: 'Kickoff call', at: '2026-12-19T10:00' })], stop_reason: 'tool_use' };
    },
    () => say('Made Punderworld 2 with a first to-do and logged the kickoff.'),
  ];
  const res = await assistant.askAssistant('new project punderworld 2 under twice rolled, add thumbnails, log kickoff call this morning');
  assert.deepEqual(res.failed, []); // the last round went fine
  assert.equal(res.done.length, 3);
  const doc = await readDoc();
  const p = doc.projects.find((x) => x.name === 'Punderworld 2')!;
  assert.equal(doc.tasks.find((x) => x.title === 'Thumbnails')?.projectId, p.id);
  const log = doc.worklog?.find((e) => e.text === 'Kickoff call');
  assert.equal(log?.at, '2026-12-19T15:00:00.000Z');

  // Undo is refused once something else changed in the meantime.
  await store.createTask({ title: 'Made by hand', projectId: 'c2' });
  await assert.rejects(assistant.undoRequest(res.undoId!), /Something else changed/);
});

test('updates: move to Waiting, clear the date, add to notes; questions need no tools', async () => {
  script = [
    () => ({ content: [use('update_task', { task_id: 't1', section: 'waiting', due_date: null, append_note: 'Sent to Linnie' })], stop_reason: 'tool_use' }),
    () => say('Moved it to Waiting.'),
  ];
  const res = await assistant.askAssistant('chapter 3 spot art is with linnie now, no date');
  assert.deepEqual(res.done, ['"Chapter 3 spot art": moved to Waiting, no due date, added to the notes']);
  const t = (await readDoc()).tasks.find((x) => x.id === 't1')!;
  assert.equal(t.section, 'waiting');
  assert.equal(t.dueDate, null);
  assert.equal(t.notes, 'Sent to Linnie');

  script = [() => say('Nothing is due this week.')];
  const q = await assistant.askAssistant("what's due this week?");
  assert.equal(q.reply, 'Nothing is due this week.');
  assert.equal(q.undoId, undefined);
});

test('rejects repeat rules the planner cannot follow', async () => {
  script = [
    () => ({ content: [use('add_task', { title: 'Water plants', project_id: 'c2', repeat: 'whenever I feel like it', due_date: '2026-12-20' })], stop_reason: 'tool_use' }),
    (body) => {
      assert.match(lastToolResults(body)[0].content, /can't follow the repeat rule/);
      return { content: [use('add_task', { title: 'Water plants', project_id: 'c2', repeat: 'every 3 days', due_date: '2026-12-20' })], stop_reason: 'tool_use' };
    },
    () => say('Added, repeating every 3 days.'),
  ];
  const res = await assistant.askAssistant('water plants every few days');
  assert.equal((await readDoc()).tasks.find((x) => x.title === 'Water plants')?.recurrence, 'every 3 days');
  assert.equal(res.done.length, 1);
});

test('a refused key is reported as a setup problem; Haiku goes without the fallback', async () => {
  script = [() => ({ status: 401, error: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } })];
  await assert.rejects(assistant.askAssistant('hello'), (err: Error) => err instanceof assistant.AssistantSetupError);

  await fs.writeFile(`${process.env.DATA_FILE}.settings.json`, JSON.stringify({ assistantModel: 'haiku' }));
  seen.length = 0;
  script = [() => say('Hi.')];
  await assistant.askAssistant('hello');
  assert.equal(seen[0].body.model, 'claude-haiku-5-5');
  assert.equal(seen[0].body.fallbacks, undefined);
  assert.doesNotMatch(seen[0].beta ?? '', /server-side-fallback/);
});

test('free commands make the change and can be undone, no Claude involved', async () => {
  seen.length = 0;
  const res = await assistant.runCommand('add Ink cover to Punderworld tomorrow');
  assert.equal(seen.length, 0);
  assert.equal(res.done.length, 1);
  assert.match(res.done[0], /^Added "Ink cover" to Twice Rolled Tales › Punderworld \(due /);
  assert.ok((await readDoc()).tasks.some((t) => t.title === 'Ink cover'));
  await assistant.undoRequest(res.undoId!);
  assert.ok(!(await readDoc()).tasks.some((t) => t.title === 'Ink cover'));
  const help = await assistant.runCommand('help');
  assert.match(help.reply, /Commands/);
  assert.equal(help.undoId, undefined);
});
