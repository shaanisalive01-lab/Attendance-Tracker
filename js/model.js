// State shape, derived data (instances, totals) and import validation. Pure functions only.
import { eachDate, isISODate, timeToMin, weekday } from './dates.js';
import { validateProfile, hasProfile } from './profile.js';

export const SCHEMA_VERSION = 1;
// Backup files are stamped 2 since exams were added: app versions from before that refuse them with a clear
// error instead of importing them and silently dropping the exams. Version 1 files still import.
export const BACKUP_VERSION = 2;
export const THRESHOLDS = [65, 75, 85];
/** Colours a subject can be given in Settings. The names map to CSS colours. */
export const PALETTE = ['orange', 'blue', 'mint', 'coral', 'butter', 'sky', 'lime', 'pink'];
export const TYPES = ['theory', 'lab', 'tutorial'];
export const FREE = 'free'; // a free period (LG, LIB, ...): has a time slot but no subject and is never counted
export const APP_ID = 'attendance-tracker';

/*
 State:
 { version, settings:{threshold, semStart, semEnd},
   subjects:[{id,name}],
   template:[{id,subjectId,day(1-7),start:'HH:MM',end,type,room, label?}],  // type 'free' = free period (subjectId '', label e.g. 'LIB')
   opening:{[subjectId]:{attended,held,asOf|null}},   // manual balances
   logs:{ 'YYYY-MM-DD|slotId': {sid, st:'A'|'M'|'C'} },  // logged classes; C = cancelled (counts as nothing)
   holidays:{date:label}, extras:[...] }
*/
export const emptyState = () => ({
  version: SCHEMA_VERSION,
  settings: { threshold: 75, semStart: null, semEnd: null, eligibleAt: null, lastBackup: null, backupSnooze: null },
  subjects: [], template: [], opening: {}, logs: {},
  holidays: {},  // { 'YYYY-MM-DD': 'label' } whole-day no-class
  extras: [],    // one-off classes: {id,date,subjectId,start,end,type,room}
  exams: [],     // {id,kind,series,title,code,subjectId,date,start,end,readiness(0-4)}
  targets: {},   // own attendance target per subject: {subjectId: percent}; others use settings.threshold
  grades: [],    // semesters for the grade calculator: [{id,name,rows:[{subject,credits,gp}]}]
  plans: {},     // study to-do per day: {'YYYY-MM-DD': {tasks:[{id,text,sid,mins,done}]}}
});

export const newId = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
/** The attendance target for one subject: its own if set, else the default. */
export const targetFor = (state, sid) => state.targets?.[sid] ?? state.settings.threshold;
/** The subject's chosen colour, else a stable one from its position in the list. */
export function colorFor(state, sid) {
  const i = state.subjects.findIndex((s) => s.id === sid);
  const own = state.subjects[i]?.color;
  return PALETTE.includes(own) ? own : PALETTE[Math.max(0, i) % PALETTE.length];
}
export const logKey = (date, slotId) => `${date}|${slotId}`;

