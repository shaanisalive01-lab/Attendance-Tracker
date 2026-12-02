// Timetable parser: OCR words (with boxes) -> rows. Pure; no DOM.
// Word: { text, x0, y0, x1, y1, conf }  (conf 0-100)
// Layouts: 'grid-rows' (days down the side, periods across), 'grid-cols' (days across, periods down), 'list'.

const DAY_TOKENS = {
  mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6, sun: 7, sunday: 7,
};
export const dayFromToken = (t) => DAY_TOKENS[t.toLowerCase().replace(/[^a-z]/g, '')] || null;

const T = '(\\d{1,2})\\s*[:.]\\s*(\\d{2})\\s*([ap]\\.?m\\.?)?';
const RANGE_SRC = `${T}\\s*(?:-|–|—|to)\\s*${T}`;
const BREAK_RE = /^(lunch|break|lunch break|short break|recess|interval|tea break|-+|—+)$/i;
const LOW_CONF = 75;

/** Convert clock parts to 'HH:MM'. No am/pm: hours 1-7 are treated as afternoon (college hours). */
export function toHHMM(h, m, ampm) {
  h = Number(h); m = Number(m);
  if (m > 59 || h > 23) return null;
  if (ampm) {
    const pm = ampm.toLowerCase().startsWith('p');
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (pm ? 12 : 0);
  } else if (h >= 1 && h <= 7) h += 12;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function matchRanges(text) {
  const out = [];
  for (const m of text.matchAll(new RegExp(RANGE_SRC, 'gi'))) {
    const start = toHHMM(m[1], m[2], m[3]);
    let end = toHHMM(m[4], m[5], m[6]);
    if (!start || !end) continue;
    if (end <= start && !m[6] && Number(m[4]) < 12) end = toHHMM(Number(m[4]) + 12, m[5], null) ?? end;
    if (end <= start) continue;
    out.push({ start, end, index: m.index, length: m[0].length });
  }
  return out;
}

/** Plain text -> synthetic words (x = char offset, y = line number). Used for pasted/PDF text and tests. */
export function wordsFromText(text) {
  const words = [];
  text.split(/\r?\n/).forEach((line, y) => {
    for (const m of line.matchAll(/\S+/g)) words.push({ text: m[0], x0: m.index, x1: m.index + m[0].length, y0: y, y1: y + 0.8, conf: 100 });
  });
  return words;
}

const xc = (w) => (w.x0 + w.x1) / 2;
const yc = (w) => (w.y0 + w.y1) / 2;

function toLines(words) {
  if (!words.length) return [];
  const hs = words.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
  const tol = Math.max(hs[Math.floor(hs.length / 2)] * 0.6, 0.3);
  const sorted = [...words].sort((a, b) => yc(a) - yc(b));
  const lines = [];
  for (const w of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(yc(w) - last.y) <= tol) {
      last.words.push(w);
      last.y = last.words.reduce((s, v) => s + yc(v), 0) / last.words.length;
    } else lines.push({ y: yc(w), words: [w] });
  }
  for (const l of lines) {
    l.words.sort((a, b) => a.x0 - b.x0);
    l.text = '';
    l.spans = l.words.map((w) => { const s = l.text.length; l.text += (s ? ' ' : '') + w.text; return [l.text.length - w.text.length, l.text.length]; });
  }
  return lines;
}

/** Words overlapping [from, from+len) of a line's text. */
function wordsInSpan(line, from, len) {
  return line.words.filter((_, i) => line.spans[i][0] < from + len && line.spans[i][1] > from);
}

const meanConf = (ws) => (ws.length ? ws.reduce((s, w) => s + (w.conf ?? 100), 0) / ws.length : 0);

