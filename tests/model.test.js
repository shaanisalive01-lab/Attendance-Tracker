import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, assignSlotIds, instancesBetween, computeStats, upcomingCounts, logKey, makeBackup, validateBackup } from '../js/model.js';
import { weekday, addDays, toISO, fromISO } from '../js/dates.js';

function sample() {
  const s = emptyState();
  s.settings.semStart = '2026-08-03'; // Monday
  s.settings.semEnd = '2026-08-16';   // Sunday, two weeks
  s.subjects = [{ id: 'm', name: 'Maths' }, { id: 'p', name: 'Physics Lab' }];
  s.template = assignSlotIds([
    { subjectId: 'm', day: 1, start: '09:00', end: '10:00', type: 'theory', room: '101' },
    { subjectId: 'p', day: 1, start: '08:00', end: '10:00', type: 'lab', room: 'L2' },
    { subjectId: 'm', day: 3, start: '11:00', end: '12:00', type: 'theory', room: '' },
  ]);
  return s;
}

test('dates: weekday and local arithmetic', () => {
  assert.equal(weekday('2026-08-03'), 1);
  assert.equal(weekday('2026-08-09'), 7);
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(toISO(fromISO('2026-03-29')), '2026-03-29');
});

test('instances: generated per week, sorted by date then start', () => {
  const inst = instancesBetween(sample(), '2026-08-01', '2026-08-31');
  assert.equal(inst.length, 6); // (Mon: 2 + Wed: 1) x 2 weeks
  assert.deepEqual(inst.map((i) => i.date + ' ' + i.start), [
    '2026-08-03 08:00', '2026-08-03 09:00', '2026-08-05 11:00',
    '2026-08-10 08:00', '2026-08-10 09:00', '2026-08-12 11:00',
  ]);
});
test('instances: empty without semester dates', () => {
  const s = sample(); s.settings.semEnd = null;
  assert.equal(instancesBetween(s, '2026-08-01', '2026-08-31').length, 0);
});

test('totals always equal opening + logged', () => {
  const s = sample();
  s.opening.m = { attended: 10, held: 12, asOf: '2026-08-02' };
  s.logs[logKey('2026-08-03', 'd1_0900')] = { sid: 'm', st: 'A' };
  s.logs[logKey('2026-08-05', 'd3_1100')] = { sid: 'm', st: 'M' };
  s.logs[logKey('2026-08-10', 'd1_0800')] = { sid: 'p', st: 'A' };
  const st = computeStats(s);
  assert.deepEqual([st.m.attended, st.m.held], [11, 14]);
  assert.deepEqual([st.m.logged.attended, st.m.logged.held], [1, 2]);
  assert.deepEqual([st.p.attended, st.p.held], [1, 1]);
  for (const x of Object.values(st)) {
    assert.equal(x.attended, x.opening.attended + x.logged.attended);
    assert.equal(x.held, x.opening.held + x.logged.held);
  }
});

test('upcoming counts exclude marked classes and the past', () => {
  const s = sample();
  s.logs[logKey('2026-08-10', 'd1_0900')] = { sid: 'm', st: 'A' };
  const c = upcomingCounts(s, '2026-08-10');
  assert.equal(c.m, 1); // only Wed 12th left (Mon 10th is marked)
  assert.equal(c.p, 1);
});

test('slot ids are deterministic and unique', () => {
  const a = assignSlotIds([{ day: 1, start: '09:00' }, { day: 1, start: '09:00' }]);
  assert.deepEqual(a.map((x) => x.id), ['d1_0900', 'd1_0900_2']);
});

test('backup round-trips and validates', () => {
  const s = sample();
  s.opening.m = { attended: 3, held: 4, asOf: null };
  s.logs[logKey('2026-08-03', 'd1_0900')] = { sid: 'm', st: 'A' };
  const r = validateBackup(JSON.stringify(makeBackup(s)));
  assert.ok(r.ok, r.errors.join('; '));
  assert.deepEqual(r.state, s);
});