/** Deterministic slot ids so re-saving an unchanged timetable keeps existing logs attached. */
export function assignSlotIds(slots) {
  const seen = new Map();
  return slots.map((s) => {
    const base = `d${s.day}_${s.start.replace(':', '')}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return { ...s, id: n === 1 ? base : `${base}_${n}` };
  });
}

const sortInst = (a, b) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : timeToMin(a.start) - timeToMin(b.start) || a.slotId.localeCompare(b.slotId);

/**
 * Dated class instances between from..to (inclusive); sorted by date then start.
 * Template classes are clipped to the semester; one-off extras are not.
 * Free periods are left out unless opts.free is true (so they are never counted anywhere).
 * status: 'A' | 'M' | 'C' (cancelled) | 'H' (holiday, derived) | 'R' (already counted in the opening balance, derived) | null (not marked)
 */
export function instancesBetween(state, from, to, opts = {}) {
  const { semStart, semEnd } = state.settings;
  const hol = state.holidays || {};
  const out = [];
  // 'R' = already counted in the subject's opening balance (its totals run up to opening.asOf), so it is shown as marked
  const recorded = (date, sid) => { const asOf = state.opening?.[sid]?.asOf; return !!asOf && date <= asOf; };
  const statusOf = (date, slotId, sid) => state.logs[logKey(date, slotId)]?.st ?? (hol[date] !== undefined ? 'H' : recorded(date, sid) ? 'R' : null);
  if (semStart && semEnd) {
    const lo = from > semStart ? from : semStart;
    const hi = to < semEnd ? to : semEnd;
    if (lo <= hi) {
      const byDay = new Map();
      for (const s of state.template) {
        if (!byDay.has(s.day)) byDay.set(s.day, []);
        byDay.get(s.day).push(s);
      }
      for (const date of eachDate(lo, hi)) {
        for (const s of byDay.get(weekday(date)) || []) {
          if (s.type === FREE) {
            if (opts.free) out.push({ date, slotId: s.id, subjectId: '', start: s.start, end: s.end, room: '', type: FREE, label: s.label || 'Free', status: null, extra: false, free: true });
            continue;
          }
          out.push({ date, slotId: s.id, subjectId: s.subjectId, start: s.start, end: s.end, room: s.room, type: s.type, status: statusOf(date, s.id, s.subjectId), extra: false });
        }
      }
    }
  }
  for (const e of state.extras || []) {
    if (e.date >= from && e.date <= to) out.push({ date: e.date, slotId: e.id, subjectId: e.subjectId, start: e.start, end: e.end, room: e.room, type: e.type, status: statusOf(e.date, e.id, e.subjectId), extra: true, origin: e.origin || null });
  }
  return out.sort(sortInst);
}

/** Totals per subject. Always = opening balance + logged classes (Missed counts as held). */
export function computeStats(state) {
  const stats = {};
  for (const sub of state.subjects) {
    const o = state.opening[sub.id] || { attended: 0, held: 0 };
    stats[sub.id] = {
      subjectId: sub.id, name: sub.name,
      opening: { attended: o.attended, held: o.held, asOf: o.asOf || null },
      logged: { attended: 0, held: 0 },
      attended: 0, held: 0,
    };
  }
  for (const { sid, st } of Object.values(state.logs)) {
    const s = stats[sid];
    if (!s || st === 'C') continue; // cancelled classes count as nothing
    s.logged.held += 1;
    if (st === 'A') s.logged.attended += 1;
  }
  for (const s of Object.values(stats)) {
    s.attended = s.opening.attended + s.logged.attended;
    s.held = s.opening.held + s.logged.held;
  }
  return stats;
}

/** Unmarked classes from `today` to semester end, per subject (today's unmarked class counts as upcoming). */
export function upcomingCounts(state, today) {
  const counts = {};
  for (const sub of state.subjects) counts[sub.id] = 0;
  const { semEnd } = state.settings;
  if (!semEnd) return counts;
  for (const i of instancesBetween(state, today, semEnd)) if (i.status === null && i.subjectId in counts) counts[i.subjectId]++;
  return counts;
}

/** Subject for a name (case-insensitive), or null. */
export function findSubject(state, name) {
  const n = name.trim().toLowerCase();
  return state.subjects.find((s) => s.name.trim().toLowerCase() === n) || null;
}

// ---------- backup envelope + validation ----------
/** Personal info is added only when the caller passes a profile (the user ticked "include"). */
export function makeBackup(state, profile = null) {
  const b = { app: APP_ID, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), data: state };
  if (hasProfile(profile)) b.profile = validateProfile(profile).value ?? undefined;
  return b;
}

const isInt = (n) => Number.isInteger(n) && n >= 0 && n < 100000;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);

/** Returns {ok, errors[], state, profile}. profile is null unless the file carries a valid one. Never throws. */
export function validateBackup(raw) {
  const errors = [];
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { return { ok: false, errors: ['This file is not valid JSON.'], state: null }; }
  }
  if (!isObj(obj)) return { ok: false, errors: ['The file does not contain a backup object.'], state: null };
  if (obj.app !== APP_ID) return { ok: false, errors: ['This is not a backup from this app (missing app marker).'], state: null };
  if (obj.version !== 1 && obj.version !== BACKUP_VERSION) return { ok: false, errors: [`Unsupported backup version ${String(obj.version)}. Update the app (close and reopen it while online) and try again.`], state: null };
  let profile = null;
  if (obj.profile !== undefined) {
    const pr = validateProfile(obj.profile);
    if (!isObj(obj.profile) || !pr.ok) return { ok: false, errors: ['The personal details in this backup are not valid: ' + (isObj(obj.profile) ? pr.errors.join(' ') : 'not an object')], state: null, profile: null };
    profile = pr.value;
  }
  const d = obj.data;
  if (!isObj(d)) return { ok: false, errors: ['The backup has no data section.'], state: null };

  const st = d.settings;
  if (!isObj(st) || !THRESHOLDS.includes(st.threshold)) errors.push('Settings: threshold must be 65, 75 or 85.');
  if (isObj(st)) {
    if (st.eligibleAt != null && !(Number.isInteger(st.eligibleAt) && st.eligibleAt >= 1 && st.eligibleAt <= 100)) errors.push('Settings: eligibility percentage must be a whole number from 1 to 100.');
    for (const k of ['lastBackup', 'backupSnooze']) if (st[k] != null && !isISODate(st[k])) errors.push(`Settings: ${k} is not a valid date.`);
    for (const k of ['semStart', 'semEnd']) if (st[k] !== null && !isISODate(st[k])) errors.push(`Settings: ${k} is not a valid date.`);
    if (st.semStart && st.semEnd && st.semStart > st.semEnd) errors.push('Settings: semester start is after its end.');
  } else errors.push('Settings are missing.');

  const ids = new Set();
  if (!Array.isArray(d.subjects)) errors.push('Subjects must be a list.');
  else d.subjects.forEach((s, i) => {
    if (!s || typeof s.id !== 'string' || !s.id || typeof s.name !== 'string' || !s.name.trim()) errors.push(`Subject #${i + 1} is missing an id or name.`);
    else if (ids.has(s.id)) errors.push(`Subject id "${s.id}" appears twice.`);
    else ids.add(s.id);
  });

  const slotIds = new Set();
  if (!Array.isArray(d.template)) errors.push('Timetable must be a list.');
  else d.template.forEach((t, i) => {
    const n = `Timetable row #${i + 1}`;
    if (!t || typeof t.id !== 'string') { errors.push(`${n}: missing id.`); return; }
    if (slotIds.has(t.id)) errors.push(`${n}: duplicate id.`);
    slotIds.add(t.id);
    const free = t.type === FREE;
    if (!free && !ids.has(t.subjectId)) errors.push(`${n}: refers to an unknown subject.`);
    if (!Number.isInteger(t.day) || t.day < 1 || t.day > 7) errors.push(`${n}: day must be 1-7.`);
    if (!TIME_RE.test(t.start || '') || !TIME_RE.test(t.end || '')) errors.push(`${n}: times must be HH:MM.`);
    else if (t.start >= t.end) errors.push(`${n}: start must be before end.`);
    if (!free && !TYPES.includes(t.type)) errors.push(`${n}: type must be theory, lab, tutorial or free.`);
    if (free && t.label != null && (typeof t.label !== 'string' || t.label.length > 30)) errors.push(`${n}: free period label is too long.`);
    if (typeof t.room !== 'string') errors.push(`${n}: room must be text.`);
  });

  if (!isObj(d.opening)) errors.push('Opening balances must be an object.');
  else for (const [sid, o] of Object.entries(d.opening)) {
    if (!ids.has(sid)) errors.push(`Opening balance for unknown subject "${sid}".`);
    else if (!o || !isInt(o.attended) || !isInt(o.held)) errors.push(`Opening balance for "${sid}": counts must be whole numbers.`);
    else if (o.attended > o.held) errors.push(`Opening balance for "${sid}": attended is more than held.`);
    else if (o.asOf != null && !isISODate(o.asOf)) errors.push(`Opening balance for "${sid}": bad date.`);
  }

  if (!isObj(d.logs)) errors.push('Logs must be an object.');
  else for (const [k, v] of Object.entries(d.logs)) {
    const [date, slot] = k.split('|');
    if (!isISODate(date) || !slot) errors.push(`Log key "${k}" is malformed.`);
    else if (!v || !['A', 'M', 'C'].includes(v.st) || !ids.has(v.sid)) errors.push(`Log "${k}" has a bad status or unknown subject.`);
    if (errors.length > 20) break;
  }

  const hol = d.holidays ?? {};
  if (!isObj(hol)) errors.push('Holidays must be an object.');
  else for (const [k, v] of Object.entries(hol)) if (!isISODate(k) || typeof v !== 'string') errors.push(`Holiday "${k}" is malformed.`);
  const extras = d.extras ?? [];
  if (!Array.isArray(extras)) errors.push('Extra classes must be a list.');
  else extras.forEach((e, i) => {
    const n = `Extra class #${i + 1}`;
    if (!e || typeof e.id !== 'string' || slotIds.has(e.id)) { errors.push(`${n}: missing or duplicate id.`); return; }
    slotIds.add(e.id);
    if (!isISODate(e.date)) errors.push(`${n}: bad date.`);
    if (!ids.has(e.subjectId)) errors.push(`${n}: refers to an unknown subject.`);
    if (!TIME_RE.test(e.start || '') || !TIME_RE.test(e.end || '') || e.start >= e.end) errors.push(`${n}: times must be HH:MM with start before end.`);
    if (!TYPES.includes(e.type) || typeof e.room !== 'string') errors.push(`${n}: bad type or room.`);
    if (e.origin != null && (!isObj(e.origin) || !['move', 'swap', 'replace'].includes(e.origin.kind) || typeof e.origin.slotId !== 'string' || !TIME_RE.test(e.origin.start || ''))) errors.push(`${n}: bad origin.`);
  });

  const targets = d.targets ?? {};
  if (!isObj(targets)) errors.push('Subject targets must be an object.');
  else for (const [sid, v] of Object.entries(targets)) if (ids.has(sid) && !(Number.isInteger(v) && v >= 1 && v <= 100)) errors.push(`Target for "${sid}" must be a whole number from 1 to 100.`);
  const grades = d.grades ?? [];
  if (!Array.isArray(grades) || grades.length > 20) errors.push('Grade semesters must be a list of at most 20.');
  else grades.forEach((g, i) => {
    const n = `Grade semester #${i + 1}`;
    if (!isObj(g) || typeof g.id !== 'string' || typeof g.name !== 'string' || g.name.length > 40 || !Array.isArray(g.rows) || g.rows.length > 25) { errors.push(`${n} is malformed.`); return; }
    g.rows.forEach((r, k) => {
      if (!isObj(r) || typeof r.subject !== 'string' || r.subject.length > 60 || !(typeof r.credits === 'number' && r.credits > 0 && r.credits <= 30) || !(Number.isInteger(r.gp) && r.gp >= 0 && r.gp <= 10)) errors.push(`${n}, subject #${k + 1}: credits must be 0.5 to 30 and the grade point 0 to 10.`);
    });
  });

  const exams = d.exams ?? [];
  if (!Array.isArray(exams)) errors.push('Exams must be a list.');
  else exams.forEach((e, i) => { const r = checkExam(e, ids); if (r) errors.push(`Exam #${i + 1}: ${r}`); });
  const plans = d.plans ?? {};
  if (!isObj(plans)) errors.push('Study plans must be an object.');
  else for (const [k, v] of Object.entries(plans)) if (!isISODate(k) || !isObj(v) || (v.tasks != null && !Array.isArray(v.tasks))) errors.push(`Study plan for "${k}" is malformed.`);

  if (errors.length) return { ok: false, errors: errors.slice(0, 20), state: null };
  // Rebuild from known fields only (drop anything unexpected).
  const state = {
    version: SCHEMA_VERSION,
    settings: { threshold: st.threshold, semStart: st.semStart, semEnd: st.semEnd, eligibleAt: st.eligibleAt ?? null, lastBackup: st.lastBackup ?? null, backupSnooze: st.backupSnooze ?? null },
    subjects: d.subjects.map((s) => ({ id: s.id, name: s.name.trim(), ...(PALETTE.includes(s.color) ? { color: s.color } : {}) })),
    template: d.template.map((t) => (t.type === FREE ? { id: t.id, subjectId: '', day: t.day, start: t.start, end: t.end, type: FREE, room: '', label: t.label || 'Free' } : { id: t.id, subjectId: t.subjectId, day: t.day, start: t.start, end: t.end, type: t.type, room: t.room })),
    opening: Object.fromEntries(Object.entries(d.opening).map(([k, o]) => [k, { attended: o.attended, held: o.held, asOf: o.asOf || null }])),
    logs: Object.fromEntries(Object.entries(d.logs).map(([k, v]) => [k, { sid: v.sid, st: v.st }])),
    holidays: Object.fromEntries(Object.entries(hol).map(([k, v]) => [k, v])),
    extras: extras.map((e) => ({ id: e.id, date: e.date, subjectId: e.subjectId, start: e.start, end: e.end, type: e.type, room: e.room, ...(e.origin ? { origin: { kind: e.origin.kind, slotId: e.origin.slotId, start: e.origin.start, withSid: typeof e.origin.withSid === 'string' ? e.origin.withSid : '' } } : {}) })),
    exams: exams.map(cleanExam),
    targets: Object.fromEntries(Object.entries(targets).filter(([sid]) => ids.has(sid))),
    grades: grades.map((g) => ({ id: g.id, name: g.name.trim(), rows: g.rows.map((r) => ({ subject: r.subject.trim(), credits: r.credits, gp: r.gp })) })),
    plans: Object.fromEntries(Object.entries(plans).map(([k, v]) => [k, normalizePlan(v, ids)])),
  };
  return { ok: true, errors: [], state, profile };
}

