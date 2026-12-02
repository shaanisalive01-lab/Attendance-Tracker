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

import { cleanCodes, levelWords } from '../js/parse.js';

// A synthetic photo-like timetable: stacked "09.00 AM / to / 09.55 AM" headers, rows that drift upward to the right
// (perspective), a tea-break column with no cells, a merged "FORUM / CLUB" cell, a legend table underneath,
// and one cell past the last readable period.
function photoLike() {
  const W = [], H = 20;
  const add = (text, x, y, conf = 92) => W.push({ text, x0: x, x1: x + Math.max(30, text.length * 11), y0: y, y1: y + H, conf });
  const cols = [
    ['09.00 AM', '09.55 AM', 520], ['09.55 AM', '10.50 AM', 720], ['10.50 AM', '11.00 AM', 880], ['11.00 AM', '11.55 AM', 1040],
    ['11.55 AM', '12.40 PM', 1200], ['12.40 PM', '01.35 PM', 1360], ['01.35 PM', '02.30 PM', 1560], ['02.30 PM', '03.25 PM', 1760],
  ];
  const drift = (x) => -0.012 * (x - 400); // rows rise to the right
  cols.forEach(([a, b, x], i) => {
    const [h1, m1] = a.split(' ')[0].split('.'); const [h2, m2] = b.split(' ')[0].split('.');
    add(a.split(' ')[0], x, 360 + drift(x)); add(a.split(' ')[1], x + 60, 360 + drift(x));
    add('to', x + 20, 390 + drift(x));
    if (i !== 4) { add(b.split(' ')[0], x, 420 + drift(x)); add(b.split(' ')[1], x + 60, 420 + drift(x)); } // lunch column: end time unreadable
    void h1; void m1; void h2; void m2;
  });
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const rowY = [470, 510, 555, 605, 650];
  days.forEach((d, r) => add(d, 300, rowY[r]));
  const cell = (r, c, text) => add(text, cols[c][2], rowY[r] + drift(cols[c][2]));
  cell(0, 0, '1BCHEM102'); cell(0, 1, 'ETC'); cell(0, 3, 'MATHS');
  W.push(...['FORUM', '/', 'CLUB', 'ACTIVITIES'].map((t, i) => ({ text: t, x0: 1540 + i * 80 - (t === '/' ? 40 : 0), x1: 1540 + i * 80 + 55 - (t === '/' ? 40 : 0), y0: rowY[0] + drift(1700), y1: rowY[0] + drift(1700) + H, conf: 90 })));
  cell(1, 0, 'ETC'); cell(1, 1, 'IBCHEM102'); cell(1, 3, 'IBMATM101');
  cell(2, 0, '1BENGL106'); cell(2, 1, 'PLC'); cell(2, 7, 'PLC'); add('LAB', cols[7][2] + 45, rowY[2] + drift(cols[7][2]));
  cell(3, 0, '1BCHEM102'); cell(3, 7, 'IDT'); add('LAB', cols[7][2] + 45, rowY[3] + drift(cols[7][2]));
  cell(4, 0, '1BMATM101'); cell(4, 6, 'LIB'); cell(4, 7, '1BMATM101'); add('(T)', cols[7][2] + 110, rowY[4] + drift(1760));
  add('LG', 1960, rowY[1] + drift(1960)); // past the last period with a readable time
  add('TEA', 880, 480); add('BREAK', 880, 520);
  // legend table below the grid: must not turn into rows
  ['Course', 'code', 'Title'].forEach((t, i) => add(t, 400 + i * 200, 730));
  add('1BMATM101', 500, 780); add('Differential', 900, 780); add('Calculus', 1100, 780);
  return W;
}

test('stacked three-line headers, drifting rows, merged cell, legend: the photo-like layout', () => {
  const res = parseTimetable(photoLike());
  assert.equal(res.layout, 'grid-stacked');
  const get = (day, start) => res.rows.filter((r) => r.day === day && r.start === start);
  assert.equal(get(1, '09:00')[0].subject, '1BCHEM102');
  assert.equal(get(1, '09:55')[0].subject, 'ETC');
  assert.equal(get(1, '11:00')[0].subject, 'MATHS');
  assert.equal(get(2, '09:55')[0].subject, '1BCHEM102', 'code tidied from IBCHEM102');
  assert.equal(get(2, '11:00')[0].subject, '1BMATM101');
  assert.equal(get(3, '14:30')[0].subject, 'PLC LAB', 'right-hand cell stays on Wednesday despite upward drift');
  assert.equal(get(4, '14:30').length, 1);
  assert.equal(get(5, '13:35')[0].subject, 'LIB', 'Friday cell is not pulled into Thursday');
  assert.equal(get(5, '14:30')[0].subject, '1BMATM101 (T)');
  const forum = res.rows.find((r) => r.day === 1 && /FORUM/.test(r.subject));
  assert.match(forum.subject, /FORUM \/ CLUB ACTIVITIES/);
  assert.ok(forum.low && forum.flags.some((f) => /spans/.test(f)), 'merged cell flagged for the user to check');
  assert.equal(res.rows.some((r) => /Differential|Course|TEA|BREAK/.test(r.subject)), false, 'legend and break labels are not classes');
  assert.deepEqual(res.unplaced.map((u) => [u.day, u.text]), [[2, 'LG']], 'cell past the last readable period is reported, not guessed');
});