test('backup validation rejects bad files with clear messages', () => {
  assert.match(validateBackup('{nope').errors[0], /not valid JSON/);
  assert.match(validateBackup('[]').errors[0], /backup object/);
  assert.match(validateBackup('{"app":"other"}').errors[0], /not a backup from this app/);
  const good = makeBackup(sample());
  const bad = (fn) => { const c = JSON.parse(JSON.stringify(good)); fn(c); return validateBackup(c); };
  assert.match(bad((c) => { c.version = 9; }).errors[0], /Unsupported backup version/);
  assert.ok(bad((c) => { c.data.settings.threshold = 70; }).errors.some((e) => /threshold/.test(e)));
  assert.ok(bad((c) => { c.data.opening.m = { attended: 5, held: 2 }; }).errors.some((e) => /more than held/.test(e)));
  assert.ok(bad((c) => { c.data.template[0].subjectId = 'zzz'; }).errors.some((e) => /unknown subject/.test(e)));
  assert.ok(bad((c) => { c.data.template[0].start = '25:00'; }).errors.some((e) => /HH:MM/.test(e)));
  assert.ok(bad((c) => { c.data.logs['2026-08-03|x'] = { sid: 'm', st: 'Z' }; }).errors.some((e) => /bad status/.test(e)));
  assert.ok(bad((c) => { c.data.settings.semStart = '2026-13-40'; }).errors.some((e) => /semStart/.test(e)));
});

import { trendSeries, crossingForecast, skipDayPlan } from '../js/model.js';
import { meets } from '../js/calc.js';

test('holidays and cancelled classes count as nothing and are not upcoming', () => {
  const s = sample();
  s.holidays['2026-08-10'] = 'Holiday';
  s.logs[logKey('2026-08-05', 'd3_1100')] = { sid: 'm', st: 'C' };
  const inst = instancesBetween(s, '2026-08-01', '2026-08-31');
  assert.equal(inst.find((i) => i.date === '2026-08-10' && i.slotId === 'd1_0900').status, 'H');
  assert.equal(inst.find((i) => i.date === '2026-08-05').status, 'C');
  const st = computeStats(s);
  assert.deepEqual([st.m.held, st.p.held], [0, 0]);
  assert.equal(upcomingCounts(s, '2026-08-01').m, 2); // Maths: Aug 3, 5, 10, 12 minus cancelled (5) and holiday (10)
});

test('extra classes appear on their date, log like normal ones, and ignore semester bounds', () => {
  const s = sample();
  s.extras.push({ id: 'x1', date: '2026-09-01', subjectId: 'p', start: '14:00', end: '15:00', type: 'lab', room: '' });
  const inst = instancesBetween(s, '2026-09-01', '2026-09-01');
  assert.equal(inst.length, 1);
  assert.equal(inst[0].extra, true);
  s.logs[logKey('2026-09-01', 'x1')] = { sid: 'p', st: 'A' };
  assert.deepEqual([computeStats(s).p.attended, computeStats(s).p.held], [1, 1]);
});

test('older backups without the new fields still import with safe defaults', () => {
  const old = makeBackup(sample());
  delete old.data.holidays; delete old.data.extras;
  for (const k of ['eligibleAt', 'lastBackup', 'backupSnooze']) delete old.data.settings[k];
  const r = validateBackup(old);
  assert.ok(r.ok, r.errors.join(';'));
  assert.deepEqual(r.state.holidays, {});
  assert.deepEqual(r.state.extras, []);
  assert.equal(r.state.settings.eligibleAt, null);
});

test('new fields round-trip and bad ones are rejected', () => {
  const s = sample();
  s.holidays['2026-08-10'] = 'Diwali'; s.settings.eligibleAt = 75;
  s.extras.push({ id: 'x1', date: '2026-08-04', subjectId: 'm', start: '14:00', end: '15:00', type: 'theory', room: '5' });
  s.logs[logKey('2026-08-04', 'x1')] = { sid: 'm', st: 'C' };
  const r = validateBackup(makeBackup(s));
  assert.ok(r.ok, r.errors.join(';'));
  assert.deepEqual(r.state, s);
  const bad = JSON.parse(JSON.stringify(makeBackup(s)));
  bad.data.settings.eligibleAt = 150;
  assert.ok(validateBackup(bad).errors.some((e) => /eligibility/.test(e)));
  const bad2 = JSON.parse(JSON.stringify(makeBackup(s)));
  bad2.data.extras[0].start = '16:00';
  assert.ok(validateBackup(bad2).errors.some((e) => /Extra class/.test(e)));
});

