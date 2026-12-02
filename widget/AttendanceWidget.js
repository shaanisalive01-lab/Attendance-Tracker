// Attendance widget for the Scriptable app (https://scriptable.app).
// Reads attendance-widget.json from Scriptable's iCloud folder, which the Attendance Tracker app exports
// (Menu > Widget > Save widget data). Nothing is sent anywhere; the widget only reads that one file.
// Supports small, medium, large and lock screen widgets.

const FILE_NAME = 'attendance-widget.json';
const STALE_AFTER_DAYS = 1;

// ---------- pure helpers (also unit tested outside Scriptable) ----------
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function fmtTime(t) {
  let h = Number(t.slice(0, 2));
  const ap = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}:${t.slice(3, 5)}${ap}`;
}

/** Classes that still matter: not cancelled/holiday, and (today and not finished) or later days. Sorted. */
function pickUpcoming(data, now) {
  const today = isoDate(now), t = hhmm(now);
  return (data.classes || [])
    .filter((c) => c.status !== 'C' && c.status !== 'H')
    .filter((c) => c.date > today || (c.date === today && c.end > t))
    .sort((a, b) => (a.date + a.start < b.date + b.start ? -1 : 1));
}

/** Subjects with data, worst first. */
function lowestSubjects(data) {
  return (data.subjects || []).filter((s) => s.held > 0 && s.pct !== null).sort((a, b) => a.pct - b.pct);
}

function dayLabel(date, now) {
  const today = isoDate(now);
  if (date === today) return 'Today';
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (date === isoDate(tomorrow)) return 'Tomorrow';
  const d = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
}

function ageDays(data, now) {
  return Math.floor((now - new Date(data.generatedAt)) / 86400000);
}

const STATUS_HEX = {
  green: ['#15803d', '#4ade80'], amber: ['#b45309', '#fbbf24'], red: ['#b91c1c', '#f87171'], none: ['#57534e', '#a8a29e'],
};

// ---------- Scriptable UI ----------
function dyn(light, dark) { return Color.dynamic(new Color(light), new Color(dark)); }
const C = {
  bg: () => dyn('#f6f6f5', '#111110'),
  text: () => dyn('#1a1a19', '#ececea'),
  muted: () => dyn('#5a5a56', '#a3a29d'),
  accent: () => dyn('#0f766e', '#2dd4bf'),
  status: (s) => dyn(...(STATUS_HEX[s] || STATUS_HEX.none)),
};

function text(parent, str, size, weight, color, opts = {}) {
  const t = parent.addText(String(str));
  t.font = weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color || C.text();
  t.lineLimit = opts.lines || 1;
  t.minimumScaleFactor = opts.scale || 0.8;
  return t;
}

function classRow(parent, c, now, showDay) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.spacing = 8;
  const when = row.addStack();
  when.size = new Size(showDay ? 62 : 50, 0);
  text(when, showDay ? `${dayLabel(c.date, now)} ${fmtTime(c.start)}` : fmtTime(c.start), 12, 'regular', C.muted(), { scale: 0.7 });
  const name = text(row, c.subject, 14, 'semibold', C.text(), { scale: 0.7 });
  name.layoutHorizontally && name.layoutHorizontally();
  if (c.room) { row.addSpacer(); text(row, c.room, 12, 'regular', C.muted()); }
}

function subjectRow(parent, s) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.spacing = 6;
  text(row, s.name, 13, 'regular', C.text(), { scale: 0.7 });
  row.addSpacer();
  text(row, `${Math.round(s.pct)}%`, 13, 'semibold', C.status(s.status));
}

function footer(w, data, now) {
  const age = ageDays(data, now);
  w.addSpacer(null);
  text(w, age >= STALE_AFTER_DAYS ? `Updated ${age}d ago. Open the app to refresh` : `Target ${data.threshold}%`, 10, 'regular', age >= STALE_AFTER_DAYS ? C.status('amber') : C.muted());
}

function emptyWidget(message) {
  const w = new ListWidget();
  w.backgroundColor = C.bg();
  text(w, 'Attendance', 14, 'semibold', C.text());
  w.addSpacer(6);
  text(w, message, 12, 'regular', C.muted(), { lines: 6 });
  return w;
}

function buildLock(family, data, now) {
  const w = new ListWidget();
  const next = pickUpcoming(data, now)[0];
  const low = lowestSubjects(data)[0];
  if (family === 'accessoryInline') {
    text(w, next ? `${fmtTime(next.start)} ${next.subject}` : 'No more classes', 12);
  } else if (family === 'accessoryCircular') {
    text(w, low ? `${Math.round(low.pct)}%` : '–', 18, 'semibold', null, { scale: 0.6 });
  } else {
    text(w, next ? `${dayLabel(next.date, now)} ${fmtTime(next.start)}` : 'No more classes', 12, 'semibold');
    if (next) text(w, next.subject, 13);
    if (low) text(w, `Lowest: ${low.name} ${Math.round(low.pct)}%`, 11, 'regular', null, { scale: 0.7 });
  }
  return w;
}

function buildHome(family, data, now) {
  const w = new ListWidget();
  w.backgroundColor = C.bg();
  w.setPadding(14, 14, 12, 14);
  if (data.appUrl) w.url = data.appUrl;
  const up = pickUpcoming(data, now);
  const low = lowestSubjects(data);
  const small = family === 'small';
  const nClasses = small ? 1 : family === 'large' ? 5 : 3;
  const nSubjects = small ? 1 : family === 'large' ? 6 : 3;

  text(w, up.length ? (up[0].date === isoDate(now) ? 'Next up' : dayLabel(up[0].date, now)) : 'Classes', 11, 'regular', C.accent());
  w.addSpacer(2);
  if (!up.length) text(w, 'No more classes', 14, 'semibold', C.text());
  up.slice(0, nClasses).forEach((c) => {
    if (small) { text(w, c.subject, 15, 'semibold', C.text(), { lines: 2 }); text(w, `${fmtTime(c.start)}${c.room ? ' · ' + c.room : ''}`, 12, 'regular', C.muted()); }
    else classRow(w, c, now, c.date !== isoDate(now));
  });

  if (low.length) {
    w.addSpacer(small ? 8 : 10);
    text(w, small ? 'Lowest' : 'Attendance', 11, 'regular', C.accent());
    w.addSpacer(2);
    low.slice(0, nSubjects).forEach((s) => subjectRow(w, s));
  }
  footer(w, data, now);
  return w;
}

async function readData() {
  const fm = FileManager.iCloud();
  const path = fm.joinPath(fm.documentsDirectory(), FILE_NAME);
  if (!fm.fileExists(path)) return { error: `No data yet. In the app open Menu, Widget, Save widget data, and save ${FILE_NAME} into the Scriptable folder in iCloud Drive.` };
  await fm.downloadFileFromiCloud(path);
  try {
    const data = JSON.parse(fm.readString(path));
    if (data.app !== 'attendance-tracker-widget' || data.v !== 1) return { error: 'That file is not widget data from the Attendance app.' };
    return { data };
  } catch (e) {
    return { error: 'The widget data file could not be read. Save it again from the app.' };
  }
}

async function main() {
  const now = new Date();
  const { data, error } = await readData();
  const family = config.widgetFamily || 'medium';
  let w;
  if (error) w = emptyWidget(error);
  else if (family.indexOf('accessory') === 0) w = buildLock(family, data, now);
  else w = buildHome(family, data, now);
  w.refreshAfterDate = new Date(now.getTime() + 15 * 60 * 1000);
  if (config.runsInWidget) Script.setWidget(w);
  else if (family === 'small') await w.presentSmall();
  else if (family === 'large') await w.presentLarge();
  else await w.presentMedium();
  Script.complete();
}

if (typeof module !== 'undefined' && module.exports) module.exports = { pickUpcoming, lowestSubjects, dayLabel, ageDays, fmtTime, buildHome, buildLock, emptyWidget, readData };
else main();
