import test from 'node:test';
import assert from 'node:assert/strict';
import { unmarkedOver } from '../js/model.js';

const cls = (slotId, start, end, extra = {}) => ({ slotId, date: '2026-12-11', start, end, status: null, ...extra });

test('unmarkedOver returns only finished, unmarked, real classes', () => {
  const list = [
    cls('done', '09:00', '09:55'),
    cls('marked', '09:55', '10:50', { status: 'A' }),
    cls('free', '11:00', '11:55', { free: true }),
    cls('running', '12:00', '13:00'),
    cls('later', '14:00', '15:00'),
  ];

  const result = unmarkedOver(list, '2026-12-11', '12:30');

  assert.deepEqual(result.map((i) => i.slotId), ['done']);
});

test('unmarkedOver treats every class on a past day as finished and none on a future day', () => {
  const list = [cls('a', '14:00', '15:00')];

  assert.equal(unmarkedOver(list, '2026-12-12', '08:00').length, 1);
  assert.equal(unmarkedOver(list, '2026-12-10', '23:00').length, 0);
});

import { overallStats, newSemesterState, emptyState } from '../js/model.js';

test('overallStats adds every subject together', () => {
  const stats = { a: { attended: 18, held: 20 }, b: { attended: 6, held: 10 } };

  const all = overallStats(stats);

  assert.equal(all.attended, 24);
  assert.equal(all.held, 30);
  assert.equal(all.pct, 80);
});

test('overallStats has no percentage before any class is counted', () => {
  assert.equal(overallStats({ a: { attended: 0, held: 0 } }).pct, null);
  assert.equal(overallStats({}).pct, null);
});

test('newSemesterState clears the old term but keeps the choices that carry over', () => {
  const old = emptyState();
  old.settings = { ...old.settings, threshold: 85, eligibleAt: 75, semStart: '2026-09-21', semEnd: '2027-01-01', lastBackup: '2026-12-11' };
  old.subjects = [{ id: 's1', name: 'Maths' }];
  old.template = [{ id: 'd1_0900', subjectId: 's1', day: 1, start: '09:00', end: '09:55', type: 'theory', room: '' }];
  old.opening = { s1: { attended: 5, held: 6, asOf: '2026-12-02' } };
  old.logs = { '2026-12-03|d1_0900': { sid: 's1', st: 'A' } };
  old.holidays = { '2026-12-25': 'Holiday' };
  old.extras = [{ id: 'x1' }];
  old.exams = [{ id: 'e1' }];
  old.plans = { '2026-12-03': { tasks: [] } };

  const next = newSemesterState(old);

  assert.deepEqual([next.subjects, next.template, next.extras, next.exams], [[], [], [], []]);
  assert.deepEqual([next.opening, next.logs, next.holidays, next.plans], [{}, {}, {}, {}]);
  assert.equal(next.settings.semStart, null);
  assert.equal(next.settings.semEnd, null);
  assert.equal(next.settings.threshold, 85);
  assert.equal(next.settings.eligibleAt, 75);
  assert.equal(next.settings.lastBackup, '2026-12-11');
  assert.equal(old.subjects.length, 1, 'the old state is not changed');
});