test('trendSeries: running percentage per logged date, opening as base, cancelled ignored', () => {
  const s = sample();
  s.opening.m = { attended: 8, held: 10, asOf: null };
  s.logs[logKey('2026-08-03', 'd1_0900')] = { sid: 'm', st: 'M' };
  s.logs[logKey('2026-08-05', 'd3_1100')] = { sid: 'm', st: 'C' };
  s.logs[logKey('2026-08-10', 'd1_0900')] = { sid: 'm', st: 'A' };
  const t = trendSeries(s, 'm');
  assert.deepEqual(t.map((p) => [p.date, p.att, p.held]), [['2026-08-03', 8, 11], ['2026-08-10', 9, 12]]);
  assert.equal(t[1].pct, 75);
});

test('crossingForecast: drop date, safe, recover date, unreachable (hand-worked)', () => {
  const s = sample(); // Maths: Mon 09:00 and Wed 11:00 each week; semester 3-16 Aug (4 Maths classes)
  s.opening.m = { attended: 15, held: 20, asOf: null }; // 75% exactly
  // missing every class: 15/21=71.4 -> drops at the first upcoming class
  assert.deepEqual(crossingForecast(s, 'm', '2026-08-03'), { kind: 'drop', date: '2026-08-03', count: 1 });
  s.opening.m = { attended: 18, held: 20, asOf: null }; // 90%: 18/21=85.7,18/22=81.8,18/23=78.3,18/24=75.0 (still >=75) -> safe
  assert.deepEqual(crossingForecast(s, 'm', '2026-08-03'), { kind: 'safe' });
  s.opening.m = { attended: 13, held: 20, asOf: null }; // 65%: attend all: 14/21=66.7,15/22=68.2,16/23=69.6,17/24=70.8 -> unreachable
  assert.deepEqual(crossingForecast(s, 'm', '2026-08-03'), { kind: 'unreachable' });
  s.opening.m = { attended: 14, held: 19, asOf: null }; // 73.7%: 15/20 = 75% after first class
  assert.deepEqual(crossingForecast(s, 'm', '2026-08-03'), { kind: 'recover', date: '2026-08-03', count: 1 });
  assert.equal(crossingForecast(s, 'p', '2026-08-03'), null); // nothing held
});

test('skipDayPlan: per-subject effect of skipping a whole day', () => {
  const s = sample();
  s.opening.m = { attended: 30, held: 40, asOf: null }; // 75%: skipping 1 -> 30/41 = 73.2 not ok
  s.opening.p = { attended: 38, held: 40, asOf: null }; // skipping 2 hours? one lab class -> 38/41 = 92.7 ok
  const plan = skipDayPlan(s, '2026-08-03'); // Monday: Maths 09:00 + Physics Lab 08:00
  const m = plan.items.find((i) => i.subjectId === 'm'), p = plan.items.find((i) => i.subjectId === 'p');
  assert.equal(m.ok, false); assert.ok(Math.abs(m.after - 73.1707) < 1e-3);
  assert.equal(p.ok, true);
  assert.equal(plan.allOk, false);
  s.holidays['2026-08-03'] = 'x';
  assert.equal(skipDayPlan(s, '2026-08-03').empty, true);
});

test('meets uses integer maths', () => {
  assert.equal(meets(30, 40, 75), true);
  assert.equal(meets(29, 40, 75), false);
  assert.equal(meets(0, 0, 75), false);
});

import { relocateClass, swapClasses, canRelocate } from '../js/model.js';
import { parsePastedGrid } from '../js/paste.js';
import { parseCell, isFreeText } from '../js/parse.js';

function withFree() {
  const s = sample();
  s.template = assignSlotIds([
    { subjectId: 'm', day: 1, start: '09:00', end: '10:00', type: 'theory', room: '101' },
    { subjectId: '', day: 1, start: '10:00', end: '11:00', type: 'free', room: '', label: 'LIB' },
    { subjectId: 'p', day: 1, start: '11:00', end: '12:00', type: 'lab', room: 'L2' },
  ]);
  return s;
}

test('free periods are never counted: hidden by default, shown only on request', () => {
  const s = withFree();
  assert.equal(instancesBetween(s, '2026-08-03', '2026-08-03').length, 2);
  const all = instancesBetween(s, '2026-08-03', '2026-08-03', { free: true });
  assert.deepEqual(all.map((i) => i.start + (i.free ? ' free' : '')), ['09:00', '10:00 free', '11:00']);
  assert.equal(all[1].label, 'LIB');
  assert.equal(upcomingCounts(s, '2026-08-03').m, 2);
  assert.equal(skipDayPlan(s, '2026-08-03').items.length, 2); // Maths + Physics only
});

