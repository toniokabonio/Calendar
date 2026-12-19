import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchProject, parseQuickAdd } from '../lib/quickadd';

const today = '2026-12-19'; // a Saturday

test('date, time, priority, project and length', () => {
  assert.deepEqual(parseQuickAdd('Cover sketch tomorrow 2pm p1 #Hopewell for 2h', today), {
    title: 'Cover sketch', projectQuery: 'Hopewell', priority: 1, durationMinutes: 120, dueMinutes: 840, dueDate: '2026-12-20',
  });
});
test('repeat rule and quoted project', () => {
  const r = parseQuickAdd('Send update every other day 9am #"Fold-A-Freak 3"', today);
  assert.equal(r.title, 'Send update');
  assert.equal(r.recurrence, 'every other day');
  assert.equal(r.projectQuery, 'Fold-A-Freak 3');
  assert.equal(r.dueMinutes, 540);
});
test('month names and waiting', () => {
  const r = parseQuickAdd('Map notes dec 22 waiting', today);
  assert.equal(r.dueDate, '2026-12-22');
  assert.equal(r.waiting, true);
  assert.equal(r.title, 'Map notes');
});
test('plain text stays plain', () => {
  assert.deepEqual(parseQuickAdd('Plain task', today), { title: 'Plain task' });
});
test('project matching ignores case and spacing', () => {
  const opts = [{ id: '1', name: 'Eclipse › SWOMP' }, { id: '2', name: 'Fold-A-Freak 3' }, { id: '3', name: 'Hopewell' }];
  assert.equal(matchProject('swomp', opts)?.id, '1');
  assert.equal(matchProject('foldafreak3', opts)?.id, '2');
  assert.equal(matchProject('hope', opts)?.id, '3');
});

test('"!" tags a task Priority', () => {
  const p = parseQuickAdd('Send proofs ! tomorrow', '2026-12-19');
  assert.equal(p.flagged, true);
  assert.equal(p.title, 'Send proofs');
});
