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

import { needleAngle, sweepValue, SWEEP_MS } from '../js/dial.js';

test('needleAngle points left at 0, up at 50 and right at 100', () => {
  assert.equal(needleAngle(0), -90);
  assert.equal(needleAngle(50), 0);
  assert.equal(needleAngle(100), 90);
});

test('sweepValue revs to full, holds, then settles exactly on the real percentage', () => {
  assert.equal(sweepValue(0, 74.3), 0);
  assert.equal(sweepValue(SWEEP_MS.up, 74.3), 100);
  assert.equal(sweepValue(SWEEP_MS.up + SWEEP_MS.hold / 2, 74.3), 100);
  assert.equal(sweepValue(SWEEP_MS.up + SWEEP_MS.hold + SWEEP_MS.down, 74.3), 74.3);
  assert.equal(sweepValue(60000, 74.3), 74.3);
});

test('sweepValue only rises on the way up and only falls on the way down', () => {
  let prev = -1;
  for (let t = 0; t <= SWEEP_MS.up; t += 40) { const v = sweepValue(t, 40); assert.ok(v >= prev); prev = v; }
  prev = 101;
  for (let t = SWEEP_MS.up + SWEEP_MS.hold; t <= SWEEP_MS.up + SWEEP_MS.hold + SWEEP_MS.down; t += 40) { const v = sweepValue(t, 40); assert.ok(v <= prev); prev = v; }
});

test('sweepValue never goes above 100 or below 0', () => {
  for (let t = 0; t < 4000; t += 25) { const v = sweepValue(t, 100); assert.ok(v >= 0 && v <= 100); }
});

import { nowPlaying } from '../js/model.js';

const slot = (slotId, start, end, extra = {}) => ({ slotId, date: '2026-12-17', start, end, status: null, subjectId: 's', ...extra });

test('nowPlaying prefers the class in progress', () => {
  const list = [slot('a', '09:00', '09:55'), slot('b', '09:55', '10:50'), slot('c', '11:00', '11:55')];

  const np = nowPlaying(list, '2026-12-17', '10:10');

  assert.equal(np.kind, 'now');
  assert.equal(np.inst.slotId, 'b');
});

test('nowPlaying offers to mark a class that just ended and is unmarked', () => {
  const list = [slot('a', '09:00', '09:55'), slot('c', '13:00', '13:55')];

  const np = nowPlaying(list, '2026-12-17', '10:20');

  assert.equal(np.kind, 'ended');
  assert.equal(np.inst.slotId, 'a');
});

test('nowPlaying ignores an ended class that is already marked or too long ago', () => {
  const marked = [slot('a', '09:00', '09:55', { status: 'A' })];
  const old = [slot('a', '09:00', '09:55')];

  assert.equal(nowPlaying(marked, '2026-12-17', '10:20'), null);
  assert.equal(nowPlaying(old, '2026-12-17', '14:00'), null);
});

test('nowPlaying shows the next class only when it starts within 90 minutes', () => {
  const list = [slot('c', '12:00', '12:55')];

  assert.equal(nowPlaying(list, '2026-12-17', '11:00').kind, 'next');
  assert.equal(nowPlaying(list, '2026-12-17', '09:00'), null);
});

test('nowPlaying skips free periods, cancelled classes and other days', () => {
  const list = [slot('f', '10:00', '11:00', { free: true }), slot('x', '10:00', '11:00', { status: 'C' }), slot('y', '10:00', '11:00', { date: '2026-12-18' })];

  assert.equal(nowPlaying(list, '2026-12-17', '10:30'), null);
});

import { batteryCells } from '../js/dial.js';

test('batteryCells fills whole cells then part of the next one', () => {
  const cells = batteryCells(74.3);

  assert.equal(cells.length, 10);
  assert.deepEqual(cells.slice(0, 7), [1, 1, 1, 1, 1, 1, 1]);
  assert.ok(Math.abs(cells[7] - 0.43) < 1e-9);
  assert.deepEqual(cells.slice(8), [0, 0]);
});

test('batteryCells handles empty, full and out-of-range values', () => {
  assert.deepEqual(batteryCells(0), Array(10).fill(0));
  assert.deepEqual(batteryCells(100), Array(10).fill(1));
  assert.deepEqual(batteryCells(140), Array(10).fill(1));
  assert.deepEqual(batteryCells(-5), Array(10).fill(0));
});