test('free periods survive backup validation and round-trip', () => {
  const s = withFree();
  const r = validateBackup(makeBackup(s));
  assert.ok(r.ok, r.errors.join(';'));
  assert.deepEqual(r.state.template[1], { id: 'd1_1000', subjectId: '', day: 1, start: '10:00', end: '11:00', type: 'free', room: '', label: 'LIB' });
  const bad = JSON.parse(JSON.stringify(makeBackup(s)));
  bad.data.template[0].subjectId = 'nope';
  assert.ok(validateBackup(bad).errors.some((e) => /unknown subject/.test(e)));
});

test('LG, LIB, Free and Library cells become free periods', () => {
  for (const t of ['LG', 'lib', 'LIB.', 'Free', 'Free period', 'Library']) assert.equal(isFreeText(t), true, t);
  assert.equal(parseCell('LIB').type, 'free');
  assert.equal(isFreeText('Library Science'), false);
  assert.equal(isFreeText('LAB'), false);
  const r = parsePastedGrid('Day\t09:00-09:55\t09:55-10:50\nMonday\tMaths\tLIB\nTuesday\tLG\tPhysics');
  assert.deepEqual(r.rows.map((x) => [x.day, x.start, x.type]), [[1, '09:00', 'theory'], [1, '09:55', 'free'], [2, '09:00', 'free'], [2, '09:55', 'theory']]);
});

test('swap two classes for one day: originals cancelled, replacements at each other\'s times', () => {
  const s = withFree();
  const [a, b] = instancesBetween(s, '2026-08-03', '2026-08-03');
  assert.ok(canRelocate(a));
  const draft = JSON.parse(JSON.stringify(s));
  swapClasses(draft, a, b);
  assert.equal(draft.logs[logKey('2026-08-03', a.slotId)].st, 'C');
  assert.equal(draft.logs[logKey('2026-08-03', b.slotId)].st, 'C');
  const after = instancesBetween(draft, '2026-08-03', '2026-08-03').filter((i) => i.status === null);
  assert.deepEqual(after.map((i) => [i.start, i.end, i.subjectId, i.room]), [['09:00', '10:00', 'p', 'L2'], ['11:00', '12:00', 'm', '101']]);
  // the next week is untouched
  assert.equal(instancesBetween(draft, '2026-08-10', '2026-08-10').filter((i) => i.status === null).length, 2);
  // totals unchanged (cancelled counts as nothing, replacements are unmarked)
  assert.deepEqual(Object.values(computeStats(draft)).map((x) => x.held), [0, 0]);
});

test('move a class into a free period; moving a one-off just changes its time', () => {
  const s = withFree();
  const [m, free] = instancesBetween(s, '2026-08-03', '2026-08-03', { free: true });
  const d = JSON.parse(JSON.stringify(s));
  relocateClass(d, m, free.start, free.end);
  const day = instancesBetween(d, '2026-08-03', '2026-08-03').filter((i) => i.status === null);
  assert.deepEqual(day.map((i) => [i.start, i.subjectId, i.extra]), [['10:00', 'm', true], ['11:00', 'p', false]]);
  const moved = day[0];
  relocateClass(d, moved, '14:00', '15:00');
  assert.equal(d.extras.length, 1, 'one-off moved in place, not duplicated');
  assert.equal(d.extras[0].start, '14:00');
});

test('marked, holiday and cancelled classes cannot be swapped', () => {
  assert.equal(canRelocate({ status: 'A' }), false);
  assert.equal(canRelocate({ status: 'H' }), false);
  assert.equal(canRelocate({ status: 'C' }), false);
  assert.equal(canRelocate({ status: null, free: true }), false);
  assert.equal(canRelocate({ status: null }), true);
});

import { timeState, minutesBetween, inWords } from '../js/model.js';

test('timeState: over, now and later by date and clock', () => {
  assert.equal(timeState('2026-12-01', '09:00', '10:00', '2026-12-02', '08:00'), 'over');   // earlier day
  assert.equal(timeState('2026-12-03', '09:00', '10:00', '2026-12-02', '23:00'), 'later');  // later day
  assert.equal(timeState('2026-12-02', '09:00', '10:00', '2026-12-02', '08:59'), 'later');
  assert.equal(timeState('2026-12-02', '09:00', '10:00', '2026-12-02', '09:00'), 'now');    // starts now
  assert.equal(timeState('2026-12-02', '09:00', '10:00', '2026-12-02', '09:59'), 'now');
  assert.equal(timeState('2026-12-02', '09:00', '10:00', '2026-12-02', '10:00'), 'over');   // ended exactly now
});

