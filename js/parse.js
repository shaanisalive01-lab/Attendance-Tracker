// Timetable parser: OCR words (with boxes) -> rows. Pure; no DOM.
// Word: { text, x0, y0, x1, y1, conf }  (conf 0-100)
// Layouts: 'grid-rows' (days down the side, periods across), 'grid-cols' (days across, periods down), 'list'.

const DAY_TOKENS = {
  mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6, sun: 7, sunday: 7,
};
/** Fix the usual OCR slips in VTU-style course codes: "IBMATM101" -> "1BMATM101", "1BMATMI01" -> "1BMATM101". */
export function cleanCodes(text) {
  let changed = false;
  const out = text.split(/\s+/).map((tok) => {
    const bare = tok.replace(/^[“"'`‘]+|[”"'`’:;,.]+$/g, '');
    const m = /^[I1]B([A-Z]{2,6})([0-9OIl]{3})([a-z]?)$/i.exec(bare);
    if (!m) return tok;
    const tail = m[2].replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
    const fixed = `1B${m[1].toUpperCase()}${tail}${m[3]}`;
    if (fixed !== tok) changed = true;
    return fixed;
  }).join(' ');
  return { text: out, changed };
}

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

export function matchRanges(text) {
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

/** LG / LIB / Free / Library cells are free periods: they take a slot but are not classes. */
export const isFreeText = (t) => /^(lg|lib|free(\s+period)?|library)$/i.test(String(t).replace(/[^A-Za-z ]/g, '').trim());

/** Split a cell's text into subject / type / room. */
export function parseCell(raw) {
  if (isFreeText(raw)) return { subject: String(raw).replace(/[^A-Za-z ]/g, '').trim().toUpperCase(), type: 'free', room: '' };
  let text = raw.replace(/[|_\[\]{}¦]+/g, ' ').replace(/\s+/g, ' ').trim();
  let room = '';
  const rm = text.match(/\b(?:room|rm)\.?\s*[:\-]?\s*([A-Za-z]{0,3}-?\d{1,4}[A-Za-z]?)\b/i) || text.match(/\(([^)]*\d[^)]*)\)/);
  if (rm) { room = rm[1].trim(); text = text.replace(rm[0], ' ').replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim(); }
  const type = /\b(lab|laboratory|practical)\b/i.test(text) ? 'lab' : /\b(tutorial|tut)\b|\(T\)\s*$/i.test(text) ? 'tutorial' : 'theory';
  text = text.replace(/^[\s\-–:,"“”'‘’`]+|[\s\-–:,"“”'‘’`]+$/g, '');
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
export function parseTimetable(words, opts = {}) {
  const clean = levelWords(words.filter((w) => w && typeof w.text === 'string' && w.text.trim()), opts.tilt || 0);
  const lines = toLines(clean);
  const warnings = [];
  const res = (opts.source === 'pdf-text' ? pdfGrid(clean) : null) || stackedGrid(clean) || gridCols(clean, lines) || gridRows(clean, lines) || listLayout(lines);
  if (!res || !res.rows.length) {
    return { layout: 'none', rows: [], warnings: ['Could not recognise a timetable layout. Add rows manually, or retake the photo straight-on with good light.'] };
  }
  res.rows.sort((a, b) => a.day - b.day || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  if (res.layout === 'pdf-grid') {
    if (res.rows.some((r) => r.low)) warnings.push('Highlighted rows: periods with the same name next to each other (usually labs) were joined into one session. Split them if each period counts separately.');
  } else {
    if (res.rows.some((r) => r.low)) warnings.push('Some rows have low OCR confidence (highlighted). Check them against your timetable.');
    warnings.push('Merged cells (a lab spanning two periods) appear once, in the first period. Adjust the end time if needed.');
  }
  return { layout: res.layout, rows: res.rows, warnings, columns: res.columns, unplaced: res.unplaced || [] };
}

// =====================================================================================
// Stacked-header grids (e.g. "09.00 AM / to / 09.55 AM" over three lines), tilt levelling,
// merged cells, and an optional legend table that maps short names to course titles.
// =====================================================================================

const TIME_TOK = /^(\d{1,2})[.:]?(\d{2})$/;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const alnum = (s) => /[A-Za-z0-9]/.test(s);

/** Rotate word boxes so a text line with this slope (dy/dx) becomes horizontal. */
export function levelWords(words, slope) {
  if (!slope || Math.abs(slope) < 1e-4) return words;
  const th = Math.atan(slope), c = Math.cos(th), s = Math.sin(th);
  return words.map((w) => {
    const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2, hw = (w.x1 - w.x0) / 2, hh = (w.y1 - w.y0) / 2;
    const nx = cx * c + cy * s, ny = -cx * s + cy * c;
    return { ...w, x0: nx - hw, x1: nx + hw, y0: ny - hh, y1: ny + hh };
  });
}

function timeTokens(words) {
  const out = [];
  for (const w of words) {
    const m = TIME_TOK.exec(w.text);
    if (!m || Number(m[2]) > 59) continue;
    const h = w.y1 - w.y0;
    const ap = words.find((o) => o !== w && /^[AP]\.?M\.?$/i.test(o.text) && Math.abs(yc(o) - yc(w)) < h * 0.7 && o.x0 - w.x1 > -h * 0.3 && o.x0 - w.x1 < h * 2.2);
    out.push({ h: Number(m[1]), m: m[2], ampm: ap ? ap.text : '', xc: xc(w), yc: yc(w), w: w.x1 - w.x0, words: ap ? [w, ap] : [w] });
  }
  return out;
}

function clusterBy(items, key, tol) {
  const sorted = [...items].sort((a, b) => key(a) - key(b));
  const groups = [];
  for (const it of sorted) {
    const g = groups[groups.length - 1];
    if (g && key(it) - g.mean < tol) { g.items.push(it); g.mean = g.items.reduce((s, v) => s + key(v), 0) / g.items.length; } else groups.push({ items: [it], mean: key(it) });
  }
  return groups;
}

/** Header cells whose start/end times are stacked vertically. Returns [{xc,start,end}] or null. */
function stackedColumns(words, firstDayY) {
  const lineH = median(words.map((w) => w.y1 - w.y0)) || 12;
  const above = timeTokens(words).filter((t) => t.yc < firstDayY - lineH * 0.5);
  if (above.length < 4) return null;
  const bottom = Math.max(...above.map((t) => t.yc));
  const header = above.filter((t) => t.yc > bottom - lineH * 7);
  const tol = Math.max(median(header.map((t) => t.w)) * 0.55, lineH * 1.5);
  const groups = clusterBy(header, (t) => t.xc, tol);
  const top = Math.min(...header.map((t) => t.yc)), bot = Math.max(...header.map((t) => t.yc));
  const mid = (top + bot) / 2;
  const cols = groups.map((g) => {
    const toks = g.items.sort((a, b) => a.yc - b.yc).map((t) => ({ t, hhmm: toHHMM(t.h, t.m, t.ampm) })).filter((x) => x.hhmm);
    let start = null, end = null;
    if (toks.length >= 2) { start = toks[0].hhmm; end = toks[toks.length - 1].hhmm; }
    else if (toks.length === 1) { if (toks[0].t.yc < mid) start = toks[0].hhmm; else end = toks[0].hhmm; }
    return { xc: g.mean, start, end };
  });
  if (cols.length < 3) return null;
  // chain: a column's start is the previous column's end, and vice versa
  for (let i = 0; i < cols.length; i++) {
    if (!cols[i].start && i > 0 && cols[i - 1].end) cols[i].start = cols[i - 1].end;
    if (!cols[i].end && i + 1 < cols.length && cols[i + 1].start) cols[i].end = cols[i + 1].start;
  }
  const topRow = header.filter((t) => t.yc < mid);
  let slope = 0;
  if (topRow.length >= 3) {
    const mx = topRow.reduce((a, t) => a + t.xc, 0) / topRow.length, my = topRow.reduce((a, t) => a + t.yc, 0) / topRow.length;
    const den = topRow.reduce((a, t) => a + (t.xc - mx) ** 2, 0);
    slope = den ? topRow.reduce((a, t) => a + (t.xc - mx) * (t.yc - my), 0) / den : 0;
  }
  const good = cols.filter((c) => c.start && c.end && c.start < c.end);
  good.slope = slope;
  return good;
}

const BREAKISH = /^(tea|lunch|break|recess|interval|short)(\s+(break|time))?$/i;

/** Group the words of a region into phrases: same line, small gaps; then stack lines that sit directly under each other. */
function phrases(words) {
  const lineH = median(words.map((w) => w.y1 - w.y0)) || 12;
  const lines = toLines(words.filter((w) => alnum(w.text) || /^[\/&()+]+$/.test(w.text)));
  const out = [];
  for (const l of lines) {
    let cur = null;
    for (const w of l.words) {
      if (cur && (w.x0 - cur.x1 < lineH * 2.4 || w.text === '/' || cur.words[cur.words.length - 1].text === '/')) { cur.words.push(w); cur.x1 = Math.max(cur.x1, w.x1); cur.y0 = Math.min(cur.y0, w.y0); cur.y1 = Math.max(cur.y1, w.y1); }
      else { cur = { words: [w], x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1 }; out.push(cur); }
    }
  }
  // merge a phrase into the one directly above when they overlap horizontally and the vertical gap is small
  out.sort((a, b) => a.y0 - b.y0);
  const merged = [];
  for (const p of out) {
    const above = merged.find((q) => p.y0 - q.y1 < -1e9 && p.y0 >= q.y0 && Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > 0.5 * Math.min(p.x1 - p.x0, q.x1 - q.x0));
    if (above) { above.words.push(...p.words); above.x0 = Math.min(above.x0, p.x0); above.x1 = Math.max(above.x1, p.x1); above.y1 = Math.max(above.y1, p.y1); } else merged.push(p);
  }
  return merged.map((p) => ({ ...p, text: p.words.map((w) => w.text).join(' '), conf: Math.round(meanConf(p.words.filter((w) => alnum(w.text)))) }));
}

function stackedGrid(words) {
  const dayWords = words.filter((w) => dayFromToken(w.text) && w.text.replace(/[^A-Za-z]/g, '').length >= 3);
  if (dayWords.length < 2) return null;
  // the day labels form a column: keep those whose x centre is close to the median
  const mx = median(dayWords.map(xc)), tolX = 3 * (median(dayWords.map((w) => w.x1 - w.x0)) || 40);
  const labels = dayWords.filter((w) => Math.abs(xc(w) - mx) < tolX).sort((a, b) => yc(a) - yc(b));
  if (labels.length < 2) return null;
  const cols = stackedColumns(words, labels[0].y0);
  if (!cols || cols.length < 3) return null;
  cols.sort((a, b) => a.xc - b.xc);
  const labelRight = Math.max(...labels.map((w) => w.x1));
  const firstColX = cols[0].xc, colW = median(cols.slice(1).map((c, i) => c.xc - cols[i].xc)) || 100;
  const tableLeft = labelRight + (firstColX - colW / 2 - labelRight) * 0.5;
  const labelSet = new Set(labels);
  const rowCentres = labels.map(yc);
  const pitch = median(rowCentres.slice(1).map((c, i) => c - rowCentres[i])) || 40;
  const body = words.filter((w) => !labelSet.has(w) && yc(w) > rowCentres[0] - pitch * 0.5 && xc(w) > tableLeft);
  const lastX = cols[cols.length - 1].xc + colW * 0.7;

  // Match cells to day rows. Photos have perspective, so a cell's height only roughly follows its row, but the
  // table itself guarantees one thing: inside a column the cells appear in the same top-to-bottom order as the days.
  // So per column we choose the cheapest assignment of cells to days that keeps that order (a small DP).
  const slope = cols.slope || 0;
  const items = [];
  for (const p of phrases(body)) {
    const text = p.text.replace(/[|_\[\]{}¦]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (BREAKISH.test(text) || text.replace(/[^A-Za-z0-9]/g, '').length < 2) continue;
    const pcx = (p.x0 + p.x1) / 2, pcy = (p.y0 + p.y1) / 2;
    if (pcx > lastX) { items.push({ p, text, pcx, pcy, far: true }); continue; }
    let covered = cols.map((c, i) => [c, i]).filter(([c]) => c.xc >= p.x0 - colW * 0.18 && c.xc <= p.x1 + colW * 0.18).map(([, i]) => i);
    if (!covered.length) covered = [nearest(cols, pcx, (c) => c.xc)];
    items.push({ p, text, pcx, pcy, first: Math.min(...covered), last: Math.max(...covered) });
  }
  const R = labels.length, SKIP = pitch * 0.7, MAXD = pitch * 0.62;
  const groups = new Map();
  for (const it of items) { const k = it.far ? 'far' : it.first; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  for (const g of groups.values()) g.sort((a, b) => a.pcy - b.pcy);
  const solve = (lines) => {
    const assign = new Map();
    for (const [k, g] of groups) {
      const cx = k === 'far' ? lastX : cols[k].xc;
      const pred = lines.map((l) => l.a + l.b * cx);
      // f[i][r]: best cost with the first i cells decided and rows 0..r-1 available for the rest
      const n = g.length, INF = 1e18;
      const f = Array.from({ length: n + 1 }, () => new Array(R + 1).fill(INF)), from = Array.from({ length: n + 1 }, () => new Array(R + 1).fill(null));
      f[0][0] = 0;
      for (let i = 0; i < n; i++) for (let r = 0; r <= R; r++) {
        if (f[i][r] >= INF) continue;
        if (f[i][r] + SKIP < f[i + 1][r]) { f[i + 1][r] = f[i][r] + SKIP; from[i + 1][r] = { r, skip: true }; }
        for (let q = r; q < R; q++) {
          const d = Math.abs(g[i].pcy - pred[q]);
          if (d > MAXD) continue;
          if (f[i][r] + d < f[i + 1][q + 1]) { f[i + 1][q + 1] = f[i][r] + d; from[i + 1][q + 1] = { r, row: q }; }
        }
      }
      let r = f[n].indexOf(Math.min(...f[n]));
      for (let i = n; i > 0; i--) { const st = from[i][r]; if (!st.skip) assign.set(g[i - 1], st.row); r = st.r; }
    }
    return assign;
  };
  // Each row is a line y = a + b*x. Start from the day label and the header's slope, then re-fit every row's own line
  // from the cells assigned to it and match again (perspective makes each row tilt a little differently).
  let lines = labels.map((lab) => ({ a: yc(lab) - slope * xc(lab), b: slope }));
  let assign = solve(lines);
  for (let iter = 0; iter < 3; iter++) {
    const fits = labels.map((lab, r) => {
      const pts = [[xc(lab), yc(lab)], ...[...assign].filter(([it, row]) => row === r && !it.far).map(([it]) => [it.pcx, it.pcy])];
      const n = pts.length, mx = pts.reduce((x, p) => x + p[0], 0) / n, my = pts.reduce((x, p) => x + p[1], 0) / n;
      const den = pts.reduce((x, p) => x + (p[0] - mx) ** 2, 0);
      if (n < 4 || den < 1) return null;
      const b = Math.max(-0.05, Math.min(0.02, pts.reduce((x, p) => x + (p[0] - mx) * (p[1] - my), 0) / den));
      return { a: my - b * mx, b };
    });
    const known = fits.filter(Boolean);
    const medB = known.length ? median(known.map((f) => f.b)) : slope;
    lines = labels.map((lab, r) => fits[r] || { a: yc(lab) - medB * xc(lab), b: medB });
    assign = solve(lines);
  }
  const rows = [], unplaced = [];
  for (const it of items) {
    if (!assign.has(it)) continue;
    const lab = labels[assign.get(it)];
    if (it.far) { unplaced.push({ day: dayFromToken(lab.text), text: it.text, reason: 'to the right of the last period whose time could be read' }); continue; }
    const cleaned = cleanCodes(it.text);
    const cell = parseCell(cleaned.text);
    const row = makeRow(dayFromToken(lab.text), cols[it.first].start, cols[it.last].end, it.p.words);
    if (!row) continue;
    row.subject = cell.subject; row.type = cell.type; row.room = cell.room; row.cols = [it.first, it.last];
    if (cleaned.changed) row.flags.push('course code tidied after OCR, please check');
    if (it.last > it.first) { row.flags.push(`spans ${it.last - it.first + 1} periods, check the end time`); row.low = true; }
    rows.push(row);
  }
  return { layout: 'grid-stacked', rows, columns: cols, unplaced };
}

/** True for labels like "Tea Break", "LUNCH", "Short break" that are not classes. */
export const isBreakText = (t) => { const x = String(t).replace(/[|_\s]+/g, ' ').trim(); return BREAK_RE.test(x) || BREAKISH.test(x); };

// =====================================================================================
// PDF text layer (exact positions, no OCR). Word processors wrap narrow cells mid-word, so one cell such as
// "1BCHEM102" arrives as "1BCH" / "EM10" / "2" on three lines. Rebuild each cell from its stacked pieces.
// =====================================================================================

/** Join the stacked pieces of one cell. Short trailing pieces ("0", "M", "07") continue the previous word. */
export function joinFragments(parts) {
  let s = '';
  for (const t of parts) {
    if (!s) { s = t; continue; }
    const first = t.split(' ')[0];
    const glue = ((/^\d{1,2}$/.test(t) || /^[A-Za-z]$/.test(t)) && /[A-Za-z0-9]$/.test(s)) || (/^\d{1,2}$/.test(first) && /[:.]\d$/.test(s));
    s += glue ? t : ` ${t}`;
  }
  const compact = s.replace(/\s+/g, '');
  const m = /^(1B[A-Z]{2,6}\d{3}[A-Za-z]?)(\(T\))?$/i.exec(compact);
  if (m) return m[1].toUpperCase() + (m[2] ? ' (T)' : '');
  return s.replace(/\s+/g, ' ').trim();
}

function pdfGrid(words) {
  if (!words.length) return null;
  const lineH = median(words.map((w) => w.y1 - w.y0)) || 10;
  // 1. day labels: single words in the left-most column
  const dayW = words.filter((w) => dayFromToken(w.text)).sort((a, b) => a.x0 - b.x0);
  if (dayW.length < 2) return null;
  const leftX = median(dayW.map((w) => w.x0));
  const labels = dayW.filter((w) => Math.abs(w.x0 - leftX) < lineH * 2).map((w) => ({ text: w.text, y: (w.y0 + w.y1) / 2, w })).sort((a, b) => a.y - b.y);
  if (labels.length < 2) return null;
  const labelWords = new Set(labels.map((l) => l.w));
  const pitch = median(labels.slice(1).map((l, i) => l.y - labels[i].y)) || lineH * 6;
  const gridBottom = labels[labels.length - 1].y + pitch - lineH;
  // 2. only the grid area counts, so a legend table underneath does not disturb the columns
  const gridWords = words.filter((w) => !labelWords.has(w) && (w.y0 + w.y1) / 2 < gridBottom);
  // 3. columns: the header row of start times gives each column's left edge exactly (PDF word widths include
  //    trailing spaces, so gaps between words are not reliable). Fall back to clustering word starts.
  const timeLike = (t) => /^\d{1,2}[:.]\d{0,2}$/.test(t);
  const headWords = gridWords.filter((w) => (w.y0 + w.y1) / 2 < labels[0].y - lineH * 0.5);
  const timeLine = toLines(headWords).find((l) => l.words.filter((w) => timeLike(w.text) && w.x0 > leftX + lineH * 3).length >= 3);
  let colX;
  if (timeLine) colX = timeLine.words.filter((w) => timeLike(w.text) && w.x0 > leftX + lineH * 3).map((w) => w.x0).sort((a, b) => a - b);
  else {
    colX = [];
    for (const x of gridWords.filter((w) => w.x0 > leftX + lineH * 3).map((w) => w.x0).sort((a, b) => a - b)) if (!colX.length || x - colX[colX.length - 1] > lineH * 2.5) colX.push(x);
  }
  const colOf = (x) => { let k = -1; colX.forEach((c, i) => { if (x >= c - lineH * 0.5) k = i; }); return k; };
  const cellText = (ws) => joinFragments(toLines(ws).map((l) => l.words.map((w) => w.text).join(' ')));
  // 4. header: everything above the first day, per column
  const cols = colX.map((x, i) => {
    const r = matchRanges(cellText(headWords.filter((w) => colOf(w.x0) === i)))[0];
    return r ? { start: r.start, end: r.end } : null;
  });
  if (cols.filter(Boolean).length < 2) return null;
  // 5. cells: rows run from one day label down to the next
  const rows = [];
  labels.forEach((lab, r) => {
    const lo = lab.y - lineH, hi = r + 1 < labels.length ? labels[r + 1].y - lineH : lab.y + pitch - lineH;
    const day = dayFromToken(lab.text);
    const cells = [];
    cols.forEach((c, i) => {
      if (!c) return;
      const text = cellText(gridWords.filter((w) => { const y = (w.y0 + w.y1) / 2; return y >= lo && y < hi && colOf(w.x0) === i; }));
      if (!text || isBreakText(text)) return;
      cells.push({ i, text });
    });
    // identical text in neighbouring periods = one session spread over them (typical for labs)
    const merged = [];
    for (const c of cells) {
      const prev = merged[merged.length - 1];
      const nextValid = prev ? cols.findIndex((x, k) => k > prev.last && x) : -1;
      if (prev && prev.text.toLowerCase() === c.text.toLowerCase() && nextValid === c.i) { prev.last = c.i; prev.n += 1; } else merged.push({ ...c, last: c.i, n: 1 });
    }
    for (const m of merged) {
      const cell = parseCell(m.text);
      if (!cell.subject) continue;
      const flags = m.n > 1 ? [`joined ${m.n} periods with the same name into one session, split it if each period counts separately`] : [];
      rows.push({ day, start: cols[m.i].start, end: cols[m.last].end, subject: cell.subject, type: cell.type, room: cell.room, conf: 100, low: flags.length > 0, flags });
    }
  });
  return rows.length ? { layout: 'pdf-grid', rows, unplaced: [], } : null;
}

export { toLines };
