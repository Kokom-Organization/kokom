import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionFor } from '../src/workspace/sections.ts';
import { calendarText } from '../src/features/events/calendar.ts';

test('feature routes activate their own contextual navigation', () => {
  for (const [path, section] of [
    ['/profile', 'profile'],
    ['/settings', 'settings'],
    ['/groups/a', 'chats'],
    ['/secure/a', 'chats'],
    ['/groups/new', 'chats'],
    ['/groups/a/settings', 'groups'],
    ['/groups/a/members', 'groups'],
    ['/groups/a/calls/b', 'calls'],
    ['/private/a/calls/b', 'calls'],
    ['/groups/a/expenses', 'expenses'],
    ['/events/a', 'events'],
    ['/groups/a/events/new', 'events'],
    ['/groups/a/photos', 'media'],
    ['/groups/a/album', 'media'],
    ['/groups/a/location', 'locations'],
    ['/admin/rules', 'settings'],
  ])
    assert.equal(sectionFor(path), section, path);
});
test('calendar export escapes text, uses UTC and folds Unicode content safely', () => {
  const text = calendarText({
    id: 'event-id',
    title: 'Meet, plan; go\\home',
    description: 'First line\nSecond line\n' + '🌍'.repeat(50),
    place: 'Park',
    startsAt: '2027-01-01T18:00:00+05:30',
    updatedAt: '2027-01-01T00:00:00Z',
    canceledAt: null,
  });
  assert.match(text, /DTSTART:20270101T123000Z/);
  assert.ok(text.includes('SUMMARY:Meet\\, plan\\; go\\\\home'));
  assert.ok(text.includes('First line\\nSecond line\\n'));
  assert.ok(text.endsWith('END:VCALENDAR\r\n'));
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75);
  assert.equal(text.includes('�'), false);
});
