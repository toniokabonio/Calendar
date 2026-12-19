import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretCommand } from '../lib/commands';
import type { Doc } from '../lib/docstore';

const today = '2026-12-19'; // a Saturday
const task = (id: string, title: string, projectId: string, extra = {}) => ({
  id, title, clientId: projectId.startsWith('c') ? projectId : 'c1', projectId, parentId: null, notes: null, section: 'todo', priority: 4,
  flagged: false, dueDate: null, dueMinutes: null, durationMinutes: null, recurrence: null, sort: 1, completedAt: null, waitingSince: null,
  createdAt: '', updatedAt: '', ...extra,
});
const doc = {
  version: 1,
  clients: [
    { id: 'c0', name: 'Inbox', color: '', sort: 0 },
    { id: 'c1', name: 'Stillfleet Studio', color: '', sort: 1 },
    { id: 'c2', name: 'Eerie Games', color: '', sort: 2 },
    { id: 'c3', name: 'Life', color: '', sort: 3 },
  ],
  projects: [
    { id: 'p1', clientId: 'c1', parentId: null, name: 'Eclipse', sort: 1 },
    { id: 'p2', clientId: 'c1', parentId: 'p1', name: 'SWOMP', sort: 2 },
    { id: 'p3', clientId: 'c1', parentId: null, name: 'Book of Capers', sort: 3 },
    { id: 'p4', clientId: 'c2', parentId: null, name: 'Hopewell', sort: 1 },
  ],
  tasks: [
    task('t1', 'Layout fancying', 'p3', { dueDate: '2026-12-19' }),
    task('t2', 'Send Wythe the layout updates', 'p3', { dueDate: '2026-12-23' }),
    task('t3', 'Send Hopewell update to Scott', 'p4', { dueDate: '2026-12-18', dueMinutes: 540 }),
    task('t4', 'Old thing', 'p4', { completedAt: '2026-12-01T00:00:00Z' }),
  ],
  comments: [],
} as unknown as Doc;

const run = (text: string) => interpretCommand(text, doc, today);
const action = (text: string) => {
  const r = run(text);
  assert.equal(r.kind, 'actions', `${text} → ${JSON.stringify(r)}`);
  return r.kind === 'actions' ? r.actions : [];
};
const answer = (text: string) => {
  const r = run(text);
  assert.equal(r.kind, 'answer', `${text} → ${JSON.stringify(r)}`);
  return r.kind === 'answer' ? r.text : '';
};

test('add, with a project, date and time', () => {
  assert.deepEqual(action('add Color flats to Book of Capers friday 2pm'), [
    { name: 'add_task', input: { title: 'Color flats', project_id: 'p3', due_date: '2026-12-25', due_time: '14:00' } },
  ]);
  assert.deepEqual(action('add "Send layout to Wythe" to Book of Capers, due Friday'), [
    { name: 'add_task', input: { title: 'Send layout to Wythe', project_id: 'p3', due_date: '2026-12-25' } },
  ]);
  assert.deepEqual(action('Hopewell: Ink cover tomorrow'), [{ name: 'add_task', input: { title: 'Ink cover', project_id: 'p4', due_date: '2026-12-20' } }]);
  assert.deepEqual(action('add creature concepts to Eclipse › SWOMP'), [{ name: 'add_task', input: { title: 'Creature concepts', project_id: 'p2' } }]);
  assert.deepEqual(action('Call the vet #Life every monday'), [
    { name: 'add_task', input: { title: 'Call the vet', project_id: 'c3', due_date: '2026-12-19', repeat: 'every monday' } },
  ]);
  // No project named: the Inbox.
  assert.deepEqual(action('Buy ink'), [{ name: 'add_task', input: { title: 'Buy ink', project_id: 'c0' } }]);
  // "to" that isn't a project stays in the title.
  assert.deepEqual(action('add Talk to Wythe to Eclipse'), [{ name: 'add_task', input: { title: 'Talk to Wythe', project_id: 'p1' } }]);
});