test('minutesBetween and inWords', () => {
  assert.equal(minutesBetween('09:15', '10:50'), 95);
  assert.equal(inWords(95), 'in 1 h 35 min');
  assert.equal(inWords(60), 'in 1 h');
  assert.equal(inWords(20), 'in 20 min');
  assert.equal(inWords(0), 'now');
});

import { mergeSubjects } from '../js/model.js';

test('mergeSubjects moves slots, one-offs, marks and opening balance, keeps class types, and totals add up', () => {
  const s = sample(); // m = Maths, p = Physics Lab
  s.opening.m = { attended: 26, held: 47, asOf: '2026-08-02' };
  s.opening.p = { attended: 3, held: 4, asOf: '2026-08-01' };
  s.logs[logKey('2026-08-03', 'd1_0800')] = { sid: 'p', st: 'A' };
  s.extras.push({ id: 'x1', date: '2026-08-04', subjectId: 'p', start: '14:00', end: '15:00', type: 'lab', room: '' });
  const before = computeStats(s);
  const d = JSON.parse(JSON.stringify(s));
  assert.equal(mergeSubjects(d, 'p', 'm'), true);
  assert.deepEqual(d.subjects.map((x) => x.id), ['m']);
  assert.ok(d.template.every((t) => t.subjectId === 'm'));
  assert.equal(d.template.find((t) => t.start === '08:00').type, 'lab', 'lab stays a lab');
  assert.equal(d.extras[0].subjectId, 'm');
  assert.deepEqual(d.opening.m, { attended: 29, held: 51, asOf: '2026-08-02' });
  const after = computeStats(d).m;
  assert.equal(after.attended, before.m.attended + before.p.attended);
  assert.equal(after.held, before.m.held + before.p.held);
  assert.ok(validateBackup(makeBackup(d)).ok);
  assert.equal(mergeSubjects(d, 'm', 'm'), false);
  assert.equal(mergeSubjects(d, 'zz', 'm'), false);
});

test('classes covered by an opening balance show as already marked (R) and never count twice', () => {
  const s = sample(); // semester 3-16 Aug; Maths Mon 09:00 + Wed 11:00, Physics Lab Mon 08:00
  s.opening.m = { attended: 10, held: 12, asOf: '2026-08-05' };
  const inst = instancesBetween(s, '2026-08-03', '2026-08-12');
  const st = (date, sid) => inst.filter((i) => i.date === date && i.subjectId === sid).map((i) => i.status);
  assert.deepEqual(st('2026-08-03', 'm'), ['R']);
  assert.deepEqual(st('2026-08-05', 'm'), ['R'], 'the as-of day itself is covered');
  assert.deepEqual(st('2026-08-10', 'm'), [null], 'after the as-of date it is open again');
  assert.deepEqual(st('2026-08-03', 'p'), [null], 'subjects without an opening balance are untouched');
  // a real mark on a covered day still wins (it is shown as what it is)
  s.logs[logKey('2026-08-03', 'd1_0900')] = { sid: 'm', st: 'A' };
  assert.equal(instancesBetween(s, '2026-08-03', '2026-08-03').find((i) => i.subjectId === 'm').status, 'A');
  // totals are the opening balance plus real marks only
  assert.deepEqual([computeStats(s).m.attended, computeStats(s).m.held], [11, 13]);
  assert.equal(upcomingCounts(s, '2026-08-03').m, 2, 'only the unmarked classes after the as-of date are upcoming');
  assert.ok(!canRelocate({ status: 'R' }), 'already-marked classes cannot be swapped');
});

import { checkExam, upcomingExams, daysUntil, studyDaysBefore, revisionPick, planStreak } from '../js/model.js';

function withExams() {
  const s = sample();
  s.exams = [
    { id: 'e1', kind: 'ia', series: 'IA 2', title: 'Maths', code: '1BMATM101', subjectId: 'm', date: '2026-12-19', start: '09:30', end: '10:30', readiness: 1 },
    { id: 'e2', kind: 'ia', series: 'IA 2', title: 'Chemistry', code: '1BCHEM102', subjectId: '', date: '2026-12-22', start: '09:30', end: '10:30', readiness: 4 },
    { id: 'e3', kind: 'lab', series: 'Lab internal', title: 'Chem lab', code: '', subjectId: '', date: '2026-12-29', start: '', end: '', readiness: 0 },
  ];
  return s;
}

