import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, validateBackup, makeBackup, targetFor, PALETTE, colorFor, newSemesterState, crossingForecast, skipDayPlan } from '../js/model.js';

const base = () => {
  const s = emptyState();
  s.subjects = [{ id: 'a', name: 'Maths' }, { id: 'b', name: 'Chem lab', color: 'coral' }, { id: 'c', name: 'ETC' }];
  return s;
};
const roundTrip = (s) => validateBackup(JSON.parse(JSON.stringify(makeBackup(s))));

test('a subject uses its own target and falls back to the default', () => {
  const s = base(); s.targets = { b: 85 };

  assert.equal(targetFor(s, 'b'), 85);
  assert.equal(targetFor(s, 'a'), 75);
  assert.equal(targetFor(s, 'missing'), 75);
});

test('targets and colours survive a backup', () => {
  const s = base(); s.targets = { a: 80, b: 90 };

  const r = roundTrip(s);

  assert.equal(r.ok, true, r.errors?.join());
  assert.deepEqual(r.state.targets, { a: 80, b: 90 });
  assert.equal(r.state.subjects[1].color, 'coral');
});

test('targets for unknown subjects are dropped and bad values are refused', () => {
  const s = base(); s.targets = { a: 80, ghost: 70 };
  assert.deepEqual(roundTrip(s).state.targets, { a: 80 });

  s.targets = { a: 150 };
  assert.equal(roundTrip(s).ok, false);
  s.targets = { a: 'high' };
  assert.equal(roundTrip(s).ok, false);
});

test('an unknown colour is dropped, a known one is kept', () => {
  const s = base(); s.subjects[0].color = 'plaid'; s.subjects[1].color = 'mint';

  const r = roundTrip(s);

  assert.equal(r.state.subjects[0].color, undefined);
  assert.equal(r.state.subjects[1].color, 'mint');
});

test('colorFor uses the chosen colour, else a stable one from the palette', () => {
  const s = base();

  assert.equal(colorFor(s, 'b'), 'coral');
  assert.ok(PALETTE.includes(colorFor(s, 'a')));
  assert.equal(colorFor(s, 'a'), colorFor(s, 'a'));
  assert.notEqual(colorFor(s, 'a'), colorFor(s, 'c'));
});

test('an old backup with no targets or grades still opens', () => {
  const old = makeBackup(base());
  delete old.data.targets; delete old.data.grades;

  const r = validateBackup(JSON.parse(JSON.stringify(old)));

  assert.equal(r.ok, true);
  assert.deepEqual(r.state.targets, {});
  assert.deepEqual(r.state.grades, []);
});

test('grades survive a backup and malformed ones are refused', () => {
  const s = base(); s.grades = [{ id: 'g1', name: 'Sem 1', rows: [{ subject: 'Maths', credits: 4, gp: 9 }] }];
  assert.deepEqual(roundTrip(s).state.grades, s.grades);

  s.grades = [{ id: 'g1', name: 'Sem 1', rows: [{ subject: 'Maths', credits: -1, gp: 9 }] }];
  assert.equal(roundTrip(s).ok, false);
  s.grades = [{ id: 'g1', name: 'Sem 1', rows: [{ subject: 'Maths', credits: 4, gp: 11 }] }];
  assert.equal(roundTrip(s).ok, false);
});

test('a new semester clears targets but keeps grades for the CGPA', () => {
  const s = base(); s.targets = { a: 80 }; s.grades = [{ id: 'g1', name: 'Sem 1', rows: [{ subject: 'Maths', credits: 4, gp: 9 }] }];

  const n = newSemesterState(s);

  assert.deepEqual(n.targets, {});
  assert.equal(n.grades.length, 1);
});

test('forecast and the day-off plan judge each subject against its own target', () => {
  const s = base(); s.settings.semStart = '2026-09-21'; s.settings.semEnd = '2027-01-01';
  s.opening = { a: { attended: 8, held: 10, asOf: '2026-09-20' } };
  s.template = [{ id: 'd1', subjectId: 'a', day: 1, start: '09:00', end: '09:55', type: 'theory', room: '' }];

  const lenient = crossingForecast(s, 'a', '2026-10-01');
  s.targets = { a: 95 };
  const strict = crossingForecast(s, 'a', '2026-10-01');

  assert.notDeepEqual(lenient, strict);
  assert.equal(typeof skipDayPlan(s, '2026-10-05'), 'object');
});
