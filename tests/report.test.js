import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAttendanceReport, reportDate, guessSubject } from '../js/report.js';

// Layout of a "Course Wise Summary" table as it comes out of a PDF: wrapped course names above/below the code line,
// a course without a code, and a Total row. (Made-up numbers; no personal data.)
function summary() {
  const W = [];
  const put = (text, x, y) => text.split(' ').forEach((t, i, a) => W.push({ text: t, x0: x + i * 40, x1: x + i * 40 + Math.max(10, t.length * 6), y0: y - 5, y1: y + 5, conf: 100 }));
  put('2026-27 - Odd (Active)', 300, 48); put('31-08-2026 to 02-12-2026', 420, 48);
  put('Code', 31, 255); put('Course Name', 103, 255); put('Total', 267, 255); put('Present', 328, 255); put('Absent', 402, 255); put('Present %', 462, 255);
  const row = (y, code, nameLines, t, p, a, pct) => { put(code, 31, y); nameLines.forEach((n, i) => put(n, 103, y - 6 + i * 12)); put(String(t), 278, y); put(String(p), 350, y); put(String(a), 427, y); put(`${pct} %`, 472, y); };
  row(279, '1BAIA103', ['Introduction to AI and', 'Applications'], 30, 24, 6, '80.00');
  row(319, '1BCHEM102', ['Applied Chemistry for', 'Advanced Metal Protection'], 40, 32, 8, '80.00');
  row(354, '1BENG106', ['Communication Skills'], 6, 6, 0, '100.00');
  row(446, '1BMATM101', ['Differential Calculus and', 'Linear Algebra'], 50, 30, 20, '60.00');
  // a course with no code: the name sits in the code column too
  put('INtroduction to', 31, 497); put('Mechanical', 31, 509); put('Engieering', 31, 521);
  put('INtroduction to Mechanical', 103, 503); put('Engieering', 103, 515);
  put('2', 283, 509); put('2', 355, 509); put('0', 427, 509); put('100.00 %', 466, 509);
  put('Total', 195, 538); put('128', 273, 538); put('94', 345, 538); put('34', 422, 538); put('73.44 %', 471, 538);
  return W;
}

test('reads every course row with code, name, held and attended', () => {
  const r = parseAttendanceReport(summary());
  assert.deepEqual(r.warnings, []);
  assert.equal(r.asOf, '2026-12-02');
  assert.deepEqual(r.rows.map((x) => [x.code, x.held, x.attended, x.ok]), [
    ['1BAIA103', 30, 24, true], ['1BCHEM102', 40, 32, true], ['1BENG106', 6, 6, true], ['1BMATM101', 50, 30, true], ['', 2, 2, true],
  ]);
  assert.match(r.rows[1].name, /^Applied Chemistry for Advanced Metal Protection/);
  assert.match(r.rows[4].name, /Mechanical/);
  assert.equal(r.rows.some((x) => /total/i.test(x.name)), false, 'Total row is not a course');
});

test('rows that do not add up are flagged, not silently trusted', () => {
  const W = summary();
  W.find((w) => w.text === '24' && w.x0 === 350).text = '27'; // attended now disagrees with 80.00 % and absent 6
  const row = parseAttendanceReport(W).rows[0];
  assert.equal(row.ok, false);
  assert.ok(row.flags.some((f) => /percentage/.test(f)) && row.flags.some((f) => /absent/.test(f)));
});

test('no recognisable table gives a clear message', () => {
  const r = parseAttendanceReport([{ text: 'Hello', x0: 0, x1: 30, y0: 0, y1: 10 }]);
  assert.equal(r.rows.length, 0);
  assert.match(r.warnings[0], /Total\/Held/);
});

test('reportDate prefers the end of the period, then the printed date', () => {
  assert.equal(reportDate('2026-27 - Odd 31-08-2026 to 02-12-2026 Student'), '2026-12-02');
  assert.equal(reportDate('Printed on : 05-11-2026 08:51 PM'), '2026-11-05');
  assert.equal(reportDate('nothing here'), null);
});

test('guessSubject: exact code, near code, never a wild guess', () => {
  const subs = [{ id: 'a', name: '1BCHEM102' }, { id: 'b', name: '1BENGL106' }, { id: 'c', name: 'ETC' }, { id: 'd', name: 'PLC' }];
  assert.deepEqual(guessSubject({ code: '1BCHEM102', name: '' }, subs), { id: 'a', how: 'same code' });
  assert.deepEqual(guessSubject({ code: '1BENG106', name: '' }, subs), { id: 'b', how: 'similar code' });
  assert.equal(guessSubject({ code: '1BAIA103', name: 'Introduction to AI' }, subs), null);
  assert.equal(guessSubject({ code: '', name: 'Mechanical' }, subs), null);
});
