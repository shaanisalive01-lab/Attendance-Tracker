// Reads a college attendance report (PDF text or OCR words) into per-course totals.
// It looks for a table whose header names the columns (Total/Held/Conducted, Present/Attended, Absent, %),
// then reads each row by those column positions. Every row is checked against the report's own percentage.
import { toLines, cleanCodes } from './parse.js';
import { isISODate } from './dates.js';

const HELD = /^(total|held|conducted|delivered)$/i;
const ATT = /^(present|attended)$/i;
const ABS = /^absent$/i;
const CODE_HDR = /^code$/i;
const NAME_HDR = /^(course|subject)$/i;
const NUM = /^\d{1,4}(\.\d+)?%?$/;
const CODE_RE = /^1?[A-Z]{2,6}\d{3}[A-Z]?$/;

const xc = (w) => (w.x0 + w.x1) / 2;
const toISO = (d, m, y) => { const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return isISODate(s) ? s : null; };

/** Find the date the report runs up to: the end of "dd-mm-yyyy to dd-mm-yyyy", else "Printed on dd-mm-yyyy". */
export function reportDate(text) {
  const range = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\s*(?:to|-|–)\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/i.exec(text);
  if (range) return toISO(range[4], range[5], range[6]);
  const printed = /(?:printed on|as on|date)\s*:?\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/i.exec(text);
  return printed ? toISO(printed[1], printed[2], printed[3]) : null;
}

