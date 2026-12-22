// Schedule tab and the "Add to Apple Calendar" sheet: builds an .ics file from the timetable and exams.
import { ctx, esc } from './ctx.js';
import { icon } from './icons.js';
import { showSheet } from './sheet-core.js';
import { DAY_SHORT, fmtTime, formatDay, fromISO, todayISO, weekday } from './dates.js';
import { daysUntil, upcomingExams } from './model.js';
import { openPlanner } from './planner.js';
import { buildIcs } from './ics.js';
import { openCalendar } from './calendar.js';

const REMINDERS = [[0, 'None'], [5, '5 minutes before'], [10, '10 minutes before'], [15, '15 minutes before'], [30, '30 minutes before']];
const count = (ics) => (ics.match(/BEGIN:VEVENT/g) || []).length;
const prefs = () => (ctx.ui.calPrefs ||= { classes: true, exams: true, classAlarm: 10, examAlarm: true });

function summary(s) {
  const weekly = s.template.filter((r) => r.type !== 'free' && r.subjectId).length;
  const { semStart, semEnd } = s.settings;
  return {
    classes: semStart && semEnd ? `${weekly} classes a week, until ${formatDay(semEnd)}` : weekly ? 'Set your semester dates in Settings first' : 'No timetable yet',
    exams: s.exams.length ? `${s.exams.length} paper${s.exams.length === 1 ? '' : 's'}` : 'No exams yet',
    ready: (weekly && semStart && semEnd) || s.exams.length,
  };
}

const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const row = (act, ic, title, sub) => `<button type="button" class="list-btn" data-act="${act}"><span class="lead">${ic}</span><span><strong>${title}</strong><small>${sub}</small></span><span class="chev">${icon('chevron-right', { size: 18 })}</span></button>`;

function examsSection(s) {
  const today = todayISO(), ups = upcomingExams(s, today, nowHHMM());
  const name = (e) => e.title || s.subjects.find((x) => x.id === e.subjectId)?.name || e.code;
  const list = ups.length ? `<ul class="hlist">${ups.slice(0, 6).map((e) => {
    const d = fromISO(e.date), left = daysUntil(e.date, today);
    return `<li><div class="dleft"><b>${d.getDate()}</b><small>${d.toLocaleDateString(undefined, { month: 'short' })}</small></div>
      <div class="grow"><div class="subj">${esc(name(e))}</div><div class="meta"><span>${esc(e.series || 'Exam')}</span>${e.start ? `<span>${fmtTime(e.start)}</span>` : '<span>All day</span>'}</div></div>
      <span class="chip ${left <= 3 ? 'amber' : ''}">${left === 0 ? 'Today' : left === 1 ? 'Tomorrow' : `In ${left} days`}</span></li>`;
  }).join('')}</ul>${ups.length > 6 ? `<button type="button" class="textbtn" data-act="open-exams">See all ${ups.length}</button>` : ''}` : '<p class="hint lead-in">No exams coming up. Read your exam timetable from a photo, or add them by hand.</p>';
  return `<section class="hsec" style="margin-top:8px"><button type="button" class="sechead" data-act="open-exams">Exams<span aria-hidden="true">${icon('chevron-right', { size: 20 })}</span></button>${list}
    <div class="actions"><button type="button" class="primary" data-act="read-exams">${icon('calendar', { size: 18 })}Read exam timetable</button></div></section>`;
}

/** The weekly timetable at a glance: one line per day, today first in colour. */
function weekSection(s) {
  const name = (r) => (r.type === 'free' ? (r.label || 'Free') : s.subjects.find((x) => x.id === r.subjectId)?.name || 'Class');
  const days = [1, 2, 3, 4, 5, ...(s.template.some((r) => r.day === 6) ? [6] : [])];
  if (!s.template.length) return `<section class="hsec"><h2 class="htitle">My week</h2><p class="hint lead-in">No timetable yet.</p><div class="actions"><button type="button" data-act="open-timetable">Set up timetable</button></div></section>`;
  const today = weekday(todayISO());
  return `<section class="hsec"><div class="hrow"><h2 class="htitle">My week</h2><button type="button" class="textbtn" data-act="open-timetable">Edit</button></div>
    <ul class="week-list">${days.map((d) => {
    const rows = s.template.filter((r) => r.day === d).sort((a, b) => a.start.localeCompare(b.start));
    return `<li class="wk-day ${d === today ? 'today' : ''}"><b class="wk-name">${DAY_SHORT[d]}</b><div class="wk-slots">${rows.length ? rows.map((r) => `<span class="wk-slot ${r.type === 'free' ? 'free' : r.type}"><small>${fmtTime(r.start).replace(' ', '')}</small>${esc(name(r))}</span>`).join('') : '<span class="hint">No classes</span>'}</div></li>`;
  }).join('')}</ul></section>`;
}

