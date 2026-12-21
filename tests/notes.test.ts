// Meeting notes: the text format, keeping links through edits, and notes from Claude's inbox.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { noteToText, parseNoteText, parseTime, relink } from '../lib/notes';

let dir = '';
let store: typeof import('../lib/store');
let readDoc: typeof import('../lib/docstore').readDoc;

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'planner-notes-'));
  process.env.DATA_FILE = path.join(dir, 'data.json');
  store = await import('../lib/store');
  ({ readDoc } = await import('../lib/docstore'));
  await fs.writeFile(
    process.env.DATA_FILE!,
    JSON.stringify({
      version: 1,
      clients: [
        { id: 'c1', name: 'Stillfleet Studio', color: '#000', sort: 1 },
        { id: 'c9', name: 'Inbox', color: '#000', sort: 9 },
      ],
      projects: [
        { id: 'p1', clientId: 'c1', parentId: null, name: 'Book of Capers', sort: 1 },
        { id: 'p2', clientId: 'c1', parentId: null, name: 'Immortal City', sort: 2 },
      ],
      tasks: [],
      comments: [],
      lastBackup: '2099-01-01',
    }),
  );
});

test('reads bullets, sub-bullets and headings from text', () => {
  const lines = parseNoteText('# Book of Capers\n- Send to Wythe\n  * Cover\n\n\tdeep one\n1. numbered\nplain line');
  assert.deepEqual(lines, [
    { text: 'Book of Capers', level: 0, heading: true },
    { text: 'Send to Wythe', level: 0 },
    { text: 'Cover', level: 1 },
    { text: 'deep one', level: 1 },
    { text: 'numbered', level: 0 },
    { text: 'plain line', level: 0 },
  ]);
  assert.equal(noteToText(lines.slice(0, 3)), '# Book of Capers\n- Send to Wythe\n  - Cover');
});

test('edits keep links on unchanged lines, in order', () => {
  const before = [
    { text: 'Call', level: 0, taskId: 't1' },
    { text: 'Call', level: 0, taskId: 't2' },
    { text: 'BoC', level: 0, heading: true, projectId: 'p1' },
    { text: 'Old words', level: 0, taskId: 't3' },
  ];
  const after = relink(before, parseNoteText('# boc\n- call\n- New words\n- Call'));
  assert.deepEqual(after, [
    { text: 'boc', level: 0, heading: true, projectId: 'p1' },
    { text: 'call', level: 0, taskId: 't1' },
    { text: 'New words', level: 0 },
    { text: 'Call', level: 0, taskId: 't2' },
  ]);
});

test('reads meeting times', () => {
  assert.equal(parseTime('12:00'), 720);
  assert.equal(parseTime('noon'), undefined);
  assert.equal(parseTime('2pm'), 840);
  assert.equal(parseTime('11:30 AM'), 690);
  assert.equal(parseTime('12am'), 0);
  assert.equal(parseTime('14:30'), 870);
  assert.equal(parseTime('13pm'), undefined);
});

test('notes from the inbox make their to-dos and calendar chips together', async () => {
  const inbox = path.join(dir, 'inbox');
  await fs.mkdir(inbox, { recursive: true });
  await fs.writeFile(
    path.join(inbox, '1-note.json'),
    JSON.stringify({
      type: 'note',
      date: '2026-12-21',
      title: 'Catch-up with Wythe',
      items: [
        { text: 'Book of Capers', heading: true, project: 'Book of Capers' },
        { text: 'Send BoC to Wythe today', task: { dueDate: '2026-12-21' } },
        { text: 'Cover', level: 1 },
        { text: 'Kick-off call about Immortal City', task: { title: 'Immortal City kick-off', project: 'Immortal City', dueDate: '2026-12-30', time: '11:30 AM', durationMinutes: 60 } },
        { text: 'Follow up with Mike on backer rewards', task: {} },
      ],
    }),
  );
  // A bad one changes nothing at all (no stray to-dos).
  await fs.writeFile(
    path.join(inbox, '2-bad.json'),
    JSON.stringify({ type: 'note', items: [{ text: 'ok', task: { dueDate: '2026-12-22' } }, { text: 'bad', task: { project: 'Nope' } }] }),
  );
  assert.equal(await store.applyInbox(), 1);
  const doc = await readDoc();
  assert.equal(doc.tasks.length, 3);
  const [boc, kick, mike] = doc.tasks;
  assert.deepEqual([boc.projectId, boc.dueDate, boc.dueMinutes], ['p1', '2026-12-21', null]);
  assert.deepEqual([kick.title, kick.projectId, kick.dueDate, kick.dueMinutes, kick.durationMinutes], ['Immortal City kick-off', 'p2', '2026-12-30', 690, 60]);
  assert.deepEqual([mike.clientId, mike.projectId, mike.dueDate], ['c1', 'p1', null], 'falls back to the heading’s project');
  assert.match(boc.notes!, /From meeting notes \(2026-12-21\): Catch-up with Wythe/);
  assert.equal(doc.notes!.length, 1);
  assert.deepEqual(
    doc.notes![0].items.map((i) => [i.text, i.level, i.taskId ?? null]),
    [
      ['Book of Capers', 0, null],
      ['Send BoC to Wythe today', 0, boc.id],
      ['Cover', 1, null],
      ['Kick-off call about Immortal City', 0, kick.id],
      ['Follow up with Mike on backer rewards', 0, mike.id],
    ],
  );
  assert.match(await fs.readFile(path.join(inbox, 'failed', '2-bad.json.error.txt'), 'utf8'), /No project called "Nope"/);
});

test('notes from the app: add, edit (links kept), list, delete', async () => {
  const id = await store.addNote({ title: '', text: '- First\n  - Sub', date: 'bad' });
  let doc = await readDoc();
  const added = doc.notes!.find((n) => n.id === id)!;
  assert.equal(added.title, 'Meeting notes');
  assert.match(added.date, /^\d{4}-\d{2}-\d{2}$/);

  const linked = doc.notes!.find((n) => n.id !== id)!;
  const text = noteToText(linked.items);
  await store.updateNote(linked.id, { title: 'Wythe catch-up', text: text.replace('Cover', 'Cover art') + '\n- Added later' });
  const notes = await store.listNotes();
  const edited = notes.find((n) => n.id === linked.id)!;
  assert.equal(edited.title, 'Wythe catch-up');
  assert.equal(edited.items.filter((i) => i.taskId).length, 3, 'unchanged bullets keep their to-dos');
  assert.equal(edited.items.at(-1)!.text, 'Added later');
  assert.equal(notes[0].date >= notes[1].date, true, 'newest day first');

  await store.completeTask(edited.items[1].taskId!);
  assert.equal((await store.listNotes()).find((n) => n.id === linked.id)!.items[1].taskDone, true);

  await assert.rejects(store.updateNote(linked.id, { text: '   ' }), /at least one line/);
  await store.removeNote(id);
  doc = await readDoc();
  assert.equal(doc.notes!.length, 1);
  assert.equal(doc.tasks.length, 3, 'deleting notes keeps their to-dos');
});