// ---------- trend, forecast, skip planner ----------

/** Running percentage for one subject after each date that has logged classes. Opening balance is the base. */
export function trendSeries(state, sid) {
  const o = state.opening[sid] || { attended: 0, held: 0 };
  const byDate = new Map();
  for (const [k, v] of Object.entries(state.logs)) {
    if (v.sid !== sid || v.st === 'C') continue;
    const date = k.split('|')[0];
    const cur = byDate.get(date) || { a: 0, h: 0 };
    cur.h += 1; if (v.st === 'A') cur.a += 1;
    byDate.set(date, cur);
  }
  let att = o.attended, held = o.held;
  const pts = [];
  for (const date of [...byDate.keys()].sort()) {
    const d = byDate.get(date);
    att += d.a; held += d.h;
    pts.push({ date, att, held, pct: (att * 100) / held });
  }
  return pts;
}

/**
 * When does the picture change if the student keeps going from `today`?
 *  - currently at/above threshold: {kind:'drop', date, count} first date they would fall below if they missed every class
 *    from now on, or {kind:'safe'} if even that keeps them above through semester end;
 *  - currently below: {kind:'recover', date, count} first date back at threshold if they attend every class,
 *    or {kind:'unreachable'}. Returns null when nothing is held yet.
 */
export function crossingForecast(state, sid, today, threshold = targetFor(state, sid)) {
  const x = computeStats(state)[sid];
  if (!x || x.held === 0) return null;
  const upcoming = state.settings.semEnd
    ? instancesBetween(state, today, state.settings.semEnd).filter((i) => i.subjectId === sid && i.status === null)
    : [];
  let { attended: att, held } = x;
  if (att * 100 >= threshold * held) {
    let n = 0;
    for (const i of upcoming) {
      held += 1; n += 1;
      if (att * 100 < threshold * held) return { kind: 'drop', date: i.date, count: n };
    }
    return { kind: 'safe' };
  }
  let n = 0;
  for (const i of upcoming) {
    att += 1; held += 1; n += 1;
    if (att * 100 >= threshold * held) return { kind: 'recover', date: i.date, count: n };
  }
  return { kind: 'unreachable' };
}