test('work log', () => {
  const want = [{ name: 'add_work_log', input: { project_id: 'p4', text: 'Inked pages 3 and 4' } }];
  assert.deepEqual(action('log Hopewell: inked pages 3 and 4'), want);
  assert.deepEqual(action('log on hopewell - inked pages 3 and 4'), want);
  assert.deepEqual(action("update Hopewell's work log: inked pages 3 and 4"), want);
  assert.deepEqual(action('Hopewell log: inked pages 3 and 4'), want);
  assert.match(answer('log Nowhere: stuff'), /No project called "Nowhere"/);
  // Not a project in front: just a to-do that mentions a log.
  assert.equal(action('Fix the log: urgent')[0].name, 'add_task');
});

test('done, wait, todo, delete, priority by part of the title', () => {
  assert.deepEqual(action('done layout fancying'), [{ name: 'complete_task', input: { task_id: 't1' } }]);
  assert.deepEqual(action('wait wythe'), [{ name: 'update_task', input: { task_id: 't2', section: 'waiting' } }]);
  assert.deepEqual(action('move Layout fancying to waiting'), [{ name: 'update_task', input: { task_id: 't1', section: 'waiting' } }]);
  assert.deepEqual(action('todo layout fancying'), [{ name: 'update_task', input: { task_id: 't1', section: 'todo' } }]);
  assert.deepEqual(action('delete scott'), [{ name: 'delete_task', input: { task_id: 't3' } }]);
  assert.deepEqual(action('priority layout fancying'), [{ name: 'update_task', input: { task_id: 't1', priority: true } }]);
  assert.deepEqual(action('priority Eclipse'), [{ name: 'set_project_priority', input: { project_id: 'p1', priority: true } }]);
  assert.deepEqual(action('no priority layout fancying'), [{ name: 'update_task', input: { task_id: 't1', priority: false } }]);
  assert.match(answer('done send'), /More than one to-do matches: "Send Wythe the layout updates", "Send Hopewell update to Scott"/);
  assert.match(answer('done old thing'), /No open to-do matches/);
});

test('move to a date or another project', () => {
  assert.deepEqual(action('move layout fancying to friday'), [{ name: 'update_task', input: { task_id: 't1', due_date: '2026-12-25' } }]);
  assert.deepEqual(action('move layout fancying to tomorrow 3pm'), [{ name: 'update_task', input: { task_id: 't1', due_date: '2026-12-20', due_time: '15:00' } }]);
  assert.deepEqual(action('move layout fancying to Eclipse'), [{ name: 'update_task', input: { task_id: 't1', project_id: 'p1' } }]);
  assert.match(answer('move layout fancying to someday'), /isn't a date or a project/);
});

test('plan an hour', () => {
  assert.deepEqual(action('plan layout fancying 2pm tomorrow'), [{ name: 'plan_hour', input: { date: '2026-12-20', hour: 14, task_id: 't1' } }]);
  assert.deepEqual(action('plan Lunch with Kae 1pm'), [{ name: 'plan_hour', input: { date: today, hour: 13, text: 'Lunch with Kae' } }]);
  assert.match(answer('plan layout fancying'), /Say which hour/);
});

test("what's due, and help", () => {
  const t = answer("what's due today?");
  assert.match(t, /Layout fancying \(Stillfleet Studio › Book of Capers\)/);
  assert.match(t, /Fri Dec 18 · Send Hopewell update to Scott/); // overdue counts, with its date
  assert.doesNotMatch(t, /Wythe/);
  assert.match(answer('due this week'), /Wed Dec 23 · Send Wythe the layout updates/);
  assert.equal(answer('due tomorrow'), 'Nothing due tomorrow.');
  assert.match(answer('help'), /log Hopewell: inked pages 3 and 4/);
});
