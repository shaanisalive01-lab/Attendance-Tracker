import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDelimited, parsePastedGrid } from '../js/paste.js';

const TSV = [
  ['Day', '09:00-09:55', '09:55-10:50', '11:00-11:55', '12:40-13:35', '13:35-14:30', '14:30-15:25'].join('\t'),
  ['Monday', '1BCHEM102', 'ETC', '1BICO107', 'ESCI', 'Forum / Club Activities [3]', ''].join('\t'),
  ['Tuesday', 'ETC', '1BCHEM102', '1BMATM101', 'LG', 'Chem Lab (B011) [2]', ''].join('\t'),
  ['Wednesday', 'IBENGL106', 'PLC', 'LG', 'ESCI', '1BMATM101', 'PLC Lab [2]'].join('\t'),
  ['Saturday', '', '', '', '', '', ''].join('\t'),
].join('\n');

test('reader handles tabs, quotes with line breaks, CRLF, and escaped quotes', () => {
  assert.deepEqual(parseDelimited('a\tb\r\nc\td'), [['a', 'b'], ['c', 'd']]);
  assert.deepEqual(parseDelimited('"09.00 AM\nto\n09.55 AM"\tx'), [['09.00 AM\nto\n09.55 AM', 'x']]);
  assert.deepEqual(parseDelimited('a,"b ""q"" c"'), [['a', 'b "q" c']]);
  assert.deepEqual(parseDelimited('a;b'), [['a', 'b']]);
});

test('days down the side: reads every class, spans, labs, rooms, tidies codes, ignores blank days', () => {
  const r = parsePastedGrid(TSV);
  assert.deepEqual(r.errors, []);
  const at = (day, start) => r.rows.find((x) => x.day === day && x.start === start);
  assert.equal(at(1, '09:00').subject, '1BCHEM102');
  assert.equal(at(1, '09:00').end, '09:55');
  assert.deepEqual([at(1, '13:35').subject, at(1, '13:35').end], ['Forum / Club Activities', '15:25']); // [3] but only 2 columns remain
  assert.ok(r.warnings.some((w) => /spans 3 periods but only 2/.test(w)));
  assert.deepEqual([at(2, '13:35').subject, at(2, '13:35').type, at(2, '13:35').room, at(2, '13:35').end], ['Chem Lab', 'lab', 'B011', '15:25']);
  assert.equal(at(3, '09:00').subject, '1BENGL106', 'IBENGL106 tidied');
  assert.equal(at(3, '14:30').type, 'lab');
  assert.equal(r.rows.filter((x) => x.day === 6).length, 0);
  assert.equal(r.rows.length, 5 + 5 + 6);
});

test('stacked header cells copied from Word/Excel with line breaks work', () => {
  const t = '"Day"\t"09.00 AM\nto\n09.55 AM"\t"09.55 AM\nto\n10.50 AM"\nMon\tMaths\tPhysics';
  const r = parsePastedGrid(t);
  assert.deepEqual(r.rows.map((x) => [x.day, x.start, x.end, x.subject]), [[1, '09:00', '09:55', 'Maths'], [1, '09:55', '10:50', 'Physics']]);
});

test('days across the top, times down the side', () => {
  const t = ['Time\tMon\tTue', '09:00-10:00\tMaths\tCN', '10:00-11:00\tPhysics Lab [2]\t'].join('\n');
  const r = parsePastedGrid(t);
  const lab = r.rows.find((x) => x.subject === 'Physics Lab');
  assert.deepEqual([lab.day, lab.start, lab.end, lab.type], [1, '10:00', '11:00', 'lab']);
  assert.ok(r.warnings.some((w) => /spans 2 periods but only 1/.test(w)));
  assert.equal(r.rows.find((x) => x.subject === 'CN').day, 2);
});

test('break columns and unreadable headers are skipped with a warning, never guessed', () => {
  const t = ['Day\t09:00-09:55\tTea Break\t11:00-11:55', 'Mon\tMaths\tx\tCN'].join('\n');
  const r = parsePastedGrid(t);
  assert.deepEqual(r.rows.map((x) => x.subject), ['Maths', 'CN']);
  assert.ok(r.warnings.some((w) => /Tea Break/.test(w)));
});

test('bad pastes give a clear error', () => {
  assert.match(parsePastedGrid('hello').errors[0], /Paste the whole table/);
  assert.match(parsePastedGrid('a\tb\nc\td').errors[0], /No classes found/);
  assert.equal(parsePastedGrid('').rows.length, 0);
});

test('CSV text (what Excel saves) works too', () => {
  const r = parsePastedGrid('Day,09:00-09:55,09:55-10:50\nMonday,Maths,"Physics Lab (L2)"\n');
  assert.deepEqual(r.rows.map((x) => [x.subject, x.type, x.room]), [['Maths', 'theory', ''], ['Physics Lab', 'lab', 'L2']]);
});
