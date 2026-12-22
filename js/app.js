// Main screen: three swipeable panels (Schedule, Attendance, Subjects), tab bar, toast, deep links.
import { ctx, esc, fmtPct, STATUS_TEXT } from './ctx.js';
import { createStore } from './store.js';
import { addDays, formatLong, formatDay, fmtTime, todayISO, isISODate, weekday } from './dates.js';
import { icon } from './icons.js';
import { normalizePlan, MAX_TASKS, newId, computeStats, instancesBetween, upcomingCounts, logKey, trendSeries, crossingForecast, canRelocate, nowPlaying, targetFor, colorFor, timeState, minutesBetween, inWords, hideReplaced, undoChange, unmarkedOver } from './model.js';
import { percent, skipAllowance, recovery, statusOf, meets } from './calc.js';
import { initSheets, openMenu, openBunk, openSkip, openTimetable, openSettings, openBackup } from './sheets.js';
import { openExtra } from './extras.js';
import { openSwap } from './swap.js';
import { renderHome, examName } from './home.js';
import { batteryHTML, sweepBattery } from './dial.js';
import { openExams, importExamList } from './exams.js';
import { renderScheduleTab, scheduleActions } from './calendar-export.js';
import { openProof } from './proof-sheet.js';
import { hasProof, loadProofKeys, wipeProofs } from './proof-store.js';
import { proofKey } from './proof.js';
import { startSync } from './cloud-sheet.js';
import { haptic } from './haptics.js';
import { attachSlide } from './slide.js';
import { showSheet } from './sheet-core.js';
import { openPlanner } from './planner.js';
import { createVault } from './vault.js';
import { initLock, lockNow } from './lock.js';
import { initProfileSheet } from './profile-sheet.js';

const $ = (s) => document.querySelector(s);
const panels = [$('#panel-home'), $('#panel-today'), $('#panel-cal'), $('#panel-stats')];
const tabs = [...document.querySelectorAll('.tab')];
let current = 0;
// Deep links use ?open=today (Home Screen widget, Shortcuts). Plain launches, and old ?view= links, open on Home.
const VIEWS = { home: 0, today: 1, attendance: 1, schedule: 2, calendar: 2, exams: 2, stats: 3, subjects: 3 };

ctx.store = createStore();
const store = ctx.store;
const subjectName = (id) => store.state.subjects.find((s) => s.id === id)?.name ?? 'Unknown subject';

// ---------- shared pieces ----------
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function weekStart(iso) { return addDays(iso, 1 - weekday(iso)); }
function dayNav(label) {
  const d = ctx.ui.date, t = todayISO();
  const rel = d === t ? 'Today' : d === addDays(t, 1) ? 'Tomorrow' : d === addDays(t, -1) ? 'Yesterday' : '';
  const ws = weekStart(d);
  const days = [...Array(7).keys()].map((i) => addDays(ws, i));
  const has = new Set(instancesBetween(store.state, days[0], days[6]).map((i) => i.date));
  const chips = days.map((x, i) => `<button type="button" class="wd ${x === t ? 'today' : ''} ${has.has(x) ? 'has' : ''}" data-act="day-set" data-date="${x}" data-fk="wd:${label}:${x}"
      aria-pressed="${x === d}" aria-label="${esc(formatLong(x))}${has.has(x) ? ', has classes' : ''}${x === t ? ', today' : ''}">
      <span class="dow" aria-hidden="true">${DOW[i]}</span><span class="num" aria-hidden="true">${Number(x.slice(8))}</span><span class="dot" aria-hidden="true"></span></button>`).join('');
  return `
  <div class="week" data-swipe="day" role="group" aria-label="Week. Swipe sideways to change day.">${chips}</div>
  <div class="daybar">
    <div class="title"><strong>${esc(formatDay(d))}</strong>${rel ? `<span>${rel}</span>` : ''}</div>
    ${d === t ? '' : '<button type="button" class="textbtn" data-act="day-today" style="padding:0 8px">Today</button>'}
    <button type="button" class="icon-btn" data-act="day-prev" aria-label="Previous day">${icon('chevron-left', { size: 20 })}</button>
    <label class="datepick" title="Pick a date">${icon('calendar', { size: 18 })}<input type="date" aria-label="Jump to date" data-chg="day-pick" value="${d}"></label>
    <button type="button" class="icon-btn" data-act="day-next" aria-label="Next day">${icon('chevron-right', { size: 20 })}</button>
  </div>`;
}

const emptyCard = (ic, title, text, actions = '') => `<div class="card flat empty"><div class="badge">${icon(ic, { size: 26 })}</div><h3>${title}</h3><p>${text}</p>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`;

