// Builds an .ics calendar file from the timetable and exams. Opening the file on an iPhone offers "Add to Calendar".
// Times are floating (no time zone), so they land at the same clock time on whatever phone opens the file.
// Ids are stable: adding the file again updates the same events instead of duplicating them.
import { addDays, weekday } from './dates.js';

const enc = new TextEncoder();
const ymd = (iso) => iso.replaceAll('-', '');
const stampOf = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
const local = (iso, hhmm) => `${ymd(iso)}T${hhmm.replace(':', '')}00`;
const escapeText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds a content line so no physical line is longer than 75 bytes. */
function fold(line) {
  const out = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > 75) { out.push(cur); cur = ' '; bytes = 1; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

const alarm = (trigger, text) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(text)}`, `TRIGGER:${trigger}`, 'END:VALARM'];

function classEvents(state, opts, stamp) {
  const { semStart, semEnd } = state.settings;
  if (!semStart || !semEnd) return [];
  const name = (id) => state.subjects.find((s) => s.id === id)?.name || 'Class';
  const title = (row) => `${name(row.subjectId)}${row.type === 'lab' ? ' (lab)' : row.type === 'tutorial' ? ' (tutorial)' : ''}`;
  const until = `${ymd(semEnd)}T235959`;
  const body = (uid, summary, startLine, endLine, extra, room) => [
    'BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp}`, startLine, endLine, ...extra,
    `SUMMARY:${escapeText(summary)}`, ...(room ? [`LOCATION:${escapeText(room)}`] : []),
    ...(opts.classAlarm ? alarm(`-PT${opts.classAlarm}M`, `${summary} starts in ${opts.classAlarm} minutes`) : []), 'END:VEVENT',
  ];

  // dates a weekly class must skip: holidays, classes marked "no class", and slots a one-off class replaced
  const skipped = new Map();
  const skip = (slotId, date) => { if (!skipped.has(slotId)) skipped.set(slotId, new Set()); skipped.get(slotId).add(date); };
  for (const [key, v] of Object.entries(state.logs || {})) if (v.st === 'C') skip(key.slice(11), key.slice(0, 10));
  for (const e of state.extras || []) if (e.origin?.slotId) skip(e.origin.slotId, e.date);

  const out = [];
  for (const row of state.template.filter((r) => r.type !== 'free' && r.subjectId)) {
    let first = semStart;
    while (weekday(first) !== row.day && first <= semEnd) first = addDays(first, 1);
    if (first > semEnd) continue;
    const dates = new Set([...Object.keys(state.holidays || {}), ...(skipped.get(row.id) || [])]);
    const ex = [...dates].filter((d) => d >= first && d <= semEnd && weekday(d) === row.day).sort().map((d) => local(d, row.start));
    out.push(...body(`${row.id}-${semStart}@attendance-tracker`, title(row), `DTSTART:${local(first, row.start)}`, `DTEND:${local(first, row.end)}`,
      [`RRULE:FREQ=WEEKLY;UNTIL=${until}`, ...(ex.length ? [`EXDATE:${ex.join(',')}`] : [])], row.room));
  }
  for (const e of state.extras || []) {
    if (!e.date || !e.start || !e.end) continue;
    out.push(...body(`x-${e.id}@attendance-tracker`, title(e), `DTSTART:${local(e.date, e.start)}`, `DTEND:${local(e.date, e.end)}`, [], e.room));
  }
  return out;
}

function examEvents(state, opts, stamp) {
  const out = [];
  for (const e of state.exams || []) {
    if (!e.date) continue;
    const summary = e.series ? `${e.series}: ${e.title || e.code}` : (e.title || e.code || 'Exam');
    const timed = !!(e.start && e.end);
    out.push('BEGIN:VEVENT', `UID:exam-${e.id}@attendance-tracker`, `DTSTAMP:${stamp}`,
      ...(timed ? [`DTSTART:${local(e.date, e.start)}`, `DTEND:${local(e.date, e.end)}`] : [`DTSTART;VALUE=DATE:${ymd(e.date)}`, `DTEND;VALUE=DATE:${ymd(addDays(e.date, 1))}`]),
      `SUMMARY:${escapeText(summary)}`, ...(e.code ? [`DESCRIPTION:${escapeText(e.code)}`] : []),
      ...(opts.examAlarm ? [...alarm('-P1D', `${summary} is tomorrow`), ...(timed ? alarm('-PT1H', `${summary} starts in an hour`) : [])] : []), 'END:VEVENT');
  }
  return out;
}

/** opts: { classes = true, exams = true, classAlarm = null | minutes before, examAlarm = false, stamp } */
export function buildIcs(state, opts = {}) {
  const o = { classes: true, exams: true, classAlarm: null, examAlarm: false, ...opts };
  const stamp = o.stamp || stampOf();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Attendance Tracker//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...(o.classes ? classEvents(state, o, stamp) : []), ...(o.exams ? examEvents(state, o, stamp) : []), 'END:VCALENDAR'];
  return lines.map(fold).join('\r\n') + '\r\n';
}