/** Returns { rows:[{code,name,held,attended,pct,ok,flags}], asOf, warnings }. Never throws. */
export function parseAttendanceReport(words) {
  const ws = words.filter((w) => w && typeof w.text === 'string' && w.text.trim());
  const lines = toLines(ws);
  const allText = lines.map((l) => l.text).join('\n');
  const asOf = reportDate(allText);
  const warnings = [];

  // header: a line with both a held-type and an attended-type column name
  let header = null;
  for (const l of lines) {
    const held = l.words.find((w) => HELD.test(w.text));
    const atts = l.words.filter((w) => ATT.test(w.text));
    if (!held || !atts.length) continue;
    const isPctWord = (w) => { const i = l.words.indexOf(w); const nx = l.words[i + 1]; return /%/.test(w.text) || (nx && /^%$/.test(nx.text)); };
    const att = atts.find((w) => !isPctWord(w));
    if (!att) continue;
    const pct = l.words.find((w) => /%|percent/i.test(w.text)) || atts.find(isPctWord);
    const absent = l.words.find((w) => ABS.test(w.text));
    const code = l.words.find((w) => CODE_HDR.test(w.text));
    const name = l.words.find((w) => NAME_HDR.test(w.text));
    header = { line: l, held: held.x0, att: att.x0, pct: pct ? pct.x0 : null, absent: absent ? absent.x0 : null, code: code ? code.x0 : null, name: name ? name.x0 : null };
  }
  if (!header) return { rows: [], asOf, warnings: ['Could not find a table with “Total/Held” and “Present/Attended” columns. Upload the page with the course-wise summary.'] };

  const numCols = [['held', header.held], ['att', header.att], ['absent', header.absent], ['pct', header.pct]].filter(([, x]) => x != null);
  const firstNumX = Math.min(...numCols.map(([, x]) => x));
  const below = lines.filter((l) => l.y > header.line.y);
  // a data row is a line with numbers under the held and attended columns
  const dataLines = [];
  for (const l of below) {
    const nums = {};
    for (const w of l.words) {
      if (!NUM.test(w.text) || w.x0 < firstNumX - 20) continue;
      let best = null, bd = Infinity;
      for (const [k, x] of numCols) { const d = Math.abs(w.x0 - x); if (d < bd) { bd = d; best = k; } }
      if (best && nums[best] == null) nums[best] = parseFloat(w.text);
    }
    if (nums.held != null && nums.att != null) dataLines.push({ l, nums });
    if (dataLines.length && /^total$/i.test(l.words[0]?.text || '') && nums.held != null) break;
  }
  const nameX = header.name ?? (header.code != null ? header.code + 60 : 0);
  const lastY = dataLines.length ? dataLines[dataLines.length - 1].l.y + 40 : header.line.y;
  // Wrapped names sit above and below their row's numbers. Group each column's text lines into blocks
  // (lines close together belong to one cell), then give each block to the row whose numbers it surrounds.
  const blocks = (fromX, toX) => {
    const ls = below.filter((l) => l.y <= lastY).map((l) => ({ y: l.y, text: l.words.filter((w) => xc(w) >= fromX && xc(w) < toX && !NUM.test(w.text)).map((w) => w.text).join(' ') })).filter((l) => l.text);
    const gaps = ls.slice(1).map((l, i) => l.y - ls[i].y).sort((a, b) => a - b);
    const step = gaps.length ? gaps[0] : 12; // tightest spacing = lines wrapped inside one cell
    const isRowY = (y) => dataLines.some((d) => Math.abs(d.l.y - y) < 1);
    const out = [];
    for (const l of ls) {
      const b = out[out.length - 1];
      const twoRows = b && isRowY(l.y) && b.lines.some((x) => isRowY(x.y)); // one cell never spans two rows of numbers
      if (b && !twoRows && l.y - b.max <= step * 1.25) { b.lines.push(l); b.max = l.y; } else out.push({ lines: [l], min: l.y, max: l.y });
    }
    const byRow = dataLines.map(() => []);
    for (const b of out) {
      let k = dataLines.findIndex((d) => d.l.y >= b.min - 2 && d.l.y <= b.max + 2);
      if (k < 0) { let bd = Infinity; dataLines.forEach((d, i) => { const dist = Math.abs(d.l.y - (b.min + b.max) / 2); if (dist < bd) { bd = dist; k = i; } }); }
      if (k >= 0) byRow[k].push(...b.lines.map((l) => l.text));
    }
    return byRow.map((t) => t.join(' ').replace(/\s+/g, ' ').trim());
  };
  const codeCells = header.code != null ? blocks(-Infinity, nameX - 5) : dataLines.map(() => '');
  const nameCells = blocks(header.code != null ? nameX - 5 : -Infinity, firstNumX - 10);
  const rows = [];
  dataLines.forEach((d, i) => {
    const codeText = codeCells[i], nameText = nameCells[i];
    if (/^total$/i.test(codeText) || /^total$/i.test(nameText) || (!codeText && /^total/i.test(nameText))) return;
    const cleaned = cleanCodes(codeText.replace(/\s+/g, '')).text;
    const code = CODE_RE.test(cleaned) ? cleaned : '';
    const name = code ? nameText : (nameText || codeText);
    const held = Math.round(d.nums.held), attended = Math.round(d.nums.att);
    const flags = [];
    if (attended > held) flags.push('attended is more than held');
    if (d.nums.absent != null && held - attended !== Math.round(d.nums.absent)) flags.push('absent count does not add up');
    if (d.nums.pct != null && held > 0 && Math.abs((attended * 100) / held - d.nums.pct) > 0.6) flags.push('percentage does not match the counts');
    rows.push({ code, name: name || code || 'Unnamed course', held, attended, pct: d.nums.pct ?? (held ? (attended * 100) / held : null), ok: flags.length === 0, flags });
  });
  if (!rows.length) warnings.push('Found the table header but no course rows under it.');
  if (rows.some((r) => !r.ok)) warnings.push('Some rows do not add up (highlighted). Compare them with the report before saving.');
  return { rows, asOf, warnings };
}

/** Best guess of the app subject for a report row: same code, a near-identical code, or a name match. */
export function guessSubject(row, subjects) {
  const norm = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const code = norm(row.code || '');
  const lev = (a, b) => { const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array(n).fill(0)]); for (let j = 1; j <= n; j++) d[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; };
  if (code) {
    const exact = subjects.find((s) => norm(s.name) === code || norm(s.name).startsWith(code));
    if (exact) return { id: exact.id, how: 'same code' };
    const near = subjects.filter((s) => /\d{3}/.test(s.name) && lev(norm(s.name), code) <= 1);
    if (near.length === 1) return { id: near[0].id, how: 'similar code' };
  }
  const name = norm(row.name || '');
  const byName = subjects.find((s) => norm(s.name) && name && (norm(s.name) === name));
  return byName ? { id: byName.id, how: 'same name' } : null;
}
