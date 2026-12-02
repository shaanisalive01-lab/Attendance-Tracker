import test from 'node:test';
import assert from 'node:assert/strict';
import { widgetSummary } from '../js/widget.js';
import { emptyState, assignSlotIds, logKey } from '../js/model.js';

function sample() {
  const s = emptyState();
  s.settings.semStart = '2026-08-03'; s.settings.semEnd = '2026-12-31';
  s.subjects = [{ id: 'm', name: 'Maths' }, { id: 'p', name: 'Physics Lab' }];
  s.template = assignSlotIds([
    { subjectId: 'm', day: 1, start: '09:00', end: '10:00', type: 'theory', room: '101' },
    { subjectId: 'p', day: 1, start: '10:00', end: '12:00', type: 'lab', room: 'L2' },
  ]);
  s.opening.m = { attended: 30, held: 40, asOf: null };
  s.opening.p = { attended: 20, held: 30, asOf: null };
  return s;
}

test('summary has subject totals, flags and 14 days of classes', () => {
  const s = sample();
  s.logs[logKey('2026-08-10', 'd1_0900')] = { sid: 'm', st: 'M' };
  const w = widgetSummary(s, '2026-08-10', new Date('2026-08-10T08:00:00Z'), 'https://x/app/');
  assert.equal(w.threshold, 75);
  assert.equal(w.appUrl, 'https://x/app/');
  const m = w.subjects.find((x) => x.name === 'Maths');
  assert.deepEqual([m.attended, m.held, m.status], [30, 41, 'red']); // 73.2%
  assert.equal(m.recover, 1 * 0 + 3); // (75*41-3000)/25 = 3
  const p = w.subjects.find((x) => x.name === 'Physics Lab');
  assert.equal(p.status, 'red');
  // Mondays 10 Aug and 17 Aug fall in the 14-day window, two classes each
  assert.equal(w.classes.length, 4);
  assert.deepEqual(w.classes[0], { date: '2026-08-10', start: '09:00', end: '10:00', subject: 'Maths', room: '101', type: 'theory', status: 'M' });
  assert.equal(w.classes[1].status, null);
});

test('summary is valid JSON with no extra personal data', () => {
  const w = widgetSummary(sample(), '2026-08-10');
  const text = JSON.stringify(w);
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['app', 'appUrl', 'classes', 'generatedAt', 'subjects', 'threshold', 'today', 'v']);
});
