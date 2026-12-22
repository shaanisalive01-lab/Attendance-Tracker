import test from 'node:test';
import assert from 'node:assert/strict';
import { GRADES, gradePointFromMarks, sgpa, totalCredits, cgpa, percentFromCgpa } from '../js/gpa.js';

test('the grade scale runs from O at 10 down to F at 0', () => {
  assert.deepEqual(GRADES[0], ['O', 10]);
  assert.deepEqual(GRADES.at(-1), ['F', 0]);
});

test('marks convert to grade points on the usual 10-point scale', () => {
  assert.equal(gradePointFromMarks(95), 10);
  assert.equal(gradePointFromMarks(90), 10);
  assert.equal(gradePointFromMarks(85), 9);
  assert.equal(gradePointFromMarks(72), 8);
  assert.equal(gradePointFromMarks(65), 7);
  assert.equal(gradePointFromMarks(56), 6);
  assert.equal(gradePointFromMarks(52), 5);
  assert.equal(gradePointFromMarks(41), 4);
  assert.equal(gradePointFromMarks(39), 0);
});

test('sgpa is credit-weighted', () => {
  const rows = [{ credits: 4, gp: 9 }, { credits: 3, gp: 8 }, { credits: 1, gp: 10 }];

  assert.equal(totalCredits(rows), 8);
  assert.equal(sgpa(rows), (4 * 9 + 3 * 8 + 1 * 10) / 8);
});

test('sgpa is null with no credits', () => {
  assert.equal(sgpa([]), null);
  assert.equal(sgpa([{ credits: 0, gp: 9 }]), null);
});

test('cgpa weights every subject of every semester by its credits', () => {
  const sems = [{ rows: [{ credits: 4, gp: 10 }] }, { rows: [{ credits: 2, gp: 7 }, { credits: 4, gp: 8 }] }];

  assert.equal(cgpa(sems), (40 + 14 + 32) / 10);
  assert.equal(cgpa([]), null);
});

test('percentage from cgpa uses (cgpa - 0.75) x 10 and never goes below 0', () => {
  assert.equal(percentFromCgpa(8.75), 80);
  assert.equal(percentFromCgpa(0.5), 0);
});