function emptySetup() {
  const s = store.state;
  if (!s.template.length) return emptyCard('calendar', 'No timetable yet', 'Add your weekly timetable from a photo or by typing it in.', '<button class="primary" type="button" data-act="open-timetable">Set up timetable</button>');
  if (!s.settings.semStart || !s.settings.semEnd) return emptyCard('calendar', 'Set your semester dates', 'Classes are generated between the start and end dates.', '<button class="primary" type="button" data-act="open-timetable">Set dates</button>');
  return '';
}

/** The day's classes in time order. Free periods are included (so they can be filled), unless a class already sits in
 *  that time or the day is a holiday. */
function dayInstances() {
  const all = hideReplaced(instancesBetween(store.state, ctx.ui.date, ctx.ui.date, { free: true }), store.state);
  const classes = all.filter((i) => !i.free);
  const holiday = store.state.holidays[ctx.ui.date] !== undefined;
  return all.filter((i) => !i.free || (!holiday && !classes.some((c) => c.start < i.end && c.end > i.start)));
}
/** A clear label for a one-off: where it came from, or that it is an extra class. */
function originChip(i) {
  const o = i.origin;
  if (!o) return '<span class="chip">Extra class</span>';
  const was = fmtTime(o.start);
  if (o.kind === 'swap') return `<span class="chip moved">Swapped with ${esc(subjectName(o.withSid))}, was ${was}</span>`;
  if (o.kind === 'replace') return `<span class="chip moved">Instead of ${esc(subjectName(o.withSid))}</span>`;
  return `<span class="chip moved">Moved from ${was}</span>`;
}
const dot = (sid) => `<span class="sdot" style="--c:var(--pal-${colorFor(store.state, sid)})" aria-hidden="true"></span>`;
const artTile = (i, cls = '') => { const [t, ap] = fmtTime(i.start).split(' '); return `<div class="art ${cls}"><b>${t}</b><small>${ap || ''}</small></div>`; };
const freeRow = (i) => `<div class="row song free">${artTile(i, 'ghost')}<div class="grow head"><span>Free · ${esc(i.label)}</span>
  <button type="button" class="textbtn" data-act="fill-free" data-date="${i.date}" data-start="${i.start}" data-end="${i.end}" aria-label="Add a class in the free period ${fmtTime(i.start)} to ${fmtTime(i.end)}">${icon('plus', { size: 16 })}Add class</button></div></div>`;
const swapBtn = (i) => (canRelocate(i) ? `<button type="button" class="textbtn" data-act="swap" data-date="${i.date}" data-slot="${esc(i.slotId)}" aria-label="Swap or move ${esc(subjectName(i.subjectId))} at ${fmtTime(i.start)}">Swap or move</button>` : '');
const undoChangeBtn = (i) => `<button type="button" class="textbtn" data-act="undo-change" data-id="${esc(i.slotId)}" aria-label="Undo this change to ${esc(subjectName(i.subjectId))}">Undo change</button>`;

// ---------- banners ----------
const DAYS_BETWEEN = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 86400000);
function backupBanner() {
  const s = store.state, t = todayISO();
  const hasData = Object.keys(s.logs).length > 0 || Object.keys(s.opening).length > 0 || s.template.length > 0;
  if (!hasData || (s.settings.backupSnooze && s.settings.backupSnooze > t)) return '';
  const last = s.settings.lastBackup;
  if (last && DAYS_BETWEEN(last, t) < 14) return '';
  return `<div class="card banner"><div><strong>${last ? `Last backup was ${DAYS_BETWEEN(last, t)} days ago` : 'No backup yet'}</strong>
    <div class="hint">Your data lives only on this phone. iOS can clear it if the app goes unused or storage runs low.</div></div>
    <div class="actions"><button type="button" class="primary" data-act="backup-now">Back up now</button><button type="button" data-act="backup-snooze">Remind me in a week</button></div></div>`;
}
const holidayCard = (d) => store.state.holidays[d] !== undefined
  ? `<div class="card flat" style="background:var(--surface-2)"><div class="row-top"><div><strong>${esc(store.state.holidays[d] || 'Holiday')}</strong><div class="hint">No classes are counted on this day.</div></div>
    <button type="button" data-act="holiday" data-date="${d}">Remove holiday</button></div></div>` : '';

const STATUS_CHIP = {
  A: ['green', 'check', 'Attended'], M: ['red', 'x', 'Missed'], C: ['none', 'minus', 'No class'], H: ['none', 'minus', 'Holiday'], R: ['none', 'check', 'Already marked'],
};
const statusChip = (st) => (st ? `<span class="chip ${STATUS_CHIP[st][0]}">${icon(STATUS_CHIP[st][1], { size: 14 })}${STATUS_CHIP[st][2]}</span>` : '');

