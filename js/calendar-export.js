// Schedule tab and the "Add to Apple Calendar" sheet: builds an .ics file from the timetable and exams.
import { ctx, esc } from './ctx.js';
import { icon } from './icons.js';
import { showSheet } from './sheet-core.js';
import { formatDay, todayISO } from './dates.js';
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

/** The Schedule tab: read in a timetable or exams, then put them in Apple Calendar. */
export function renderScheduleTab(s) {
  const sum = summary(s);
  const row = (act, ic, title, sub) => `<button type="button" class="list-btn" data-act="${act}"><span class="lead">${icon(ic, { size: 22 })}</span><span><strong>${title}</strong><small>${sub}</small></span><span class="chev">${icon('chevron-right', { size: 18 })}</span></button>`;
  return `<section class="hsec" style="margin-top:8px"><h2 class="htitle">Put it in your calendar</h2>
      <div class="cal-card"><dl class="kv"><dt>Weekly timetable</dt><dd>${esc(sum.classes)}</dd><dt>Exams</dt><dd>${esc(sum.exams)}</dd></dl>
      <button type="button" class="primary wide" style="margin:var(--s3) 0 0" data-act="cal-export" ${sum.ready ? '' : 'disabled'}>${icon('calendar', { size: 18 })}Add to Apple Calendar</button>
      <p class="hint">Makes a calendar file. Opening it on your iPhone offers Add to Calendar. Adding it again updates the same events, it does not duplicate them.</p></div></section>
    <section class="hsec"><h2 class="htitle">Read in your schedule</h2>
      ${row('open-timetable', 'calendar', 'Timetable', 'Scan a photo or PDF, paste from Excel or Word, or type it in')}
      ${row('open-exams', 'zap', 'Exams', 'Add dates one by one, or import an exam list file')}
      ${row('open-cal', 'grid', 'Attendance calendar', 'Month view coloured by attended and missed days')}</section>`;
}

export const scheduleActions = {
  'cal-export': () => openCalendarExport(),
  'open-cal': () => openCalendar(null),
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

export function openCalendarExport() {
  const p = prefs(), sum = summary(ctx.store.state);
  showSheet({
    title: 'Add to Calendar', back: null,
    html: `<div class="card"><label class="checkrow"><input type="checkbox" id="ceClasses" ${p.classes ? 'checked' : ''}><span>Weekly timetable<small class="hint" style="display:block">${esc(sum.classes)}. Holidays and "no class" days are skipped.</small></span></label>
      <div class="field"><label for="ceAlarm">Class reminder</label><select id="ceAlarm">${REMINDERS.map(([m, t]) => `<option value="${m}" ${p.classAlarm === m ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <div class="card"><label class="checkrow"><input type="checkbox" id="ceExams" ${p.exams ? 'checked' : ''}><span>Exams<small class="hint" style="display:block">${esc(sum.exams)}. Papers with no time become all-day events.</small></span></label>
      <label class="checkrow"><input type="checkbox" id="ceExamAlarm" ${p.examAlarm ? 'checked' : ''}><span>Remind me the day before and an hour before</span></label></div>
    <div class="actions"><button type="button" class="primary" data-sact="open">${icon('calendar', { size: 18 })}Add to Calendar</button><button type="button" data-sact="share">${icon('save', { size: 18 })}Share or save to Files</button></div>
    <p class="hint">If Add to Calendar does nothing, use Share or save to Files, then tap the saved file.</p>`,
    acts: {
      open: () => {
        const { ics, count: n, file } = fileFor(readPrefs());
        if (!n) { ctx.toast('Nothing to add. Tick something that has entries'); return; }
        const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
        if (!window.open(url, '_blank')) { const a = Object.assign(document.createElement('a'), { href: url, download: file.name }); document.body.append(a); a.click(); a.remove(); }
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        ctx.toast(`${n} event${n === 1 ? '' : 's'} ready`);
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
  });
}