/** Split a cell's text into subject / type / room. */
export function parseCell(raw) {
  let text = raw.replace(/[|_\[\]{}¦]+/g, ' ').replace(/\s+/g, ' ').trim();
  let room = '';
  const rm = text.match(/\b(?:room|rm)\.?\s*[:\-]?\s*([A-Za-z]{0,3}-?\d{1,4}[A-Za-z]?)\b/i) || text.match(/\(([^)]*\d[^)]*)\)/);
  if (rm) { room = rm[1].trim(); text = text.replace(rm[0], ' ').replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim(); }
  const type = /\b(lab|laboratory|practical)\b/i.test(text) ? 'lab' : /\b(tutorial|tut)\b/i.test(text) ? 'tutorial' : 'theory';
  text = text.replace(/^[\s\-–:,]+|[\s\-–:,]+$/g, '');
  return { subject: text, type, room };
}

function makeRow(day, start, end, cellWords) {
  const text = cellWords.map((w) => w.text).join(' ');
  if (BREAK_RE.test(text.replace(/[|_\s]+/g, ' ').trim())) return null;
  const c = parseCell(text);
  if (c.subject.replace(/[^A-Za-z0-9]/g, '').length < 2) return null;
  const conf = Math.round(meanConf(cellWords));
  const flags = [];
  if (conf < LOW_CONF) flags.push('low OCR confidence');
  return { day, start, end, subject: c.subject, type: c.type, room: c.room, conf, low: flags.length > 0, flags };
}

const nearest = (arr, v, f) => { let b = -1, bd = Infinity; arr.forEach((a, i) => { const d = Math.abs(f(a) - v); if (d < bd) { bd = d; b = i; } }); return b; };
const bands = (centers) => centers.map((c, i) => [i === 0 ? -Infinity : (centers[i - 1] + c) / 2, i === centers.length - 1 ? Infinity : (c + centers[i + 1]) / 2]);

/** Days down the left, time-range headers across the top. */
function gridRows(words, lines) {
  const header = lines.find((l) => matchRanges(l.text).length >= 2 && !l.words.some((w) => dayFromToken(w.text)));
  if (!header) return null;
  const cols = matchRanges(header.text).map((r) => {
    const ws = wordsInSpan(header, r.index, r.length);
    return { ...r, x0: Math.min(...ws.map((w) => w.x0)), x1: Math.max(...ws.map((w) => w.x1)), xc: (Math.min(...ws.map((w) => w.x0)) + Math.max(...ws.map((w) => w.x1))) / 2 };
  });
  const hdrSet = new Set(header.words);
  const firstX = Math.min(...cols.map((c) => c.x0));
  const dayWords = words.filter((w) => !hdrSet.has(w) && yc(w) > header.y && xc(w) < firstX && dayFromToken(w.text));
  if (!dayWords.length) return null;
  dayWords.sort((a, b) => yc(a) - yc(b));
  const rowBands = bands(dayWords.map(yc));
  const colBands = bands(cols.map((c) => c.xc));
  const daySet = new Set(dayWords);
  const cells = new Map();
  for (const w of words) {
    if (hdrSet.has(w) || daySet.has(w) || yc(w) <= header.y) continue;
    const r = rowBands.findIndex(([lo, hi]) => yc(w) >= lo && yc(w) < hi);
    const c = colBands.findIndex(([lo, hi]) => xc(w) >= lo && xc(w) < hi);
    if (r < 0 || c < 0 || xc(w) < firstX - (cols[0].x1 - cols[0].x0)) continue; // stray words left of the table
    const k = `${r}:${c}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(w);
  }
  const rows = [];
  for (const [k, ws] of cells) {
    const [r, c] = k.split(':').map(Number);
    ws.sort((a, b) => yc(a) - yc(b) || a.x0 - b.x0);
    const row = makeRow(dayFromToken(dayWords[r].text), cols[c].start, cols[c].end, ws);
    if (row) rows.push(row);
  }
  return { layout: 'grid-rows', rows };
}

/** Days across the top, time-range labels down the left. */
function gridCols(words, lines) {
  const header = lines.find((l) => l.words.filter((w) => dayFromToken(w.text)).length >= 3);
  if (!header) return null;
  const dayCols = header.words.filter((w) => dayFromToken(w.text));
  const hdrSet = new Set(header.words);
  const colBands = bands(dayCols.map(xc));
  const firstX = Math.min(...dayCols.map((w) => w.x0));
  const timeRows = [];
  for (const l of lines) {
    if (l.y <= header.y) continue;
    const r = matchRanges(l.text)[0];
    if (!r) continue;
    const tw = wordsInSpan(l, r.index, r.length);
    if (Math.max(...tw.map(xc)) > firstX) continue; // time label must be on the left
    timeRows.push({ ...r, y: l.y, words: new Set(tw) });
  }
  if (timeRows.length < 1) return null;
  const rowBands = bands(timeRows.map((t) => t.y));
  const timeSet = new Set(timeRows.flatMap((t) => [...t.words]));
  const cells = new Map();
  for (const w of words) {
    if (hdrSet.has(w) || timeSet.has(w) || yc(w) <= header.y) continue;
    const r = rowBands.findIndex(([lo, hi]) => yc(w) >= lo && yc(w) < hi);
    const c = colBands.findIndex(([lo, hi]) => xc(w) >= lo && xc(w) < hi);
    if (r < 0 || c < 0) continue;
    const k = `${r}:${c}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(w);
  }
  const rows = [];
  for (const [k, ws] of cells) {
    const [r, c] = k.split(':').map(Number);
    ws.sort((a, b) => yc(a) - yc(b) || a.x0 - b.x0);
    const row = makeRow(dayFromToken(dayCols[c].text), timeRows[r].start, timeRows[r].end, ws);
    if (row) rows.push(row);
  }
  return { layout: 'grid-cols', rows };
}