/** Exams on this date, as a strip above the day's classes. */
function examBanner(date) {
  const list = (store.state.exams || []).filter((e) => e.date === date).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  if (!list.length) return '';
  return `<div class="card exam-day"><div class="eyebrow">${icon('zap', { size: 14 })} Exam day</div>${list.map((e) => `<div class="row-top"><strong>${esc(examName(e))}</strong><span class="meta">${e.start ? `${fmtTime(e.start)}${e.end ? ` – ${fmtTime(e.end)}` : ''}` : ''}</span></div>`).join('')}</div>`;
}

// ---------- Today panel: the day's classes, what is on now, and marking, in one list ----------
const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const isLiveClass = (i) => !i.free && i.status !== 'C' && i.status !== 'H';

function classRow(i, ctxInfo) {
  const { stats, now, today, isNext } = ctxInfo;
  if (i.free) return freeRow(i);
  const st = stats[i.subjectId];
  const name = subjectName(i.subjectId);
  const when = `${fmtTime(i.start)} – ${fmtTime(i.end)}`;
  const state = timeState(i.date, i.start, i.end, today, now);
  const live = isLiveClass(i);
  const tag = !i.status && live && state === 'now' ? `<span class="chip live">Now · ends ${inWords(minutesBetween(now, i.end))}</span>`
    : !i.status && live && isNext ? `<span class="chip">Next · ${inWords(minutesBetween(now, i.start))}</span>` : '';
  const kind = i.type === 'lab' ? '<span>Lab</span>' : i.type === 'tutorial' ? '<span>Tutorial</span>' : '';
  const room = i.room ? `<span>${icon('pin', { size: 14 })}${esc(i.room)}</span>` : '';
  const head = (right) => `<div class="head"><div class="grow"><div class="subj">${dot(i.subjectId)}${esc(name)}</div><div class="meta"><span>${when}</span>${kind}${room}${tag}${i.extra ? originChip(i) : ''}</div></div>${right}</div>`;
  const row = (cls, inner, aria) => `<div class="row song s-${i.status ?? 'N'} ${cls} ${state === 'now' && live ? 'now' : ''}" role="group" aria-label="${esc(name)}, ${aria}">${artTile(i)}<div class="grow">${inner}</div></div>`;
  if (i.status === 'R') {
    const asOf = store.state.opening[i.subjectId]?.asOf;
    return row('', `${head(statusChip('R'))}<div class="meta">In your totals up to ${esc(formatDay(asOf))}. Edit them in Previous attendance</div>`, `${fmtTime(i.start)}, already marked`);
  }
  if (i.status === 'C') {
    return row('cancelled', `${head(statusChip('C'))}<div class="tools"><button type="button" class="textbtn" data-act="mark" data-date="${i.date}" data-slot="${esc(i.slotId)}" data-st="N" aria-label="Restore ${esc(name)} at ${fmtTime(i.start)}">Restore this class</button></div>`, `${fmtTime(i.start)}, no class`);
  }
  const btn = (code, text, ic, shown) => `<button type="button" data-act="mark" data-fk="m:${i.slotId}:${code}" data-date="${i.date}" data-slot="${esc(i.slotId)}" data-st="${code}"
    aria-pressed="${(i.status ?? 'N') === code}" aria-label="${esc(name)} ${fmtTime(i.start)}: ${text}"><span aria-hidden="true">${ic}</span>${shown}</button>`;
  const skip = !i.status && state !== 'over' ? `<button type="button" class="textbtn" data-act="skip" data-date="${i.date}" data-slot="${esc(i.slotId)}" aria-label="Can I skip ${esc(name)} at ${fmtTime(i.start)}?">Can I skip?</button>` : '';
  const edit = i.extra && i.origin ? undoChangeBtn(i) : i.extra ? `<button type="button" class="textbtn" data-act="del-extra" data-id="${esc(i.slotId)}" aria-label="Delete extra class ${esc(name)}">Delete</button>` : '';
  const marks = i.status === 'H' ? '<div class="meta">Holiday, so nothing to mark</div>' : `<div class="seg four">${btn('A', 'Attended', '✅', 'Went')}${btn('M', 'Missed', '❌', 'Skipped')}${btn('C', 'No class', '😴', 'None')}${btn('N', 'Not yet', '⏳', 'Later')}</div>`;
  return row('', `${head(`<span class="pc ${statusOf(st.attended, st.held, targetFor(store.state, i.subjectId))}">${fmtPct(percent(st.attended, st.held))}</span>`)}${marks}
    <div class="tools"><span class="meta">${st.attended} of ${st.held} classes</span><span class="push"></span>${i.date <= today && i.status !== 'H' ? `<button type="button" class="textbtn" data-act="proof" data-slot="${esc(i.slotId)}" data-fk="pf:${i.slotId}" aria-label="Proof of attendance for ${esc(name)}">${hasProof(proofKey(i.date, i.slotId)) ? '📎 View proof' : '📸 Proof'}</button>` : ''}${skip}${swapBtn(i)}${edit}</div>`, `${fmtTime(i.start)} to ${fmtTime(i.end)}`);
}

