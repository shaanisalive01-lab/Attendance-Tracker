import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExamLines, detectExamKind } from '../js/examparse.js';

const TODAY = '2026-12-17';
const subjects = [{ id: 'm', name: '1BMATM101' }, { id: 'p', name: 'PLC' }];
const parse = (lines, extra = {}) => parseExamLines(lines, { today: TODAY, subjects, ...extra });

test('reads a timetable row with numeric date, course code, name and time range', () => {
  const { rows } = parse(['19/12/2026 Saturday 1BMATM101 Mathematics 09:30 AM to 10:30 AM']);

  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].date, rows[0].start, rows[0].end, rows[0].code], ['2026-12-19', '09:30', '10:30', '1BMATM101']);
  assert.equal(rows[0].title, 'Mathematics');
  assert.equal(rows[0].subjectId, 'm');
  assert.equal(rows[0].low, false);
});

test('leaves the subject empty when nothing matches, so the review screen asks', () => {
  const { rows } = parse(['21-12-2026 Monday 1BENGL106 Communication Skills 9:30 am - 10:30 am']);

  assert.equal(rows[0].subjectId, '');
  assert.equal(rows[0].title, 'Communication Skills');
});

test('reads month names, with and without ordinals and commas', () => {
  const { rows } = parse(['22 Dec 2026 Tuesday 1BCHEM102 Applied Chemistry 12:30 PM - 1:30 PM', 'Dec 23, 2026 Wednesday 1BESC104C Electronics 9:30 AM - 10:30 AM', '24th December 2026 1BAIA103 AI 12:30 PM - 1:30 PM']);

  assert.deepEqual(rows.map((r) => r.date), ['2026-12-22', '2026-12-23', '2026-12-24']);
  assert.deepEqual([rows[0].start, rows[0].end], ['12:30', '13:30']);
});

test('joins a time that wraps onto the next line', () => {
  const { rows } = parse(['22/12/2026 Tuesday 1BCHEM102 Applied Chemistry', '9:30 AM - 10:30 AM']);

  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].start, rows[0].end], ['09:30', '10:30']);
});

test('guesses a missing year from today and says so', () => {
  const { rows } = parse(['Sat 19 Dec 1BMATM101 Maths 2:00 PM - 5:00 PM', '04 Jan 1BPLC105E C Programming 2:00 PM - 5:00 PM']);

  assert.deepEqual(rows.map((r) => r.date), ['2026-12-19', '2027-01-04']);
  assert.ok(rows.every((r) => r.low && r.flags.some((f) => /year/i.test(f))));
});

test('keeps a start time on its own and flags the missing end', () => {
  const { rows } = parse(['19/12/2026 1BMATM101 Maths 9:30 AM']);

  assert.equal(rows[0].start, '09:30');
  assert.equal(rows[0].end, '');
  assert.ok(rows[0].low);
});

test('flags a row with no time at all', () => {
  const { rows } = parse(['29/12/2026 Chemistry lab internal']);

  assert.equal(rows[0].start, '');
  assert.ok(rows[0].flags.some((f) => /time/i.test(f)));
});

test('fixes common OCR slips in course codes', () => {
  const { rows } = parse(['19/12/2026 IBMATMI01 Maths 09:30 AM - 10:30 AM']);

  assert.equal(rows[0].code, '1BMATM101');
  assert.equal(rows[0].subjectId, 'm');
});

test('ignores headings, impossible dates and repeated rows', () => {
  const { rows } = parse(['Date Day Course Code Course Name Time', '45/13/2026 Nonsense 1BMATM101 Maths 9:30 AM - 10:30 AM', '19/12/2026 1BMATM101 Maths 9:30 AM - 10:30 AM', '19/12/2026 1BMATM101 Maths 9:30 AM - 10:30 AM', 'Page 1 of 1']);

  assert.equal(rows.length, 1);
});

test('a dotted date is not mistaken for a time', () => {
  const { rows } = parse(['19.12.2026 1BMATM101 Maths 9:30 AM - 10:30 AM']);

  assert.deepEqual([rows[0].date, rows[0].start, rows[0].end], ['2026-12-19', '09:30', '10:30']);
});

test('detects the kind and series from the heading', () => {
  assert.deepEqual(detectExamKind(['VTU Internal Assessment IA-2 Time Table']), { kind: 'ia', series: 'IA 2' });
  assert.deepEqual(detectExamKind(['End Semester Examination January 2027']), { kind: 'endsem', series: 'End sems' });
  assert.deepEqual(detectExamKind(['Laboratory practical examination schedule']), { kind: 'lab', series: 'Lab internals' });
  assert.deepEqual(detectExamKind(['Class test schedule']), { kind: 'other', series: 'Exams' });
});
