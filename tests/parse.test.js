import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTimetable, wordsFromText, parseCell, toHHMM } from '../js/parse.js';

// Lay out a table on a pixel grid, as OCR word boxes would appear. cell = string | {t, conf}
function gridWords(cells, { colX, rowY, wordW = 30, h = 20, conf = 92 }) {
  const out = [];
  cells.forEach(({ r, c, text, conf: cf }) => {
    text.split('\n').forEach((line, li) => {
      line.split(' ').forEach((tok, wi) => {
        const x0 = colX[c] + wi * (wordW + 8);
        const y0 = rowY[r] + li * (h + 4);
        out.push({ text: tok, x0, x1: x0 + wordW, y0, y1: y0 + h, conf: cf ?? conf });
      });
    });
  });
  return out;
}
const find = (rows, day, start) => rows.find((r) => r.day === day && r.start === start);

test('toHHMM: afternoon heuristic and am/pm', () => {
  assert.equal(toHHMM(9, 0), '09:00');
  assert.equal(toHHMM(1, 30), '13:30');
  assert.equal(toHHMM(12, 0), '12:00');
  assert.equal(toHHMM(2, 5, 'pm'), '14:05');
  assert.equal(toHHMM(12, 10, 'am'), '00:10');
  assert.equal(toHHMM(9, 75), null);
});

test('parseCell: type, room, subject', () => {
  assert.deepEqual(parseCell('Physics Lab (Room 204)'), { subject: 'Physics Lab', type: 'lab', room: '204' });
  assert.equal(parseCell('Maths | LH-3').subject, 'Maths LH-3');
  assert.equal(parseCell('DBMS Tutorial (B-12)').type, 'tutorial');
  assert.equal(parseCell('DBMS Tutorial (B-12)').room, 'B-12');
  assert.equal(parseCell('CN Rm: 305').room, '305');
});

test('layout 1: days down the side, periods across, with a lunch column and a low-confidence cell', () => {
  const colX = [200, 400, 600, 800, 1000];
  const hdr = ['9:00-10:00', '10:00-11:00', '11:15-12:15', '12:15-1:15', '1:15-2:15'];
  const cells = hdr.map((t, c) => ({ r: 0, c, text: t }));
  const days = ['Mon', 'Tue', 'Wed'];
  days.forEach((d, i) => cells.push({ r: i + 1, c: -1, text: d }));
  const body = [
    ['Maths', 'Physics', 'LUNCH', 'DBMS\nLab', 'DBMS\nLab'],
    ['CN', 'Maths', 'BREAK', 'Xq', 'OS'],
    ['OS', 'OS', 'CN (Room 12)', 'Maths', 'Physics'],
  ];
  body.forEach((row, i) => row.forEach((t, c) => cells.push({ r: i + 1, c, text: t, conf: t === 'Xq' ? 40 : undefined })));
  const words = gridWords(
    cells.map((x) => ({ ...x, c: x.c === -1 ? 0 : x.c })),
    { colX: [200, 400, 600, 800, 1000], rowY: [50, 150, 250, 350] },
  );
  // day labels sit in a left column: move them
  words.filter((w) => ['Mon', 'Tue', 'Wed'].includes(w.text)).forEach((w) => { w.x0 = 40; w.x1 = 100; });
  const res = parseTimetable(words);
  assert.equal(res.layout, 'grid-rows');
  assert.equal(find(res.rows, 1, '09:00').subject, 'Maths');
  assert.equal(find(res.rows, 1, '10:00').subject, 'Physics');
  assert.equal(find(res.rows, 1, '11:15'), undefined, 'lunch must be skipped');
  const lab = find(res.rows, 1, '12:15');
  assert.deepEqual([lab.subject, lab.type, lab.end], ['DBMS Lab', 'lab', '13:15']);
  assert.equal(find(res.rows, 2, '11:15'), undefined, 'break must be skipped');
  const bad = find(res.rows, 2, '12:15');
  assert.equal(bad.low, true);
  assert.equal(find(res.rows, 3, '11:15').room, '12');
  assert.equal(find(res.rows, 3, '11:15').subject, 'CN');
  assert.equal(find(res.rows, 2, '09:00').low, false);
  assert.equal(res.rows.length, 13);
});

test('layout 2: days across the top, times down the left', () => {
  const colX = [150, 350, 550];
  const cells = [
    { r: 0, c: 0, text: 'Mon' }, { r: 0, c: 1, text: 'Tue' }, { r: 0, c: 2, text: 'Wed' },
    { r: 1, c: 0, text: 'Maths' }, { r: 1, c: 1, text: 'CN' }, { r: 1, c: 2, text: 'OS' },
    { r: 2, c: 0, text: 'Physics Lab' }, { r: 2, c: 1, text: 'Maths' }, { r: 2, c: 2, text: 'DBMS' },
  ];
  const words = gridWords(cells, { colX, rowY: [40, 140, 240] });
  words.push({ text: '9:00-10:00', x0: 10, x1: 110, y0: 140, y1: 160, conf: 90 });
  words.push({ text: '10:00-11:00', x0: 10, x1: 110, y0: 240, y1: 260, conf: 90 });
  const res = parseTimetable(words);
  assert.equal(res.layout, 'grid-cols');
  assert.equal(find(res.rows, 1, '09:00').subject, 'Maths');
  assert.equal(find(res.rows, 2, '09:00').subject, 'CN');
  assert.equal(find(res.rows, 1, '10:00').type, 'lab');
  assert.equal(find(res.rows, 3, '10:00').subject, 'DBMS');
  assert.equal(res.rows.length, 6);
});

test('layout 3: plain list lines with several periods per day, rooms, am/pm', () => {
  const text = [
    'Monday   09:00-10:00 Engineering Maths (Room 101)   10:00 - 11:00 Physics',
    'Tuesday: 9.00-11.00 Chemistry Lab (L2)',
    '1:30 pm - 2:30 pm Data Structures Tutorial',
    'Wed 11:00-12:00 OS',
    'random footer text without times',
  ].join('\n');
  const res = parseTimetable(wordsFromText(text));
  assert.equal(res.layout, 'list');
  const m = res.rows.filter((r) => r.day === 1);
  assert.deepEqual(m.map((r) => [r.start, r.end, r.subject, r.room]), [
    ['09:00', '10:00', 'Engineering Maths', '101'],
    ['10:00', '11:00', 'Physics', ''],
  ]);
  const t = res.rows.filter((r) => r.day === 2);
  assert.deepEqual(t.map((r) => [r.start, r.subject, r.type, r.room]), [
    ['09:00', 'Chemistry Lab', 'lab', 'L2'],
    ['13:30', 'Data Structures Tutorial', 'tutorial', ''],
  ]);
  assert.equal(find(res.rows, 3, '11:00').subject, 'OS');
});

test('layout 4: no recognisable timetable gives no rows and a clear warning (never guesses)', () => {
  const res = parseTimetable(wordsFromText('Invoice 2026\nTotal 450.00\nThank you'));
  assert.equal(res.layout, 'none');
  assert.equal(res.rows.length, 0);
  assert.match(res.warnings[0], /Could not recognise/);
  assert.equal(parseTimetable([]).rows.length, 0);
});

test('rows are sorted by day then start', () => {
  const res = parseTimetable(wordsFromText('Tue 10:00-11:00 Bio\nMon 11:00-12:00 Chem\nMon 09:00-10:00 Algebra'));
  assert.deepEqual(res.rows.map((r) => r.subject), ['Algebra', 'Chem', 'Bio']);
});