test('exams: validation, round-trip, and old backups without exams still import', () => {
  const s = withExams();
  const r = validateBackup(makeBackup(s));
  assert.ok(r.ok, r.errors.join(';'));
  assert.deepEqual(r.state.exams, s.exams);
  assert.equal(checkExam({ ...s.exams[0], date: '2026-13-01' }), 'bad date');
  assert.equal(checkExam({ ...s.exams[0], kind: 'quiz' }), 'kind must be ia, lab, endsem or other');
  assert.equal(checkExam({ ...s.exams[0], start: '11:00', end: '10:00' }), 'start must be before end');
  assert.equal(checkExam({ ...s.exams[0], subjectId: 'zz' }, new Set(['m'])), 'refers to an unknown subject');
  const old = makeBackup(sample()); delete old.data.exams; delete old.data.plans;
  const r2 = validateBackup(old);
  assert.ok(r2.ok); assert.deepEqual(r2.state.exams, []); assert.deepEqual(r2.state.plans, {});
});

test('upcoming exams: sorted, today counts until it ends', () => {
  const s = withExams();
  assert.deepEqual(upcomingExams(s, '2026-12-03').map((e) => e.id), ['e1', 'e2', 'e3']);
  assert.deepEqual(upcomingExams(s, '2026-12-19', '10:00').map((e) => e.id), ['e1', 'e2', 'e3']);
  assert.deepEqual(upcomingExams(s, '2026-12-19', '10:30').map((e) => e.id), ['e2', 'e3']);
  assert.deepEqual(upcomingExams(s, '2026-12-30').map((e) => e.id), []);
  assert.equal(daysUntil('2026-12-19', '2026-12-03'), 16);
});

test('study days before an exam skip other exam days', () => {
  const s = withExams();
  assert.equal(studyDaysBefore(s, '2026-12-03', '2026-12-19'), 16);   // 3rd..18th
  assert.equal(studyDaysBefore(s, '2026-12-18', '2026-12-22'), 3);    // 18, 20, 21 (19 is an exam day)
  assert.equal(studyDaysBefore(s, '2026-12-22', '2026-12-22'), 0);
});

test('revision pick favours low readiness and little time', () => {
  const s = withExams();
  // Maths: (5-1)/(16+1)=0.235 ; Chem: (5-4)/(18+1)=0.053 ; lab: (5-0)/(24+1)=0.2
  assert.equal(revisionPick(s, '2026-12-03').id, 'e1');
  s.exams[0].readiness = 4; // Maths ready -> lab (0.2) beats Maths (0.059)
  assert.equal(revisionPick(s, '2026-12-03').id, 'e3');
});

test('plan streak counts consecutive done days ending today or yesterday', () => {
  const s = sample();
  s.plans = { '2026-12-01': { done: true }, '2026-12-02': { done: true }, '2026-12-03': { done: false } };
  assert.equal(planStreak(s, '2026-12-03'), 2);
  s.plans['2026-12-03'].done = true;
  assert.equal(planStreak(s, '2026-12-03'), 3);
  assert.equal(planStreak(s, '2026-12-06'), 0);
});

import { replaceClass, undoChange, hideReplaced } from '../js/model.js';

