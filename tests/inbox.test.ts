// Runs against a throwaway data file (see the "test" script: --conditions=react-server).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dir = '';
let store: typeof import('../lib/store');
let readDoc: typeof import('../lib/docstore').readDoc;

const now = '2026-12-19T12:00:00.000Z';
before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'planner-inbox-'));
  process.env.DATA_FILE = path.join(dir, 'data.json');
  store = await import('../lib/store');
  ({ readDoc } = await import('../lib/docstore'));
  await fs.writeFile(
    process.env.DATA_FILE!,
    JSON.stringify({
      version: 1,
      clients: [
        { id: 'c1', name: 'Stillfleet Studio', color: '#000', sort: 1 },
        { id: 'c2', name: 'Eerie Games', color: '#000', sort: 2 },
        { id: 'c3', name: 'Life', color: '#000', sort: 3 },
      ],
      projects: [
        { id: 'p1', clientId: 'c1', parentId: null, name: 'Eclipse', sort: 1 },
        { id: 'p2', clientId: 'c1', parentId: 'p1', name: 'SWOMP', sort: 2 },
        { id: 'p3', clientId: 'c2', parentId: null, name: 'Hopewell', sort: 1 },
        { id: 'p4', clientId: 'c2', parentId: null, name: 'Eclipse', sort: 2 },
      ],
      tasks: [],
      comments: [],
      lastBackup: '2099-01-01',
    }),
  );
});

test('finds projects by name, path or client', async () => {
  const doc = await readDoc();
  assert.equal(store.resolveProject(doc, { project: 'hopewell' }), 'p3');
  assert.equal(store.resolveProject(doc, { project: 'Eclipse > SWOMP' }), 'p2');
  assert.equal(store.resolveProject(doc, { project: 'Eclipse', client: 'Stillfleet Studio' }), 'p1');
  assert.equal(store.resolveProject(doc, { project: 'Life' }), 'c3');
  assert.throws(() => store.resolveProject(doc, { project: 'Eclipse' }), /More than one/);
  assert.throws(() => store.resolveProject(doc, { project: 'Nope' }), /No project/);
});

test('applies inbox requests once, and parks bad ones with the reason', async () => {
  const inbox = path.join(dir, 'inbox');
  await fs.mkdir(inbox, { recursive: true });
  await fs.writeFile(
    path.join(inbox, '1-task.json'),
    JSON.stringify({ type: 'task', project: 'Eclipse', client: 'Stillfleet Studio', title: 'Continue messing with layout', section: 'todo' }),
  );
  await fs.writeFile(path.join(inbox, '2-log.json'), JSON.stringify({ type: 'worklog', project: 'Hopewell', text: 'Inked page 4', at: now }));
  await fs.writeFile(path.join(inbox, '3-bad.json'), JSON.stringify({ type: 'worklog', project: 'Nope', text: 'x' }));

  const [first, second] = await Promise.all([store.applyInbox(), store.applyInbox()]);
  assert.equal(first, 2);
  assert.equal(second, 2); // same pass, not applied twice
  assert.equal(await store.applyInbox(), 0);

  const doc = await readDoc();
  const tasks = doc.tasks.filter((t) => t.title === 'Continue messing with layout');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].projectId, 'p1');
  assert.equal(tasks[0].clientId, 'c1');
  assert.equal(tasks[0].section, 'todo');
  assert.deepEqual(doc.worklog?.map((e) => [e.projectId, e.text, e.at]), [['p3', 'Inked page 4', now]]);

  assert.deepEqual((await fs.readdir(inbox)).sort(), ['failed']);
  assert.deepEqual((await fs.readdir(path.join(inbox, 'failed'))).sort(), ['3-bad.json', '3-bad.json.error.txt']);
  assert.match(await fs.readFile(path.join(inbox, 'failed', '3-bad.json.error.txt'), 'utf8'), /No project called "Nope"/);
});

test('the Heatmap counts logged hours, log entries and finished to-dos', async () => {
  const doc = await readDoc();
  const taskId = doc.tasks[0].id;
  const blockId = await store.addPlanBlock('2026-12-18', 10, taskId);
  await store.logPlanBlock(blockId, true);
  await store.completeTask(taskId);
  let kinds = (await store.heatEvents()).map((e) => `${e.projectId}:${e.kind}`).sort();
  assert.deepEqual(kinds, ['p1:done', 'p1:hour', 'p3:log']);
  await store.reopenTask(taskId);
  kinds = (await store.heatEvents()).map((e) => `${e.projectId}:${e.kind}`).sort();
  assert.deepEqual(kinds, ['p1:hour', 'p3:log']);
});