/** What happens to each subject if the student skips every unmarked class on `date`. */
export function skipDayPlan(state, date, threshold = null) {
  const stats = computeStats(state);
  const counts = new Map();
  for (const i of instancesBetween(state, date, date)) if (i.status === null) counts.set(i.subjectId, (counts.get(i.subjectId) || 0) + 1);
  const items = [...counts].map(([sid, k]) => {
    const x = stats[sid];
    const held = x.held + k;
    return { subjectId: sid, name: x.name, target: threshold ?? targetFor(state, sid), k, before: x.held ? (x.attended * 100) / x.held : null, after: (x.attended * 100) / held, ok: x.attended * 100 >= (threshold ?? targetFor(state, sid)) * held };
  });
  return { items, allOk: items.every((i) => i.ok), empty: items.length === 0 };
}

// ---------- swap / move ----------

/** Put one class at a new time on its date, inside `d` (a draft). Template classes are cancelled for the day and
 *  re-created as a one-off at the new time; one-off classes are simply moved. */
export function relocateClass(d, inst, start, end, room = inst.room, how = { kind: 'move' }) {
  if (inst.extra) {
    const e = d.extras.find((x) => x.id === inst.slotId);
    if (e) { e.start = start; e.end = end; e.room = room; if (!e.origin) e.origin = { kind: how.kind, slotId: '', start: inst.start, withSid: how.withSid || '' }; }
    return;
  }
  d.logs[logKey(inst.date, inst.slotId)] = { sid: inst.subjectId, st: 'C' };
  // origin remembers where the class came from, so the old slot can be hidden and the change undone
  d.extras.push({ id: `x${newId()}`, date: inst.date, subjectId: inst.subjectId, start, end, type: inst.type, room,
    origin: { kind: how.kind, slotId: inst.slotId, start: inst.start, withSid: how.withSid || '' } });
}