test('moved, swapped and replaced classes remember where they came from; originals are hidden; undo restores', () => {
  const s = withFree(); // Mon 3 Aug: Maths 09:00, free 10:00, Physics Lab 11:00
  const day = (st) => hideReplaced(instancesBetween(st, '2026-08-03', '2026-08-03'), st).map((i) => `${i.start} ${i.subjectId}${i.origin ? ' ' + i.origin.kind + '<-' + i.origin.start : ''}`);
  // swap
  let d = JSON.parse(JSON.stringify(s));
  const [a, b] = instancesBetween(d, '2026-08-03', '2026-08-03');
  swapClasses(d, a, b);
  assert.deepEqual(day(d), ['09:00 p swap<-11:00', '11:00 m swap<-09:00'], 'only the swapped classes show, each labelled');
  assert.equal(d.extras[0].origin.withSid, 'p');
  const id = d.extras.find((e) => e.subjectId === 'm').id;
  assert.equal(undoChange(d, id), true);
  assert.deepEqual(day(d), ['09:00 m', '11:00 p'], 'undoing a swap restores both classes, so nothing clashes');
  assert.equal(d.extras.length, 0);
  // replace
  d = JSON.parse(JSON.stringify(s));
  replaceClass(d, instancesBetween(d, '2026-08-03', '2026-08-03')[0], 'p');
  assert.deepEqual(day(d), ['09:00 p replace<-09:00', '11:00 p']);
  assert.equal(d.extras[0].origin.withSid, 'm');
  // round-trip through a backup keeps origin
  const r = validateBackup(makeBackup(d));
  assert.ok(r.ok, r.errors.join(';'));
  assert.deepEqual(r.state.extras[0].origin, d.extras[0].origin);
  // a plain "No class" (no replacement) stays visible
  d = JSON.parse(JSON.stringify(s));
  d.logs[logKey('2026-08-03', 'd1_0900')] = { sid: 'm', st: 'C' };
  assert.equal(day(d).length, 2);
});

test('backups are stamped version 2; version 1 files still import', () => {
  const b = makeBackup(sample());
  assert.equal(b.version, 2);
  assert.ok(validateBackup(b).ok);
  assert.ok(validateBackup({ ...b, version: 1 }).ok, 'older files still load');
  assert.match(validateBackup({ ...b, version: 3 }).errors[0], /Update the app/);
});

import { normalizePlan, studySuggestions } from '../js/model.js';

test('study to-do: old single plans become one task; tasks are cleaned and capped', () => {
  assert.deepEqual(normalizePlan({ when: '19:00', where: 'Library', what: 'Revise Maths', done: true }),
    { tasks: [{ id: 't0', text: 'Revise Maths', sid: '', mins: 25, done: true }] });
  const p = normalizePlan({ tasks: [{ id: 'a', text: '  Do   problems ', sid: 'm', mins: 45 }, { id: 'b', text: '', mins: 25 }, { id: 'c', text: 'x', sid: 'nope', mins: 7 }] }, new Set(['m']));
  assert.deepEqual(p.tasks.map((t) => [t.text, t.sid, t.mins, t.done]), [['Do problems', 'm', 45, false], ['x', '', 25, false]]);
  assert.equal(normalizePlan({ tasks: Array.from({ length: 20 }, (_, i) => ({ text: `t${i}` })) }).tasks.length, 8);
});

test('streak counts a day once any task on it is done', () => {
  const s = sample();
  s.plans = {
    '2026-12-01': { tasks: [{ id: 'a', text: 'x', done: true }, { id: 'b', text: 'y', done: false }] },
    '2026-12-02': { tasks: [{ id: 'a', text: 'x', done: true }] },
    '2026-12-03': { tasks: [{ id: 'a', text: 'x', done: false }] },
  };
  assert.equal(planStreak(s, '2026-12-03'), 2);
  s.plans['2026-12-03'].tasks[0].done = true;
  assert.equal(planStreak(s, '2026-12-03'), 3);
});

test('task plans round-trip through backups', () => {
  const s = withExams();
  s.plans = { '2026-12-03': { tasks: [{ id: 'a', text: 'Test yourself on Maths', sid: 'm', mins: 25, done: false }] } };
  const r = validateBackup(makeBackup(s));
  assert.ok(r.ok, r.errors.join(';'));
  assert.deepEqual(r.state.plans, s.plans);
});

test('suggestions: up to 3, different subjects, most-needed first, lab gets a lab task', () => {
  const s = withExams(); // Maths (ready 1, 16 days), Chem (ready 4, 18 days), Chem lab (ready 0, 24 days)
  const sug = studySuggestions(s, '2026-12-03', '08:00', (id) => id);
  assert.equal(sug.length, 3);
  assert.match(sug[0].text, /Maths/);
  assert.equal(sug[0].sid, 'm');
  assert.match(sug[1].text, /Chem lab procedure/);
  assert.match(sug[2].text, /Chemistry/);
  assert.ok(sug.every((x) => [15, 25, 45].includes(x.mins)));
  assert.notEqual(studySuggestions(s, '2026-12-04')[0].text, sug[0].text, 'rotates day to day');
  assert.deepEqual(studySuggestions(sample(), '2026-12-03'), []);
});
