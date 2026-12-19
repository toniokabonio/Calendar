import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextDue, parseRule } from '../lib/recurrence';

const next = (rule: string, due: string, today: string) => nextDue(parseRule(rule)!, due, today);

test('every other day moves two days past the due date', () => {
  assert.equal(next('every other day', '2026-12-19', '2026-12-19'), '2026-12-21');
  assert.equal(next('every other day at 9am', '2026-12-17', '2026-12-19'), '2026-12-21');
});
test('weekday rules', () => {
  assert.equal(next('every monday', '2026-12-14', '2026-12-19'), '2026-12-21');
  assert.equal(next('every weekday', '2026-12-18', '2026-12-19'), '2026-12-21');
  assert.equal(next('every mon, wed', '2026-12-21', '2026-12-21'), '2026-12-23');
});
test('months keep the day, clamped to month end', () => {
  assert.equal(next('every month', '2026-01-31', '2026-01-31'), '2026-02-28');
  assert.equal(next('every month on the 15th', '2026-12-15', '2026-12-19'), '2027-01-15');
});
test('every! counts from today', () => {
  assert.equal(next('every! 3 days', '2026-12-01', '2026-12-19'), '2026-12-22');
});
test('unknown rules are reported, not guessed', () => {
  assert.equal(parseRule('every last friday'), null);
  assert.equal(parseRule('tomorrow'), null);
});