/** Swap the times of two classes on the same day. */
export function swapClasses(d, a, b) {
  const [as, ae, bs, be] = [a.start, a.end, b.start, b.end];
  relocateClass(d, a, bs, be, a.room, { kind: 'swap', withSid: b.subjectId }); // each class keeps its own room
  relocateClass(d, b, as, ae, b.room, { kind: 'swap', withSid: a.subjectId });
}

/** Put a different subject in this class's place for one day. */
export function replaceClass(d, inst, subjectId) {
  if (inst.extra) { const e = d.extras.find((x) => x.id === inst.slotId); if (e) { e.origin = e.origin || { kind: 'replace', slotId: '', start: inst.start, withSid: inst.subjectId }; e.subjectId = subjectId; } return; }
  d.logs[logKey(inst.date, inst.slotId)] = { sid: inst.subjectId, st: 'C' };
  d.extras.push({ id: `x${newId()}`, date: inst.date, subjectId, start: inst.start, end: inst.end, type: inst.type === 'lab' ? 'theory' : inst.type, room: inst.room,
    origin: { kind: 'replace', slotId: inst.slotId, start: inst.start, withSid: inst.subjectId } });
}

/** Undo a move, swap or replacement: remove the one-off and restore the class it came from. */
export function undoChange(d, extraId) {
  const e = d.extras.find((x) => x.id === extraId);
  if (!e) return false;
  // a swap has two halves: undo both, or the two classes would clash at one time
  const partner = e.origin?.kind === 'swap'
    ? d.extras.find((x) => x.id !== e.id && x.date === e.date && x.origin?.kind === 'swap' && x.subjectId === e.origin.withSid && x.origin.withSid === e.subjectId && x.start === e.origin.start)
    : null;
  for (const x of partner ? [e, partner] : [e]) {
    d.extras = d.extras.filter((y) => y.id !== x.id);
    for (const k of Object.keys(d.logs)) if (k.endsWith('|' + x.id)) delete d.logs[k];
    if (x.origin?.slotId) { const k = logKey(x.date, x.origin.slotId); if (d.logs[k]?.st === 'C') delete d.logs[k]; }
  }
  return true;
}

