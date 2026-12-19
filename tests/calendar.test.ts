import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanDescription, findMeeting } from '../lib/calendar';

test('finds the Meet link and tidies Google descriptions', () => {
  const raw =
    'Hi <b>there</b><br>See <a href="https://docs.google.com/x">the brief</a>&nbsp;&amp; notes<br>-::~:~::~:~:~:~:~:~:~:~:~:~::~:~::-\nJoin with Google Meet: https://meet.google.com/abc-defg-hij\nOr dial: (US) +1 555-555-5555 PIN: 123456#\n\nPlease do not edit this section.\n-::~:~::~:~:~:~:~:~:~:~:~:~::~:~::-';
  assert.deepEqual(findMeeting(undefined, '', raw), { url: 'https://meet.google.com/abc-defg-hij', label: 'Google Meet' });
  assert.equal(cleanDescription(raw), 'Hi there\nSee the brief (https://docs.google.com/x) & notes');
  assert.equal(findMeeting('https://us02web.zoom.us/j/123456789?pwd=abc')?.label, 'Zoom');
  assert.equal(findMeeting('Studio, 12 Main St'), undefined);
});
