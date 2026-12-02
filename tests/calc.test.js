import test from 'node:test';
import assert from 'node:assert/strict';
import { percent, skipAllowance, recovery, statusOf, projectMiss, projectAttend, projectSemesterEnd, semesterSkipBudget } from '../js/calc.js';

// Hand-worked examples (threshold 75 unless stated).
test('percent', () => {
  assert.equal(percent(30, 40), 75);
  assert.equal(percent(0, 0), null);
});

test('skipAllowance: hand-worked', () => {
  // 32/40: floor(32*100/75 - 40) = floor(2.667) = 2 ; 32/42=76.2% ok, 32/43=74.4% not
  assert.equal(skipAllowance(32, 40, 75), 2);
  assert.ok(32 * 100 >= 75 * 42 && 32 * 100 < 75 * 43);
  // exactly on threshold -> 0
  assert.equal(skipAllowance(30, 40, 75), 0);
  // 45/50 @ 75: floor(60-50)=10 ; 45/60=75% exactly allowed
  assert.equal(skipAllowance(45, 50, 75), 10);
  // 17/20 @ 85: floor(20-20)=0 (85% exactly)
  assert.equal(skipAllowance(17, 20, 85), 0);
  // 18/20 @ 65: floor(27.69-20)=7 ; 18/27=66.7 ok, 18/28=64.3 no
  assert.equal(skipAllowance(18, 20, 65), 7);
});
test('skipAllowance: below threshold clamps to 0, held=0 is 0', () => {
  assert.equal(skipAllowance(10, 20, 75), 0);
  assert.equal(skipAllowance(0, 0, 75), 0);
});

test('recovery: hand-worked', () => {
  // 20/30 @ 75: (2250-2000)/25 = 10 ; 30/40 = 75%
  assert.equal(recovery(20, 30, 75), 10);
  // 1/2 @ 85: (170-100)/15 = 4.67 -> 5 ; 6/7=85.7 ok ; 5/6=83.3 not
  assert.equal(recovery(1, 2, 85), 5);
  // 0/4 @ 65: 260/35=7.43 -> 8 ; 8/12=66.7 ok, 7/11=63.6 not
  assert.equal(recovery(0, 4, 65), 8);
});
test('recovery: already ok or held=0 is 0', () => {
  assert.equal(recovery(30, 40, 75), 0);
  assert.equal(recovery(0, 0, 75), 0);
});

test('skip/recovery are consistent with the percentage they promise (exhaustive)', () => {
  for (const thr of [65, 75, 85]) for (let held = 1; held <= 60; held++) for (let att = 0; att <= held; att++) {
    const k = skipAllowance(att, held, thr);
    if (att * 100 >= thr * held) {
      assert.ok(att * 100 >= thr * (held + k), `skip ok ${att}/${held}@${thr}`);
      assert.ok(att * 100 < thr * (held + k + 1), `skip max ${att}/${held}@${thr}`);
      assert.equal(recovery(att, held, thr), 0);
    } else {
      assert.equal(k, 0);
      const r = recovery(att, held, thr);
      assert.ok((att + r) * 100 >= thr * (held + r), `recovery ok ${att}/${held}@${thr}`);
      assert.ok(r === 1 || (att + r - 1) * 100 < thr * (held + r - 1), `recovery min ${att}/${held}@${thr}`);
    }
  }
});

test('statusOf bands', () => {
  assert.equal(statusOf(0, 0, 75), 'none');
  assert.equal(statusOf(29, 40, 75), 'red');   // 72.5
  assert.equal(statusOf(30, 40, 75), 'amber'); // exactly 75
  assert.equal(statusOf(31, 40, 75), 'amber'); // 77.5
  assert.equal(statusOf(32, 40, 75), 'green'); // 80 = 75+5
  assert.equal(statusOf(39, 40, 85), 'green');
});

test('projectMiss', () => {
  const p = projectMiss(30, 40, 2); // 30/42 = 71.43 ; delta -3.57
  assert.ok(Math.abs(p.pct - 71.4286) < 1e-3);
  assert.ok(Math.abs(p.delta + 3.5714) < 1e-3);
  assert.equal(projectMiss(0, 0, 1).pct, 0);
  assert.equal(projectMiss(0, 0, 1).delta, null);
});
test('projectAttend', () => {
  const p = projectAttend(30, 40, 1); // 31/41 = 75.61
  assert.ok(Math.abs(p.pct - 75.6098) < 1e-3);
});

test('projectSemesterEnd', () => {
  // 30/40, 20 left, miss 5, attend 15 -> 45/60 = 75
  const p = projectSemesterEnd(30, 40, 20, 5);
  assert.equal(p.pct, 75);
  assert.equal(p.delta, 0);
  // clamped to remaining
  const c = projectSemesterEnd(30, 40, 20, 99);
  assert.equal(c.missed, 20);
  assert.equal(c.clamped, true);
  assert.equal(c.pct, 50);
  assert.equal(projectSemesterEnd(0, 0, 0, 1).pct, null);
});
test('semesterSkipBudget', () => {
  assert.equal(semesterSkipBudget(30, 40, 20, 75), 5);   // from the example above
  assert.equal(semesterSkipBudget(10, 40, 20, 75), 0);   // cannot recover
  assert.equal(semesterSkipBudget(0, 0, 0, 75), 0);
});