/** "Monday  09:00-10:00 Maths (Room 101)" style lines. */
function listLayout(lines) {
  const rows = [];
  let day = null;
  for (const l of lines) {
    let text = l.text;
    let ws = l.words;
    const d = dayFromToken(l.words[0].text);
    if (d) {
      day = d;
      const cut = l.words[0].text.length;
      text = text.slice(cut).replace(/^[\s:\-–]+/, '');
      ws = ws.slice(1);
    }
    if (!day) continue;
    const lead = l.text.length - text.length;
    const ranges = matchRanges(text);
    ranges.forEach((r, i) => {
      const segStart = r.index + r.length;
      const segEnd = i + 1 < ranges.length ? ranges[i + 1].index : text.length;
      const segWords = ws.filter((_, j) => {
        const [a, b] = l.spans[l.words.indexOf(ws[j])];
        return a - lead >= segStart - 1 && b - lead <= segEnd + 1;
      });
      const row = makeRow(day, r.start, r.end, segWords);
      if (row) rows.push(row);
    });
  }
  return rows.length ? { layout: 'list', rows } : null;
}

/** Main entry. Returns { layout, rows, warnings }. Rows are sorted day, start. Never throws on junk input. */
export function parseTimetable(words) {
  const clean = words.filter((w) => w && typeof w.text === 'string' && w.text.trim());
  const lines = toLines(clean);
  const warnings = [];
  const res = gridCols(clean, lines) || gridRows(clean, lines) || listLayout(lines);
  if (!res || !res.rows.length) {
    return { layout: 'none', rows: [], warnings: ['Could not recognise a timetable layout. Add rows manually, or retake the photo straight-on with good light.'] };
  }
  res.rows.sort((a, b) => a.day - b.day || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  if (res.rows.some((r) => r.low)) warnings.push('Some rows have low OCR confidence (highlighted). Check them against your timetable.');
  warnings.push('Merged cells (a lab spanning two periods) appear once, in the first period. Adjust the end time if needed.');
  return { layout: res.layout, rows: res.rows, warnings };
}