/** The Schedule tab: exams, the week, the calendar export, and the tools that were hiding in the menu. */
export function renderScheduleTab(s) {
  const sum = summary(s);
  return `${examsSection(s)}${weekSection(s)}
    <section class="hsec"><h2 class="htitle">Apple Calendar</h2>
      <div class="cal-card"><dl class="kv"><dt>Weekly timetable</dt><dd>${esc(sum.classes)}</dd><dt>Exams</dt><dd>${esc(sum.exams)}</dd></dl>
      <button type="button" class="wide" style="margin:var(--s3) 0 0" data-act="cal-export" ${sum.ready ? '' : 'disabled'}>${icon('calendar', { size: 18 })}Add to Apple Calendar</button>
      <p class="hint">Opening the file on your iPhone offers Add to Calendar. Adding it again updates the same events.</p></div></section>
    <section class="hsec"><h2 class="htitle">More</h2>
      ${row('open-cal', '📆', 'Attendance calendar', 'Month view coloured by attended and missed days')}
      ${row('open-grades', '🎓', 'Grades', 'SGPA and CGPA from your marks')}
      ${row('open-planner', '🏖️', 'Plan a day off', 'See which subjects can afford a skipped day')}
      ${row('open-previous', '⏪', 'Add previous attendance', 'Opening totals or bulk-mark a date range')}</section>`;
}

export const scheduleActions = {
  'cal-export': () => openCalendarExport(),
  'open-cal': () => openCalendar(null),
  'open-planner': () => openPlanner(null),
  'open-grades': () => import('./grades-sheet.js').then((m) => m.openGrades(null)),
  'read-exams': () => import('./exam-reader.js').then((m) => m.openExamReader(null)),
};

function readPrefs() {
  const p = prefs();
  p.classes = document.getElementById('ceClasses').checked;
  p.exams = document.getElementById('ceExams').checked;
  p.classAlarm = Number(document.getElementById('ceAlarm').value);
  p.examAlarm = document.getElementById('ceExamAlarm').checked;
  return p;
}
const fileFor = (p) => {
  const ics = buildIcs(ctx.store.state, { classes: p.classes, exams: p.exams, classAlarm: p.classAlarm || null, examAlarm: p.examAlarm });
  return { ics, count: count(ics), file: new File([ics], `attendance-calendar-${todayISO()}.ics`, { type: 'text/calendar' }) };
};

const ICS_CACHE = 'attendance-ics';
const icsUrl = () => new URL('calendar.ics', location.href).href;

/** Stores the current file where the service worker serves it, so it can be opened as a normal web address. */
async function publish(p) {
  const { ics, count: n } = fileFor(p);
  if (!n || !('caches' in window)) return { ok: false, n };
  const cache = await caches.open(ICS_CACHE);
  await cache.put(icsUrl(), new Response(ics, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="attendance-calendar.ics"' } }));
  return { ok: true, n };
}

export function openCalendarExport() {
  const p = prefs(), sum = summary(ctx.store.state);
  let ready = Promise.resolve({ ok: false, n: 0 });
  const refresh = () => { ready = publish(readPrefs()).catch(() => ({ ok: false, n: 0 })); };
  showSheet({
    title: 'Add to Calendar', back: null,
    html: `<div class="card"><label class="checkrow"><input type="checkbox" id="ceClasses" data-sin="ce" ${p.classes ? 'checked' : ''}><span>Weekly timetable<small class="hint" style="display:block">${esc(sum.classes)}. Holidays and "no class" days are skipped.</small></span></label>
      <div class="field"><label for="ceAlarm">Class reminder</label><select id="ceAlarm" data-sin="ce">${REMINDERS.map(([m, t]) => `<option value="${m}" ${p.classAlarm === m ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <div class="card"><label class="checkrow"><input type="checkbox" id="ceExams" data-sin="ce" ${p.exams ? 'checked' : ''}><span>Exams<small class="hint" style="display:block">${esc(sum.exams)}. Papers with no time become all-day events.</small></span></label>
      <label class="checkrow"><input type="checkbox" id="ceExamAlarm" data-sin="ce" ${p.examAlarm ? 'checked' : ''}><span>Remind me the day before and an hour before</span></label></div>
    <div class="actions"><button type="button" class="primary" data-sact="open">${icon('calendar', { size: 18 })}Add to Calendar</button><button type="button" data-sact="share">${icon('save', { size: 18 })}Share or save to Files</button></div>
    <p class="hint">Add to Calendar opens the file in your browser, where iPhone offers <strong>Add All</strong>. If it doesn't, use Share or save to Files, then tap the saved file.</p>`,
    acts: {
      open: async () => {
        const status = await ready;
        if (!status.n) { ctx.toast('Nothing to add. Tick something that has entries'); return; }
        if (!status.ok || !navigator.serviceWorker?.controller) { ctx.toast('Close and reopen the app once, then try again, or use Share'); return; }
        const url = `${icsUrl()}?t=${Date.now()}`;
        if (!window.open(url, '_blank')) location.href = url;
      },
      share: async () => {
        const { count: n, file } = fileFor(readPrefs());
        if (!n) { ctx.toast('Nothing to add. Tick something that has entries'); return; }
        try {
          if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: file.name }); return; }
        } catch (e) { if (e?.name === 'AbortError') return; }
        const url = URL.createObjectURL(file);
        const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        ctx.toast('Calendar file saved');
      },
    },
    inputs: { ce: refresh },
  });
  refresh();
}
