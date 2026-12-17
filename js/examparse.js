// Turns the text lines of an exam timetable (from OCR or a PDF) into exam rows for the review screen.
// It only proposes rows. Nothing is saved until the student checks them: every guess is flagged.
import { addDays, isISODate } from './dates.js';
import { cleanCodes, matchRanges, toHHMM } from './parse.js';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_WORDS = new Set(['jan', 'january', 'feb', 'february', 'mar', 'march', 'apr', 'april', 'may', 'jun', 'june', 'jul', 'july', 'aug', 'august', 'sep', 'sept', 'september', 'oct', 'october', 'nov', 'november', 'dec', 'december']);
const monthOf = (w) => (MONTH_WORDS.has(w.toLowerCase()) ? MONTHS[w.toLowerCase().slice(0, 3)] : null);
const pad = (n) => String(n).padStart(2, '0');
const DAY_WORDS = /\b(mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\b\.?/gi;
const CODE_RE = /\b(?:1B[A-Z]{2,6}\d{3}[A-Z]?|[A-Z]{2,6}\d{2,3}[A-Z]?)\b/;
const DATE_NUM = /\b(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4}|\d{2})\b/g;
const DATE_DMY = /\b(\d{1,2})(?:st|nd|rd|th)?[\s\-.,]*([A-Za-z]{3,9})\.?(?:[\s\-.,]*(\d{4}))?\b/g;
const DATE_MDY = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:\s*,?\s*(\d{4}))?/g;

/** First valid date in the text: { iso, index, length, guessed } or null. Day first, as written in India. */
function findDate(text, today) {
  const make = (d, m, y, m0) => {
    const guessed = !y;
    let year = y ? (y < 100 ? 2000 + y : y) : Number(today.slice(0, 4));
    let iso = `${year}-${pad(m)}-${pad(d)}`;
    if (!isISODate(iso)) return null;
    if (guessed && iso < addDays(today, -90)) { year += 1; iso = `${year}-${pad(m)}-${pad(d)}`; if (!isISODate(iso)) return null; }
    return { iso, index: m0.index, length: m0[0].length, guessed };
  };
  for (const m of text.matchAll(DATE_NUM)) { const r = make(Number(m[1]), Number(m[2]), Number(m[3]), m); if (r) return r; }
  for (const m of text.matchAll(DATE_DMY)) { const mo = monthOf(m[2]); if (mo) { const r = make(Number(m[1]), mo, m[3] ? Number(m[3]) : null, m); if (r) return r; } }
  for (const m of text.matchAll(DATE_MDY)) { const mo = monthOf(m[1]); if (mo) { const r = make(Number(m[2]), mo, m[3] ? Number(m[3]) : null, m); if (r) return r; } }
  return null;
}
const cut = (text, index, length) => `${text.slice(0, index)} ${text.slice(index + length)}`;

/** Pulls times, a course code and a title out of text that has no date in it. */
function readParts(text) {
  let rest = cleanCodes(text).text, start = '', end = '';
  const ranges = matchRanges(rest);
  if (ranges.length) {
    start = ranges[0].start; end = ranges[0].end;
    for (const r of [...ranges].reverse()) rest = cut(rest, r.index, r.length);
  } else {
    const one = /(\d{1,2})\s*[:.]\s*(\d{2})\s*([ap]\.?m\.?)?/i.exec(rest);
    if (one) { const t = toHHMM(one[1], one[2], one[3]); if (t) { start = t; rest = cut(rest, one.index, one[0].length); } }
  }
  const codeM = CODE_RE.exec(rest);
  const code = codeM ? codeM[0] : '';
  if (codeM) rest = cut(rest, codeM.index, code.length);
  const title = rest.replace(DAY_WORDS, ' ').replace(/^\s*\d{1,2}[.)]\s+/, '').replace(/\b(am|pm)\b/gi, ' ').replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—:,.;]+|[\s\-–—:,.;]+$/g, '');
  return { start, end, code, title };
}

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
/** The student's subject that this exam row most likely belongs to, or '' when nothing clearly matches. */
export function matchSubject(subjects, code, title) {
  const c = norm(code), t = norm(title);
  const by = (fn) => subjects.find((s) => { const n = norm(s.name); return n.length >= 3 && fn(n); });
  return (c && by((n) => n.includes(c) || c.includes(n)))?.id || (t.length >= 4 && by((n) => n === t || n.includes(t) || t.includes(n)))?.id || '';
}

/** lines: array of strings. Returns { rows } where each row is { date, start, end, code, title, subjectId, low, flags }. */
export function parseExamLines(lines, { today, subjects = [] }) {
  const rows = [];
  let pending = null, merged = 0;
  const flush = () => {
    if (!pending) return;
    const p = pending; pending = null;
    if (!p.code && !p.title) return;
    const flags = [];
    if (p.guessed) flags.push('year guessed');
    if (!p.start) flags.push('no time found'); else if (!p.end) flags.push('end time missing');
    const key = `${p.date}|${p.code}|${p.title}|${p.start}`;
    if (rows.some((r) => r.key === key)) return;
    rows.push({ key, date: p.date, start: p.start, end: p.end, code: p.code, title: p.title, subjectId: matchSubject(subjects, p.code, p.title), low: flags.length > 0, flags });
  };
  for (const line of lines) {
    const text = String(line).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const d = findDate(text, today);
    if (d) {
      flush();
      pending = { date: d.iso, guessed: d.guessed, ...readParts(cut(text, d.index, d.length)) };
      merged = 0;
      continue;
    }
    if (!pending || merged >= 2) continue;
    const p = readParts(text);
    const titleOnly = !p.start && !p.code && p.title && !pending.code && !pending.title && p.title.length <= 60 && !/page|date|day|time|course/i.test(p.title);
    if (!(p.start || p.code || titleOnly)) continue;
    if (!pending.start && p.start) { pending.start = p.start; pending.end = p.end; }
    if (!pending.code && p.code) pending.code = p.code;
    if (!pending.title && p.title) pending.title = p.title;
    merged += 1;
  }
  flush();
  return { rows: rows.map(({ key, ...r }) => r) };
}

/** Looks at the heading text to guess which kind of exam this is and a series name. The review screen lets the student change both. */
export function detectExamKind(lines) {
  const t = lines.join(' ');
  if (/end[\s-]*sem|semester[\s-]*end|\bSEE\b|final exam/i.test(t)) return { kind: 'endsem', series: 'End sems' };
  const ia = /\bIA[\s-]*(\d)\b/i.exec(t);
  if (ia) return { kind: 'ia', series: `IA ${ia[1]}` };
  if (/internal assessment|\bCIE\b|internals?\b/i.test(t)) return { kind: 'ia', series: 'Internals' };
  if (/\blab(?:oratory)?\b|practical/i.test(t)) return { kind: 'lab', series: 'Lab internals' };
  return { kind: 'other', series: 'Exams' };
}