/** Hide timetable classes that were moved, swapped or replaced away (their one-off stands in for them). */
export function hideReplaced(list, state) {
  const gone = new Set((state.extras || []).filter((e) => e.origin?.slotId).map((e) => `${e.date}|${e.origin.slotId}`));
  return list.filter((i) => !(i.status === 'C' && gone.has(`${i.date}|${i.slotId}`)));
}

/** Classes that can be swapped or moved: not holidays, cancelled or already marked. */
export const canRelocate = (inst) => !inst.free && inst.status === null;

// ---------- live schedule ----------

/** 'over' | 'now' | 'later' for a class on `date` from start..end, given the current local date and HH:MM. */
export function timeState(date, start, end, today, nowHHMM) {
  if (date < today) return 'over';
  if (date > today) return 'later';
  if (end <= nowHHMM) return 'over';
  if (start <= nowHHMM) return 'now';
  return 'later';
}

/** All subjects added together, for the one big number on Home. pct is null until a class is counted. */
export function overallStats(stats) {
  let attended = 0, held = 0;
  for (const x of Object.values(stats)) { attended += x.attended; held += x.held; }
  return { attended, held, pct: held ? (attended / held) * 100 : null };
}

/** A fresh term: timetable, subjects, marks, exams and plans are cleared; the target, eligibility and backup reminders carry over. */
export function newSemesterState(state) {
  const fresh = emptyState();
  const { threshold, eligibleAt, lastBackup, backupSnooze } = state.settings;
  return { ...fresh, version: state.version, grades: state.grades || [], settings: { ...fresh.settings, threshold, eligibleAt, lastBackup, backupSnooze } };
}

/** Classes that have finished but have no mark yet. */
export const unmarkedOver = (list, today, nowHHMM) => list.filter((i) => !i.free && i.status === null && timeState(i.date, i.start, i.end, today, nowHHMM) === 'over');