function renderToday() {
  const empty = emptySetup();
  const d = ctx.ui.date, today = todayISO(), now = nowHHMM();
  let body = empty;
  if (!empty || store.state.extras.some((e) => e.date === d)) {
    const list = dayInstances();
    const info = { stats: computeStats(store.state), now, today };
    const isHoliday = store.state.holidays[d] !== undefined;
    const pending = unmarkedOver(list, today, now);
    const allBtn = pending.length > 1 ? `<button type="button" class="primary wide" data-act="all-present">${icon('check', { size: 18 })}Attended all ${pending.length}</button>` : '';
    const nextIdx = d === today ? list.findIndex((i) => isLiveClass(i) && timeState(i.date, i.start, i.end, today, now) === 'later') : -1;
    const rows = list.map((i, k) => classRow(i, { ...info, isNext: k === nextIdx })).join('');
    const canPlan = d >= today && list.some((i) => isLiveClass(i) && i.status === null && timeState(i.date, i.start, i.end, today, now) !== 'over');
    body = holidayCard(d) + allBtn
      + (list.length ? `<div class="list songs">${rows}</div>` : (isHoliday ? '' : emptyCard('inbox', 'No classes this day', d < store.state.settings.semStart || d > store.state.settings.semEnd ? 'This date is outside your semester.' : 'Nothing is scheduled in your timetable. Use the week strip to find a day with classes.')))
      + `<div class="actions"><button type="button" data-act="add-extra" data-date="${d}">${icon('plus', { size: 18 })}Add a class</button>${isHoliday ? '' : `<button type="button" data-act="holiday" data-date="${d}">Mark as holiday</button>`}${canPlan ? `<button type="button" data-act="plan-day" data-date="${d}">Plan this day off</button>` : ''}</div>`;
  }
  panels[1].innerHTML = dayNav('Today') + examBanner(d) + body;
}

