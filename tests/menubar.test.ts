import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { swiftBarPlugin, timerFeedText } from '../lib/menubar';

test('timer feed is a few plain lines', () => {
  assert.equal(timerFeedText(null), 'none\n');
  const t = { label: 'Hopewell | cover\nsketch', startedAt: 1_000_000, endsAt: 4_600_000, planIds: ['a'] };
  assert.equal(timerFeedText(t), 'running\n4600\n1000\nHopewell cover sketch\n');
  assert.equal(timerFeedText({ ...t, label: '  ' }), 'running\n4600\n1000\nFocus hour\n');
});

test('menu bar plugin is valid bash with the link and key filled in', () => {
  const script = swiftBarPlugin('https://planner.example', 'k'.repeat(48));
  assert.match(script, /^#!\/bin\/bash/);
  assert.match(script, /FEED="https:\/\/planner\.example\/api\/feed\/timer"/);
  assert.match(script, new RegExp(`KEY="${'k'.repeat(48)}"`));
  assert.doesNotMatch(script, /\$\{origin\}|\$\{key\}/);
  const dir = mkdtempSync(join(tmpdir(), 'plugin-'));
  const file = join(dir, 'planner-timer.1s.sh');
  writeFileSync(file, script);
  execFileSync('bash', ['-n', file]); // throws on a syntax error
});