/** What the mini player shows: the class in progress, else one that just ended and is unmarked (within 90 min), else the next one starting within 90 min. */
export function nowPlaying(list, today, nowHHMM) {
  const live = list.filter((i) => !i.free && i.date === today && i.status !== 'C' && i.status !== 'H' && i.status !== 'R');
  const state = (i) => timeState(i.date, i.start, i.end, today, nowHHMM);
  const cur = live.find((i) => state(i) === 'now');
  if (cur) return { kind: 'now', inst: cur };
  const ended = live.filter((i) => i.status === null && state(i) === 'over' && minutesBetween(i.end, nowHHMM) <= 90).pop();
  if (ended) return { kind: 'ended', inst: ended };
  const next = live.find((i) => state(i) === 'later' && minutesBetween(nowHHMM, i.start) <= 90);
  return next ? { kind: 'next', inst: next } : null;
}

/** Minutes from a to b (both HH:MM, same day). */
export const minutesBetween = (a, b) => (Number(b.slice(0, 2)) * 60 + Number(b.slice(3, 5))) - (Number(a.slice(0, 2)) * 60 + Number(a.slice(3, 5)));

/** Friendly "in 1 h 5 min" / "in 20 min". */
export function inWords(min) {
  if (min <= 0) return 'now';
  const h = Math.floor(min / 60), m = min % 60;
  return `in ${h ? `${h} h${m ? ' ' : ''}` : ''}${m ? `${m} min` : ''}`;
}

// ---------- merge ----------

/** Fold subject `fromId` into `toId` inside draft `d`: timetable slots, one-off classes, marks and opening balance
 *  all move over (class types such as lab stay as they are), then `fromId` is removed. */
export function mergeSubjects(d, fromId, toId) {
  if (!fromId || !toId || fromId === toId) return false;
  if (!d.subjects.some((s) => s.id === fromId) || !d.subjects.some((s) => s.id === toId)) return false;
  for (const t of d.template) if (t.subjectId === fromId) t.subjectId = toId;
  for (const e of d.extras || []) if (e.subjectId === fromId) e.subjectId = toId;
  for (const v of Object.values(d.logs)) if (v.sid === fromId) v.sid = toId;
  const a = d.opening[fromId], b = d.opening[toId];
  if (a) {
    d.opening[toId] = { attended: (b?.attended || 0) + a.attended, held: (b?.held || 0) + a.held, asOf: [a.asOf, b?.asOf].filter(Boolean).sort().pop() || null };
    delete d.opening[fromId];
  }
  d.subjects = d.subjects.filter((s) => s.id !== fromId);
  return true;
}

// ---------- exams ----------
export const EXAM_KINDS = ['ia', 'lab', 'endsem', 'other'];
const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Returns an error string, or '' when the exam is fine. */
export function checkExam(e, subjectIds = null) {
  if (!e || typeof e !== 'object') return 'not an object';
  if (typeof e.id !== 'string' || !e.id) return 'missing id';
  if (!EXAM_KINDS.includes(e.kind)) return 'kind must be ia, lab, endsem or other';
  if (!str(e.title, 80) && !str(e.code, 30)) return 'needs a title or a course code';
  if (!isISODate(e.date)) return 'bad date';
  if ((e.start && !TIME_RE.test(e.start)) || (e.end && !TIME_RE.test(e.end))) return 'times must be HH:MM';
  if (e.start && e.end && e.start >= e.end) return 'start must be before end';
  if (e.readiness != null && !(Number.isInteger(e.readiness) && e.readiness >= 0 && e.readiness <= 4)) return 'readiness must be 0 to 4';
  if (subjectIds && e.subjectId && !subjectIds.has(e.subjectId)) return 'refers to an unknown subject';
  return '';
}
export const cleanExam = (e) => ({ id: e.id, kind: e.kind, series: str(e.series, 40), title: str(e.title, 80), code: str(e.code, 30), subjectId: e.subjectId || '', date: e.date, start: e.start || '', end: e.end || '', readiness: Number.isInteger(e.readiness) ? e.readiness : 0 });

/** Whole days from `today` to `date` (0 = today). */
export function daysUntil(date, today) {
  return Math.round((new Date(date + 'T12:00') - new Date(today + 'T12:00')) / 86400000);
}

/** Exams not finished yet, soonest first. An exam today counts until its end time (or all day without one). */
export function upcomingExams(state, today, nowHHMM = '00:00') {
  return (state.exams || [])
    .filter((e) => e.date > today || (e.date === today && (!e.end || e.end > nowHHMM)))
    .sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
}