// ---------- Subjects panel ----------
function sparkline(pts, thr) {
  if (pts.length < 2) return '';
  const lo = Math.max(0, Math.min(thr, ...pts.map((p) => p.pct)) - 8), hi = 100, W = 300, H = 56;
  const x = (i) => (i / (pts.length - 1)) * (W - 8) + 4, y = (v) => H - 4 - ((v - lo) / (hi - lo)) * (H - 8);
  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.pct).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1], first = pts[0];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Trend: ${first.pct.toFixed(0)}% on ${esc(formatDay(first.date))} to ${last.pct.toFixed(0)}% on ${esc(formatDay(last.date))}. Dashed line is your ${thr}% target.">
    <line x1="0" x2="${W}" y1="${y(thr).toFixed(1)}" y2="${y(thr).toFixed(1)}" class="sp-thr"/><polyline points="${line}" class="sp-line" fill="none"/><circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(last.pct).toFixed(1)}" r="3.5" class="sp-dot"/></svg>`;
}
function forecastText(f, thr) {
  if (!f) return '';
  const plural = (n) => `${n} class${n === 1 ? '' : 'es'}`;
  if (f.kind === 'drop') return `Skip every class from now and you'd fall below ${thr}% on ${formatDay(f.date)} (after ${plural(f.count)}).`;
  if (f.kind === 'safe') return `Even skipping every remaining class keeps you at or above ${thr}%.`;
  if (f.kind === 'recover') return `Attend every class from now and you're back at ${thr}% on ${formatDay(f.date)} (after ${plural(f.count)}).`;
  return `Even attending every remaining class won't get you back to ${thr}% by the end of the semester.`;
}
function openSubjectSheet(sid) {
  const s = store.state, sub = s.subjects.find((x) => x.id === sid);
  if (!sub) return;
  const x = computeStats(s)[sid], today = todayISO(), thr = targetFor(s, sid), elig = s.settings.eligibleAt;
  const p = percent(x.attended, x.held), st = statusOf(x.attended, x.held, thr);
  const fc = forecastText(crossingForecast(s, sid, today, thr), thr);
  const eligible = elig && x.held ? `<p class="chip ${meets(x.attended, x.held, elig) ? 'green' : 'red'}">${meets(x.attended, x.held, elig) ? 'Eligible' : 'Not eligible'} at ${elig}%</p>` : '';
  showSheet({
    title: sub.name, back: null,
    html: `<section class="cluster ${st}"><div class="lbl">Attendance battery</div><b class="num" data-num>${fmtPct(p)}</b>${batteryHTML(p ?? 0, thr, st, `${sub.name}: ${fmtPct(p)}`)}<p class="cap">${x.attended} of ${x.held} classes · target ${thr}%</p></section>
    <dl class="kv" style="margin-top:20px"><dt>Still to come</dt><dd>${upcomingCounts(s, today)[sid]}</dd>
      <dt>From previous attendance</dt><dd>${x.opening.attended}/${x.opening.held}</dd><dt>Marked in the app</dt><dd>${x.logged.attended}/${x.logged.held}</dd></dl>
    ${sparkline(trendSeries(s, sid), thr)}${fc ? `<p class="small">${esc(fc)}</p>` : ''}${eligible}
    <div class="actions"><button type="button" class="primary" data-sact="bunk">Bunk calculator</button></div>`,
    acts: { bunk: () => openBunk(sid) },
  });
}
function renderStats() {
  const s = store.state;
  const stats = computeStats(s);
  const today = todayISO();
  const up = upcomingCounts(s, today);
  const head = backupBanner() + `<p class="target-note"><span>Default target ${s.settings.threshold}%, your own choice and not an official VTU rule. Set one per subject in Settings</span><button type="button" class="textbtn" data-act="open-settings">Change</button></p>`;
  if (!s.subjects.length) {
    panels[3].innerHTML = head + emptyCard('chart', 'No subjects yet', 'Subjects appear when you add a timetable, or add them with previous attendance.',
      '<button class="primary" type="button" data-act="open-timetable">Set up timetable</button><button type="button" data-act="open-previous">Add previous attendance</button>');
    return;
  }
  // lowest first, so what needs attention is at the top; subjects with nothing counted go last
  const rank = (sub) => percent(stats[sub.id].attended, stats[sub.id].held) ?? Infinity;
  panels[3].innerHTML = head + '<ul class="tiles">' + [...s.subjects].sort((a, b) => rank(a) - rank(b)).map((sub) => {
    const x = stats[sub.id];
    const p = percent(x.attended, x.held);
    const thr = targetFor(s, sub.id);
    const st = statusOf(x.attended, x.held, thr);
    const skip = skipAllowance(x.attended, x.held, thr), rec = recovery(x.attended, x.held, thr);
    const unreachable = st === 'red' && crossingForecast(s, sub.id, today, thr)?.kind === 'unreachable';
    const hint = x.held === 0 ? 'Nothing counted yet' : unreachable ? `Can't reach ${thr}% this semester` : st === 'red' ? `Attend the next ${rec} in a row` : skip ? `Can miss ${skip}` : "Can't miss the next one";
    return `<li><button type="button" class="tile ${st}" data-act="sub-open" data-sid="${sub.id}" data-fk="sub:${sub.id}" aria-label="${esc(sub.name)}, ${fmtPct(p)}, ${hint}">
        <span class="emo" aria-hidden="true">${p >= 90 ? '🔥' : st === 'green' ? '😎' : st === 'amber' ? '😬' : st === 'red' ? '💀' : '🫥'}</span><span class="pc ${st}">${fmtPct(p)}</span><span class="subj">${dot(sub.id)}${esc(sub.name)}</span><span class="meta">${hint}</span></button></li>`;
  }).join('') + '</ul>';
}

// ---------- mini player: the class that is on now, just ended, or starts soon ----------
const MINI_LABEL = { now: 'Now', ended: 'Just ended', next: 'Up next' };
function renderMini() {
  const el = $('#mini'), t = todayISO(), now = nowHHMM();
  const list = store.state.template.length ? hideReplaced(instancesBetween(store.state, t, t, { free: true }), store.state) : [];
  const np = nowPlaying(list, t, now);
  document.body.classList.toggle('has-mini', !!np);
  el.hidden = !np;
  if (!np) { el.innerHTML = ''; return; }
  const i = np.inst, name = subjectName(i.subjectId);
  const when = np.kind === 'now' ? `ends ${inWords(minutesBetween(now, i.end))}` : np.kind === 'next' ? inWords(minutesBetween(now, i.start)) : `at ${fmtTime(i.end)}`;
  const mark = (st, ic, label) => `<button type="button" class="mini-act" data-act="mini-mark" data-date="${i.date}" data-slot="${esc(i.slotId)}" data-sid="${i.subjectId}" data-st="${st}" aria-label="${label}: ${esc(name)}">${icon(ic, { size: 20 })}</button>`;
  el.innerHTML = `<button type="button" class="mini-go" data-act="goto-today" aria-label="${MINI_LABEL[np.kind]}: ${esc(name)}, ${when}. Open Today">${artTile(i, np.kind === 'now' ? 'live' : '')}
    <span class="grow"><span class="subj">${esc(name)}</span><span class="meta">${MINI_LABEL[np.kind]}, ${when}</span></span></button>
    ${np.kind !== 'next' && i.status === null ? mark('A', 'check', 'Mark attended') + mark('M', 'x', 'Mark missed') : ''}`;
}

