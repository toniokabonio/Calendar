import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPriority, priorityFirst, urgency } from '../lib/urgency';

const T = '2026-12-19';
const t = (dueDate: string | undefined, extra = {}) => ({ dueDate, section: 'todo' as const, flagged: false, ...extra });

test('tint by days until due', () => {
  assert.equal(urgency(t('2026-12-27'), T), 'none'); // 8 days
  assert.equal(urgency(t('2026-12-25'), T), 'none'); // 6 days
  assert.equal(urgency(t('2026-12-24'), T), 'soon'); // 5 days
  assert.equal(urgency(t('2026-12-22'), T), 'near'); // 3 days
  assert.equal(urgency(t('2026-12-21'), T), 'near'); // 2 days
  assert.equal(urgency(t('2026-12-20'), T), 'due'); // tomorrow
  assert.equal(urgency(t('2026-12-10'), T), 'due'); // overdue
  assert.equal(urgency(t(undefined), T), 'none');
  assert.equal(urgency({ ...t('2026-12-20'), section: 'waiting' }, T), 'none');
});

test('due within a day counts as Priority, and Priority sorts first', () => {
  assert.equal(isPriority(t('2026-12-20'), T), true);
  assert.equal(isPriority(t('2026-12-23'), T), false);
  assert.equal(isPriority(t(undefined, { flagged: true }), T), true);
  const list = [t('2026-12-30'), t(undefined, { flagged: true }), t('2026-12-23')];
  assert.deepEqual(priorityFirst(list, T).map((x) => x.flagged || x.dueDate), [true, '2026-12-30', '2026-12-23']);
});
