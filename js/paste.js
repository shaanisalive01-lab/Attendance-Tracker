// Paste a timetable copied from Excel / Google Sheets (tab separated) or a CSV file's text.
// Layout A: first row = time ranges, first column = days.   Layout B: first row = days, first column = time ranges.
// A cell that ends in [2] or [3] spans that many periods (use it for merged cells such as labs).
import { dayFromToken, matchRanges, parseCell, cleanCodes, isBreakText } from './parse.js';

/** Small delimited-text reader: handles quoted cells with line breaks, "" escapes, CRLF. */
export function parseDelimited(text) {
  const t = String(text).replace(/^﻿/, '');
  const delim = t.includes('\t') ? '\t' : t.includes(',') ? ',' : ';';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const clean = (c) => String(c ?? '').replace(/\s+/g, ' ').trim();
const SPAN = /\s*\[(\d)\]\s*$/;

/** Returns { rows, errors, warnings }. rows match the shape used by the timetable editor. */
export function parsePastedGrid(text) {
  const grid = parseDelimited(text).filter((r) => r.some((c) => clean(c)));
  const errors = [], warnings = [];
  if (grid.length < 2 || Math.max(...grid.map((r) => r.length)) < 2) {
    return { rows: [], errors: ['Paste the whole table: a header row plus at least one day row. Copy the cells in Excel (Ctrl+C) and paste here.'], warnings };
  }
  const head = grid[0].map(clean);
  const daysAcross = head.slice(1).filter((h) => dayFromToken(h)).length >= 2;
  // "lines" run along the first column, "axis" runs along the header row
  const axis = head.map((h, j) => (j === 0 ? null : daysAcross ? (dayFromToken(h) ? { day: dayFromToken(h) } : null) : (matchRanges(h)[0] ? { range: matchRanges(h)[0] } : null)));
  const rows = [];
  const spanFrom = (items, idx, n) => items.slice(idx, idx + n);
  const lineInfo = grid.slice(1).map((r, i) => {
    const label = clean(r[0]);
    if (daysAcross) { const range = matchRanges(label)[0]; return range ? { range } : null; }
    const day = dayFromToken(label.split(' ')[0]) || dayFromToken(label);
    return day ? { day } : null;
  });

  grid.slice(1).forEach((r, i) => {
    const li = lineInfo[i];
    if (!li) { if (r.slice(1).some((c) => clean(c))) warnings.push(`Row ${i + 2}: “${clean(r[0]) || 'blank'}” is not a ${daysAcross ? 'time range' : 'day'}, so it was skipped.`); return; }
    for (let j = 1; j < head.length; j++) {
      const ai = axis[j];
      let raw = clean(r[j]);
      if (!raw || isBreakText(raw)) continue;
      if (!ai) { warnings.push(`Column ${j + 1} (“${head[j] || 'blank'}”) is not a ${daysAcross ? 'day' : 'time range'}, so “${raw}” was skipped.`); continue; }
      let n = 1;
      const m = SPAN.exec(raw);
      if (m) { n = Math.max(1, Number(m[1])); raw = raw.replace(SPAN, ''); }
      const day = daysAcross ? ai.day : li.day;
      let start, end;
      if (daysAcross) {
        // spanning runs down the rows
        const group = spanFrom(lineInfo.slice(i), 0, n).filter(Boolean);
        if (!group.length) continue;
        start = li.range.start; end = group[group.length - 1].range.end;
        if (group.length < n) warnings.push(`“${raw}” on ${head[j]} spans ${n} periods but only ${group.length} exist below it.`);
      } else {
        const group = spanFrom(axis.slice(j).filter((a) => a), 0, n);
        start = ai.range.start; end = group[group.length - 1].range.end;
        if (group.length < n) warnings.push(`“${raw}” on ${head[0] || 'row ' + (i + 2)} spans ${n} periods but only ${group.length} exist to its right.`);
      }
      const cleaned = cleanCodes(raw);
      const cell = parseCell(cleaned.text);
      if (!cell.subject) continue;
      rows.push({ day, start, end, subject: cell.subject, type: cell.type, room: cell.room, conf: 100, low: false, flags: [] });
    }
  });
  if (!rows.length && !errors.length) errors.push('No classes found. Check that the first row has time ranges like 09:00-09:55 and the first column has day names.');
  rows.sort((a, b) => a.day - b.day || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return { rows, errors, warnings };
}