const TITLES = ['Hey bestie', 'Today', 'Schedule', 'Subjects'];
function liveSubtitle() {
  if (ctx.ui.date !== todayISO()) return formatLong(ctx.ui.date);
  const list = dayInstances().filter(isLiveClass);
  if (!list.length) return formatLong(ctx.ui.date);
  const n = nowHHMM();
  const cur = list.find((i) => timeState(i.date, i.start, i.end, todayISO(), n) === 'now');
  if (cur) return `Now: ${subjectName(cur.subjectId)}, until ${fmtTime(cur.end)}`;
  const nxt = list.find((i) => timeState(i.date, i.start, i.end, todayISO(), n) === 'later');
  if (nxt) return `Next: ${subjectName(nxt.subjectId)} at ${fmtTime(nxt.start)}, ${inWords(minutesBetween(n, nxt.start))}`;
  return 'Classes are over for today';
}
function paintChrome() {
  $('#topTitle').textContent = TITLES[current];
  $('#barTitle').textContent = TITLES[current];
  $('#topSub').textContent = current === 3 ? `${store.state.subjects.length} subject${store.state.subjects.length === 1 ? '' : 's'}` : current === 0 ? formatLong(todayISO()) : current === 2 ? 'Timetable, exams and calendar' : liveSubtitle();
}
function render() {
  const active = document.activeElement?.dataset?.fk;
  panels[0].innerHTML = renderHome(); renderToday(); panels[2].innerHTML = renderScheduleTab(store.state); renderStats();
  paintChrome(); renderMini();
  if (active) document.querySelector(`[data-fk="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
}
ctx.render = render;

// ---------- toast ----------
let toastTimer;
ctx.toast = (msg, undoable = false) => {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undoable ? '<button type="button" data-act="undo">Undo</button>' : ''}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, undoable ? 6000 : 3500);
};
store.subscribe((info) => {
  render();
  if (!info.saved) ctx.toast('Could not save: storage is full or blocked. Export a backup now.');
  else ctx.toast(info.kind === 'undo' ? `Undone: ${info.label}` : info.label, info.kind === 'commit');
});

// ---------- panels / tabs ----------
function setCurrent(i) {
  current = i;
  tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; });
  panels.forEach((p, k) => { p.hidden = k !== i; });
  paintChrome();
}
function goTo(i) { setCurrent(i); window.scrollTo(0, 0); }
tabs.forEach((t, i) => {
  t.addEventListener('click', () => { haptic('tap'); goTo(i); });
  t.addEventListener('keydown', (e) => {
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
    if (n !== null && tabs[n]) { e.preventDefault(); goTo(n); tabs[n].focus(); }
  });
});

// ---------- actions ----------
const setDate = (d) => { ctx.ui.date = d; render(); };
const actions = {
  'day-set': (el) => setDate(el.dataset.date),
  'day-prev': () => setDate(addDays(ctx.ui.date, -1)),
  'day-next': () => setDate(addDays(ctx.ui.date, 1)),
  'day-today': () => setDate(todayISO()),
  undo: () => { store.undo(); },
  mark: (el) => {
    const { date, slot, st } = el.dataset;
    const inst = dayInstances().find((i) => i.slotId === slot);
    if (!inst) return;
    const name = subjectName(inst.subjectId);
    const label = st === 'A' ? `${name} marked attended` : st === 'M' ? `${name} marked missed` : st === 'C' ? `${name}: no class` : `${name} cleared`;
    store.commit(label, (d) => {
      if (st === 'N') delete d.logs[logKey(date, slot)];
      else d.logs[logKey(date, slot)] = { sid: inst.subjectId, st };
    });
  },
  ...scheduleActions,
  proof: (el) => {
    const i = dayInstances().find((x) => x.slotId === el.dataset.slot);
    if (i) openProof({ date: i.date, slotId: i.slotId, subject: subjectName(i.subjectId), start: i.start, end: i.end });
  },
  'sub-open': (el) => openSubjectSheet(el.dataset.sid),
  'goto-today': () => { ctx.ui.date = todayISO(); render(); goTo(1); },
  'mini-mark': (el) => {
    const { date, slot, sid, st } = el.dataset;
    store.commit(`${subjectName(sid)} marked ${st === 'A' ? 'attended' : 'missed'}`, (d) => { d.logs[logKey(date, slot)] = { sid, st }; });
  },
  'dial-replay': (el) => sweepBattery(el, el.parentElement.querySelector('[data-num]'), Number(el.dataset.pct), () => haptic('tap')),
  'all-present': () => {
    const pending = unmarkedOver(dayInstances(), todayISO(), nowHHMM());
    if (!pending.length) return;
    store.commit(`${pending.length} classes marked attended`, (d) => { for (const i of pending) d.logs[logKey(i.date, i.slotId)] = { sid: i.subjectId, st: 'A' }; });
  },
  'open-exams': () => openExams(),
  'task-add': () => {
    const text = ($('#taskText')?.value || '').replace(/\s+/g, ' ').trim();
    if (!text) { ctx.toast('Type a small, specific task first'); $('#taskText')?.focus(); return; }
    addTask({ text, sid: '', mins: Number($('#taskMins')?.value) || 25 });
  },
  'task-suggest': (el) => addTask({ text: el.dataset.text, sid: el.dataset.sid, mins: Number(el.dataset.mins) || 25 }),
  'task-toggle': (el) => editTasks((t) => t.map((x) => (x.id === el.dataset.id ? { ...x, done: !x.done } : x)), 'Task updated'),
  'task-del': (el) => editTasks((t) => t.filter((x) => x.id !== el.dataset.id), 'Task removed'),
  'backup-now': () => openBackup(),
  'backup-snooze': () => { store.patch((d) => { d.settings.backupSnooze = addDays(todayISO(), 7); }); ctx.toast('Okay, I will remind you in a week'); },
  holiday: (el) => {
    const d = el.dataset.date;
    if (store.state.holidays[d] !== undefined) store.commit('Holiday removed', (x) => { delete x.holidays[d]; });
    else store.commit('Marked as holiday', (x) => { x.holidays[d] = 'Holiday'; for (const k of Object.keys(x.logs)) if (k.startsWith(d + '|')) delete x.logs[k]; });
  },
  'add-extra': (el) => openExtra(el.dataset.date),
  'fill-free': (el) => openExtra(el.dataset.date, { start: el.dataset.start, end: el.dataset.end }),
  swap: (el) => openSwap(el.dataset.date, el.dataset.slot),
  'del-extra': (el) => {
    const id = el.dataset.id;
    if (!confirm('Delete this one-off class and its attendance mark?')) return;
    store.commit('One-off class deleted', (x) => { x.extras = x.extras.filter((e) => e.id !== id); for (const k of Object.keys(x.logs)) if (k.endsWith('|' + id)) delete x.logs[k]; });
  },
  'plan-day': (el) => openPlanner(el.dataset.date),
  'undo-change': (el) => { const id = el.dataset.id; store.commit('Change undone', (d) => undoChange(d, id)); },
  skip: (el) => openSkip(el.dataset.date, el.dataset.slot),
  bunk: (el) => openBunk(el.dataset.sid),
  'open-timetable': () => openTimetable(),
  'open-settings': () => openSettings(),
  'open-previous': () => import('./sheets.js').then((m) => m.openPrevious()),
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && actions[el.dataset.act]) { haptic(el.dataset.act === 'all-present' ? 'success' : 'tap'); actions[el.dataset.act](el); }
});
addEventListener('scroll', () => document.querySelector('.bar').classList.toggle('scrolled', scrollY > 44), { passive: true });
document.addEventListener('change', (e) => {
  if (e.target.dataset.chg === 'day-pick' && isISODate(e.target.value)) setDate(e.target.value);
});
$('#menuBtn').addEventListener('click', () => openMenu());

// Slide a finger along a row and feel a tick at each button; lifting picks the one you are on.
attachSlide($('.tabs'), '.tab', { onEnter: (_, i) => goTo(i) });
attachSlide(panels[1], '.wd', { groupSel: '.week', onCommit: (el) => el.click() });
attachSlide(panels[1], '.seg button', { groupSel: '.seg', onCommit: (el) => el.click() });
// a tick as the exam row settles on each card
let railIdx = -1;
panels[0].addEventListener('scroll', (e) => {
  const rail = e.target;
  if (!rail.classList?.contains('rail')) return;
  const i = Math.round(rail.scrollLeft / ((rail.firstElementChild?.offsetWidth || 168) + 14));
  if (i !== railIdx) { railIdx = i; haptic('tap'); }
}, true);

// a long, mostly sideways flick on empty page area moves to the next or previous tab
let tx = null, ty = null;
document.addEventListener('touchstart', (e) => {
  const blocked = e.touches.length > 1 || document.querySelector('dialog[open]') || document.body.classList.contains('locked')
    || e.target.closest('[data-swipe="day"], .rail, input, textarea, select, table, button');
  if (blocked) { tx = null; return; }
  tx = e.touches[0].clientX; ty = e.touches[0].clientY;
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (tx === null) return;
  const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
  tx = null;
  const to = current + (dx < 0 ? 1 : -1);
  if (Math.abs(dx) > 90 && Math.abs(dx) > Math.abs(dy) * 2.5 && to >= 0 && to < panels.length) { haptic('tap'); goTo(to); }
}, { passive: true });

// ---------- study to-do ----------
function editTasks(fn, label) {
  const day = todayISO();
  store.commit(label, (d) => { d.plans = d.plans || {}; d.plans[day] = { tasks: fn(normalizePlan(d.plans[day] || {}).tasks) }; });
}
function addTask(t) {
  const cur = normalizePlan(store.state.plans?.[todayISO()] || {}).tasks;
  if (cur.length >= MAX_TASKS) { ctx.toast('Keep the list short: finish one first'); return; }
  editTasks((list) => [...list, { id: `t${newId()}`, text: t.text.slice(0, 120), sid: t.sid || '', mins: t.mins, done: false }], 'Task added');
}

// ---------- start-up sweep ----------
// On app open (and when you come back after a while) the needle revs to full and settles on the real number.
function bootDial() {
  const meter = panels[0].querySelector('.battery');
  if (meter) sweepBattery(meter, panels[0].querySelector('[data-num]'), Number(meter.dataset.pct));
}
let hiddenAt = 0;
const RESUME_SWEEP_MS = 5 * 60 * 1000;

// ---------- exam feed ----------
// Put an exam list at data/exams.json on the site and every phone picks it up the next time the app opens.
// Each new version is imported once, so deleting or editing an exam on the phone sticks.
async function syncExamFeed() {
  if (document.body.classList.contains('locked')) return;
  try {
    const r = await fetch('data/exams.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const text = await r.text();
    const version = String(JSON.parse(text).version ?? text.length);
    if (localStorage.getItem('attendance-tracker/feed-exams') === version) return;
    importExamList(text);
    localStorage.setItem('attendance-tracker/feed-exams', version);
  } catch { /* offline or no feed: nothing to do */ }
}

// ---------- start ----------
localStorage.removeItem('attendance-tracker/focus'); // the focus timer was removed

ctx.goTo = (i) => goTo(i);
ctx.vault = createVault();
initProfileSheet(ctx.vault, lockNow);
initSheets();
let lastMinute = '';
setInterval(() => {
  const sig = todayISO() + nowHHMM();
  if (sig === lastMinute || document.visibilityState !== 'visible' || document.body.classList.contains('locked')) return;
  lastMinute = sig;
  render(); // keeps Now / Next / Over current
}, 15000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  if (document.body.classList.contains('locked')) return;
  render();
  if (hiddenAt && Date.now() - hiddenAt > RESUME_SWEEP_MS && current === 0) bootDial();
});
function wipeEverything() {
  ctx.vault.erase();
  for (const k of Object.keys(localStorage)) if (k.startsWith('attendance-tracker/')) localStorage.removeItem(k);
  Promise.all([caches.delete('attendance-ics'), wipeProofs()]).finally(() => location.reload());
}
initLock(ctx.vault, { wipeAll: wipeEverything, unlocked: () => { render(); syncExamFeed(); document.dispatchEvent(new Event('visibilitychange')); if (current === 0) requestAnimationFrame(bootDial); }, changed: () => {} });
$('#menuBtn').innerHTML = icon('menu', { size: 22 });
document.querySelectorAll('[data-ic]').forEach((el) => { el.innerHTML = icon(el.dataset.ic, { size: 22 }); });
if (store.loadNotice) { const n = $('#notice'); n.textContent = store.loadNotice; n.hidden = false; }
const params = new URLSearchParams(location.search);
const view = (params.get('open') || 'home').toLowerCase();
if (isISODate(params.get('date'))) ctx.ui.date = params.get('date');
render();
setCurrent(VIEWS[view] ?? 0);
if (current === 0) requestAnimationFrame(bootDial);
syncExamFeed();
loadProofKeys().then(render).catch(() => {});
startSync();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
