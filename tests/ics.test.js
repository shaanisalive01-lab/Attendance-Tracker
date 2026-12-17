import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs } from '../js/ics.js';
import { emptyState } from '../js/model.js';

const STAMP = '20261217T000000Z';
const unfold = (s) => s.replace(/\r\n[ \t]/g, '');
const events = (ics) => unfold(ics).split('BEGIN:VEVENT').slice(1).map((b) => b.split('END:VEVENT')[0]);

function sample() {
  const s = emptyState();
  s.settings.semStart = '2026-09-21'; // a Monday
  s.settings.semEnd = '2027-01-01';
  s.subjects = [{ id: 'm', name: 'Maths' }, { id: 'c', name: 'Chem Lab' }];
  s.template = [
    { id: 'd2_0900', subjectId: 'm', day: 2, start: '09:00', end: '09:55', type: 'theory', room: 'B212' },
    { id: 'd2_1335', subjectId: 'c', day: 2, start: '13:35', end: '15:25', type: 'lab', room: '' },
    { id: 'd2_1240', subjectId: '', day: 2, start: '12:40', end: '13:35', type: 'free', room: '', label: 'LG' },
  ];
  return s;
}

test('wraps events in a calendar with CRLF line endings', () => {
  const ics = buildIcs(sample(), { stamp: STAMP });

  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
  assert.ok(!/[^\r]\n/.test(ics), 'every newline is CRLF');
});

test('makes one weekly event per real class and skips free periods', () => {
  const ev = events(buildIcs(sample(), { stamp: STAMP }));

  assert.equal(ev.length, 2);
  assert.ok(ev.some((e) => e.includes('SUMMARY:Maths')));
  assert.ok(!ev.some((e) => e.includes('LG')));
});

test('starts each weekly class on the first matching weekday of the semester and repeats until it ends', () => {
  const [maths] = events(buildIcs(sample(), { stamp: STAMP }));

  assert.match(maths, /DTSTART:20260922T090000\r?\n/);
  assert.match(maths, /DTEND:20260922T095500\r?\n/);
  assert.match(maths, /RRULE:FREQ=WEEKLY;UNTIL=20270101T235959\r?\n/);
  assert.match(maths, /LOCATION:B212/);
});

test('labels labs and leaves out the location when there is no room', () => {
  const lab = events(buildIcs(sample(), { stamp: STAMP }))[1];

  assert.match(lab, /SUMMARY:Chem Lab \(lab\)/);
  assert.ok(!lab.includes('LOCATION'));
});

test('skips holidays and cancelled classes with EXDATE', () => {
  const s = sample();
  s.holidays = { '2026-10-06': 'Holiday', '2026-10-07': 'Wednesday holiday' };
  s.logs = { '2026-10-13|d2_0900': { sid: 'm', st: 'C' }, '2026-10-20|d2_0900': { sid: 'm', st: 'A' } };

  const [maths, lab] = events(buildIcs(s, { stamp: STAMP }));

  assert.ok(maths.includes('EXDATE:20261006T090000,20261013T090000'));
  assert.ok(!maths.includes('20261007'), 'a holiday on another weekday is not skipped');
  assert.ok(!maths.includes('20261020'), 'an attended class is kept');
  assert.ok(lab.includes('EXDATE:20261006T133500'));
});

test('adds one-off classes as single events and hides the slot they replaced', () => {
  const s = sample();
  s.extras = [{ id: 'x1', date: '2026-12-01', subjectId: 'm', start: '11:00', end: '11:55', type: 'theory', room: '', origin: { kind: 'replace', slotId: 'd2_0900', start: '09:00', withSid: 'c' } }];

  const ev = events(buildIcs(s, { stamp: STAMP }));
  const extra = ev.find((e) => e.includes('DTSTART:20261201T110000'));

  assert.ok(extra, 'the one-off class is there');
  assert.ok(!extra.includes('RRULE'));
  assert.ok(ev[0].includes('20261201T090000'), 'the replaced slot is skipped that day');
});

test('adds a reminder before each class when asked', () => {
  const ics = buildIcs(sample(), { stamp: STAMP, classAlarm: 10 });

  assert.equal(ics.match(/BEGIN:VALARM/g).length, 2);
  assert.ok(ics.includes('TRIGGER:-PT10M'));
  assert.ok(!buildIcs(sample(), { stamp: STAMP }).includes('VALARM'));
});

test('exams: a timed paper is a normal event and a paper with no time is an all-day event', () => {
  const s = sample();
  s.exams = [
    { id: 'e1', kind: 'ia', series: 'IA 2', title: 'Maths', code: '1BMATM101', subjectId: 'm', date: '2026-12-19', start: '09:30', end: '10:30' },
    { id: 'e2', kind: 'lab', series: 'Lab internals', title: 'Chemistry lab internal', code: '', subjectId: 'c', date: '2026-12-29', start: '', end: '' },
  ];

  const ev = events(buildIcs(s, { stamp: STAMP, classes: false }));

  assert.equal(ev.length, 2);
  assert.ok(ev[0].includes('SUMMARY:IA 2: Maths'));
  assert.ok(ev[0].includes('DTSTART:20261219T093000'));
  assert.ok(ev[1].includes('DTSTART;VALUE=DATE:20261229'));
  assert.ok(ev[1].includes('DTEND;VALUE=DATE:20261230'));
});

test('exams get a reminder the day before and an hour before', () => {
  const s = sample();
  s.exams = [{ id: 'e1', kind: 'ia', series: 'IA 2', title: 'Maths', code: '', subjectId: 'm', date: '2026-12-19', start: '09:30', end: '10:30' }];

  const ics = buildIcs(s, { stamp: STAMP, classes: false, examAlarm: true });

  assert.ok(ics.includes('TRIGGER:-P1D'));
  assert.ok(ics.includes('TRIGGER:-PT1H'));
});

test('uses stable ids so adding the file again updates events instead of duplicating them', () => {
  const a = buildIcs(sample(), { stamp: STAMP }), b = buildIcs(sample(), { stamp: '20270101T000000Z' });
  const uids = (x) => [...x.matchAll(/UID:(.*)\r\n/g)].map((m) => m[1]);

  assert.deepEqual(uids(a), uids(b));
  assert.equal(new Set(uids(a)).size, uids(a).length);
});

test('escapes special characters and folds long lines at 75 characters', () => {
  const s = sample();
  s.subjects[0].name = 'Maths, part 1; "core"\\x';
  s.template[0].room = 'A very long room name '.repeat(8);

  const ics = buildIcs(s, { stamp: STAMP });

  assert.ok(unfold(ics).includes('SUMMARY:Maths\\, part 1\\; "core"\\\\x'));
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `line too long: ${line.length}`);
});

test('makes no class events when the semester dates are missing', () => {
  const s = sample();
  s.settings.semStart = null;

  assert.equal(events(buildIcs(s, { stamp: STAMP })).length, 0);
});