test('cleanCodes only touches course-code shaped tokens', () => {
  assert.deepEqual(cleanCodes('IBMATM101'), { text: '1BMATM101', changed: true });
  assert.deepEqual(cleanCodes('“1BMATMI01'), { text: '1BMATM101', changed: true });
  assert.deepEqual(cleanCodes('IBENGL106 LAB'), { text: '1BENGL106 LAB', changed: true });
  assert.deepEqual(cleanCodes('IDT LAB'), { text: 'IDT LAB', changed: false });
  assert.deepEqual(cleanCodes('1BCHEM102'), { text: '1BCHEM102', changed: false });
});

test('levelWords straightens a tilted line', () => {
  const w = [{ text: 'a', x0: 0, x1: 10, y0: 100, y1: 110 }, { text: 'b', x0: 1000, x1: 1010, y0: 200, y1: 210 }];
  const [a, b] = levelWords(w, 0.1);
  assert.ok(Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) < 6);
});

import { joinFragments } from '../js/parse.js';

// Mimics a Google Docs / Word table exported to PDF: narrow cells wrap mid-word ("1BCH" / "EM10" / "2"),
// stacked header times wrap too ("10:5" / "0"), and a legend table sits underneath.
function pdfLike() {
  const W = [];
  const H = 28, LINE = 31;
  const put = (text, x, line, base) => { const y = base + line * LINE; W.push({ text, x0: x, x1: x + text.length * 9 + 30, y0: y, y1: y + H, conf: 100 }); };
  const colX = [399, 504, 613, 705, 833, 915, 1065];
  const head = [['9:00', 'AM', 'TO', '9:55', 'AM'], ['9:55', 'AM', 'TO', '10:50', 'AM'], ['10:5', '0 AM', 'TO', '11:0', '0 AM'], ['11:00', 'AM', 'TO', '11:55', 'AM'],
    ['11:5', '5 AM', 'TO', '12:4', '0 PM'], ['12:40 PM', 'TO', '1:35', 'PM'], ['1:35', 'PM', 'TO', '2:30', 'PM']];
  put('TIME', 193, 0, 230);
  head.forEach((lines, c) => lines.forEach((t, k) => t.split(' ').forEach((tok, j) => put(tok, colX[c] + j * 32, k, 230))));
  const day = (name, base, cells) => { put(name, 193, 0, base); cells.forEach((lines, c) => (lines || []).forEach((t, k) => put(t, colX[c], k, base))); };
  day('MONDAY', 480, [['1BCH', 'EM10', '2'], ['ETC'], null, ['1BICO1', '07'], null, ['ESC1'], ['FORU', 'M']]);
  day('TUESDAY', 603, [['ETC'], ['1BCH', 'EM10', '2'], null, ['1BMAT', 'M101'], null, ['LG'], ['CHEM', 'LAB']]);
  day('WEDNESDAY', 726, [['1BEN', 'GL10', '6'], ['PLC'], null, ['LG'], null, ['CHEM', 'LAB'], ['CHEM', 'LAB']]);
  day('FRIDAY', 849, [['1BMA', 'TM10', '1'], ['PLC'], null, ['LIB'], null, ['ESC1'], ['1BMAT', 'M101', '(T)']]);
  // legend table below the grid
  put('COURSE', 388, 0, 1100); put('1BMATM101', 583, 1, 1100); put('Differential', 778, 1, 1100);
  return W;
}

test('PDF tables: wrapped cells rebuilt, stacked header times read, legend ignored, same-name periods joined', () => {
  const res = parseTimetable(pdfLike(), { source: 'pdf-text' });
  assert.equal(res.layout, 'pdf-grid');
  const at = (d, s) => res.rows.find((r) => r.day === d && r.start === s);
  assert.equal(at(1, '09:00').subject, '1BCHEM102');
  assert.equal(at(1, '11:00').subject, '1BICO107');
  assert.equal(at(1, '13:35').subject, 'FORUM');
  assert.equal(at(2, '11:00').subject, '1BMATM101');
  assert.equal(at(2, '12:40').type, 'free');
  assert.deepEqual([at(2, '13:35').subject, at(2, '13:35').type], ['CHEM LAB', 'lab']);
  assert.equal(at(3, '09:00').subject, '1BENGL106');
  const lab = at(3, '12:40');
  assert.deepEqual([lab.subject, lab.end, lab.low], ['CHEM LAB', '14:30', true], 'two identical periods become one flagged session');
  assert.equal(at(5, '09:00').subject, '1BMATM101');
  assert.equal(at(5, '13:35').subject, '1BMATM101 (T)');
  assert.equal(at(5, '13:35').type, 'tutorial');
  assert.equal(res.rows.some((r) => /Differential|COURSE/.test(r.subject)), false);
  assert.equal(res.rows.some((r) => r.start === '10:50' || r.start === '11:55'), false, 'break columns have no classes');
});

test('joinFragments glues mid-word breaks but keeps real word gaps', () => {
  assert.equal(joinFragments(['1BCH', 'EM10', '2']), '1BCHEM102');
  assert.equal(joinFragments(['1BMAT', 'M101', '(T)']), '1BMATM101 (T)');
  assert.equal(joinFragments(['FORU', 'M']), 'FORUM');
  assert.equal(joinFragments(['CHEM', 'LAB']), 'CHEM LAB');
  assert.equal(joinFragments(['10:5', '0 AM', 'TO', '11:0', '0 AM']), '10:50 AM TO 11:00 AM');
});
