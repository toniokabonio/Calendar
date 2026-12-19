import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHeat, describe, heatLevel, type HeatEvent } from '../lib/heat';

const ev = (projectId: string, day: string, kind: HeatEvent['kind']): HeatEvent => ({ projectId, day, kind });

test('adds up hours, log entries and finished to-dos per project and day', () => {
  const rows = buildHeat(
    [
      ev('a', '2026-12-14', 'hour'),
      ev('a', '2026-12-14', 'hour'),
      ev('a', '2026-12-15', 'log'),
      ev('a', '2026-12-15', 'done'),
      ev('b', '2026-12-20', 'done'),
      ev('b', '2026-12-13', 'hour'), // before the range
      ev('b', '2026-12-21', 'hour'), // after the range
    ],
    '2026-12-14',
    '2026-12-20',
  );
  const a = rows.get('a')!;
  assert.deepEqual(a.days['2026-12-14'], { hours: 2, logs: 0, done: 0, score: 2 });
  assert.deepEqual(a.days['2026-12-15'], { hours: 0, logs: 1, done: 1, score: 2 });
  assert.deepEqual(a.total, { hours: 2, logs: 1, done: 1, score: 4 });
  assert.deepEqual(rows.get('b')!.total, { hours: 0, logs: 0, done: 1, score: 1 });
});

test('colour level is relative to the busiest', () => {
  assert.equal(heatLevel(0, 10), 0);
  assert.equal(heatLevel(1, 10), 1);
  assert.equal(heatLevel(5, 10), 3);
  assert.equal(heatLevel(10, 10), 5);
  assert.equal(heatLevel(3, 0), 0);
});

test('describes a cell in words', () => {
  assert.equal(describe(undefined), 'Nothing logged');
  assert.equal(describe({ hours: 2, logs: 1, done: 3, score: 6 }), '2h worked · 1 log entry · 3 done');
  assert.equal(describe({ hours: 0, logs: 2, done: 0, score: 2 }), '2 log entries');
});