/** Days you can still prepare before `date`: from today up to the day before, minus days that are themselves exam days. */
export function studyDaysBefore(state, today, date) {
  const examDays = new Set((state.exams || []).map((e) => e.date));
  let n = 0;
  for (let d = today; d < date; d = addDaysISO(d, 1)) if (!examDays.has(d)) n++;
  return n;
}
const addDaysISO = (iso, k) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + k); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/**
 * Which paper to revise today: the one where low readiness meets little time.
 * score = (4 - readiness + 1) / (study days left + 1); ties go to the sooner exam.
 */
export function revisionPick(state, today, nowHHMM = '00:00') {
  const ups = upcomingExams(state, today, nowHHMM).filter((e) => e.date > today);
  let best = null, bestScore = -1;
  for (const e of ups) {
    const score = (5 - (e.readiness ?? 0)) / (studyDaysBefore(state, today, e.date) + 1);
    if (score > bestScore) { best = e; bestScore = score; }
  }
  return best;
}

/** Consecutive days, ending today or yesterday, whose study plan was marked done. */
export function planStreak(state, today) {
  const plans = state.plans || {};
  const did = (day) => (plans[day]?.tasks || []).some((t) => t.done) || plans[day]?.done === true;
  let d = did(today) ? today : addDaysISO(today, -1), n = 0;
  while (did(d)) { n++; d = addDaysISO(d, -1); }
  return n;
}

// ---------- study to-do ----------
export const MAX_TASKS = 8;
const TASK_MINS = [15, 25, 45, 60, 90];

/** A day's plan as {tasks}; an older single plan ({what, done}) becomes one task. Unknown subjects are dropped. */
export function normalizePlan(v, subjectIds = null) {
  const okSid = (sid) => (typeof sid === 'string' && sid && (!subjectIds || subjectIds.has(sid)) ? sid : '');
  if (Array.isArray(v?.tasks)) {
    return { tasks: v.tasks.filter((t) => t && typeof t.text === 'string' && t.text.trim()).slice(0, MAX_TASKS).map((t, i) => ({
      id: typeof t.id === 'string' && t.id ? t.id.slice(0, 40) : `t${i}`,
      text: t.text.replace(/\s+/g, ' ').trim().slice(0, 120),
      sid: okSid(t.sid),
      mins: TASK_MINS.includes(t.mins) ? t.mins : 25,
      done: !!t.done,
    })) };
  }
  const what = String(v?.what || '').trim();
  return { tasks: what ? [{ id: 't0', text: what.slice(0, 120), sid: '', mins: 25, done: !!v.done }] : [] };
}

/**
 * Up to 3 suggested study tasks for today, built from the papers that most need time.
 * Each uses a technique that beats rereading: testing yourself, practice problems, or explaining out loud.
 * Subjects alternate (interleaving) and the suggestions rotate by date so they don't repeat daily.
 */
export function studySuggestions(state, today, nowHHMM = '00:00', subjectName = (id) => id) {
  const ups = upcomingExams(state, today, nowHHMM).filter((e) => e.date > today);
  if (!ups.length) return [];
  const scored = ups.map((e) => ({ e, score: (5 - (e.readiness ?? 0)) / (studyDaysBefore(state, today, e.date) + 1) }))
    .sort((a, b) => b.score - a.score);
  const seen = new Set(), picks = [];
  for (const { e } of scored) {
    const key = e.subjectId || e.code || e.title;
    if (seen.has(key)) continue;
    seen.add(key); picks.push(e);
    if (picks.length === 3) break;
  }
  const day = Number(today.slice(8, 10));
  const recipes = [
    (n) => ({ text: `Test yourself on ${n} without notes, then check what you missed`, mins: 25 }),
    (n) => ({ text: `Do 10 ${n} practice questions, timed`, mins: 45 }),
    (n) => ({ text: `Explain one ${n} topic out loud, as if teaching a friend`, mins: 15 }),
  ];
  const labRecipe = (n) => ({ text: `Run through the ${n} procedure and likely viva questions from memory`, mins: 25 });
  return picks.map((e, i) => {
    const n = e.title || subjectName(e.subjectId) || e.code;
    const r = e.kind === 'lab' ? labRecipe(n) : recipes[(day + i) % recipes.length](n);
    return { ...r, sid: e.subjectId || '', examId: e.id };
  });
}
