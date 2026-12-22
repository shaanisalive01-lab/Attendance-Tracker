// Home: the attendance dial, the next exam, then low-pressure study ideas.
// Deliberately no streaks, counters or readiness scores for studying: nothing here turns into a zero that judges you.
// Ideas use techniques that beat rereading (testing yourself, practice questions, explaining out loud).
import { ctx, esc, fmtPct } from './ctx.js';
import { icon } from './icons.js';
import { fmtTime, formatDay, todayISO } from './dates.js';
import { upcomingExams, daysUntil, computeStats, overallStats, crossingForecast, targetFor, minutesBetween, normalizePlan, studySuggestions, MAX_TASKS } from './model.js';
import { percent, statusOf, skipAllowance, recovery } from './calc.js';
import { batteryHTML } from './dial.js';

const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const subjectName = (id) => ctx.store.state.subjects.find((s) => s.id === id)?.name;
export const examName = (e) => e.title || subjectName(e.subjectId) || e.code;
const KIND = { endsem: 'End sem', lab: 'Lab', ia: 'Internal', other: 'Exam' };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 'es'}`;

function countdown(e, today, now) {
  const days = daysUntil(e.date, today);
  if (days > 1) return { big: String(days), unit: 'days' };
  const start = e.start || '09:00';
  const mins = days === 0 ? minutesBetween(now, start) : minutesBetween(now, '24:00') + minutesBetween('00:00', start);
  if (days === 0 && mins <= 0) return { big: 'Now', unit: '' };
  const h = Math.floor(mins / 60), m = mins % 60;
  return { big: h ? `${h}h ${m}m` : `${m}m`, unit: 'to go' };
}

/** Overall attendance as the dial, with the one sentence that matters: how many you can miss, or how many to win back. */
function attendanceDial(s) {
  const all = overallStats(computeStats(s));
  if (all.pct === null) return '';
  const thr = s.settings.threshold, st = statusOf(all.attended, all.held, thr);
  const skip = skipAllowance(all.attended, all.held, thr);
  const line = st === 'red' ? `Attend the next ${plural(recovery(all.attended, all.held, thr), 'class')} in a row to reach ${thr}%`
    : skip ? `You can miss ${plural(skip, 'class')} and stay at ${thr}% or above` : `Right on ${thr}%. Every class counts now`;
  const label = `Overall attendance ${all.pct.toFixed(1)} percent, ${all.attended} of ${all.held} classes, target ${thr} percent`;
  const sticker = st === 'red' ? `need ${recovery(all.attended, all.held, thr)} in a row` : skip ? `can miss ${skip}` : 'right on the line';
  return `<section class="cluster ${st}" aria-label="Overall attendance"><span class="sticker">${esc(sticker)}</span>
    <div class="lbl">Attendance battery</div><b class="num" data-num>${fmtPct(all.pct)}</b>${batteryHTML(all.pct, thr, st, label)}
    <p class="cap">${all.attended} of ${all.held} classes · target ${thr}%</p><p class="verdict">${esc(line)}</p></section>`;
}

function examRail(ups, today, now) {
  if (!ups.length) {
    return `<section class="empty-note"><p>No exams added yet</p><button type="button" class="primary" data-act="open-exams">Add exams</button></section>`;
  }
  return `<section class="hsec" aria-label="Exams"><button type="button" class="sechead" data-act="open-exams">Exams<span aria-hidden="true">${icon('chevron-right', { size: 20 })}</span></button>
    <ul class="rail">${ups.slice(0, 8).map((e, k) => {
    const cd = countdown(e, today, now);
    return `<li class="xt ${k === 0 ? 'first' : ''}"><div class="cd ${cd.big.length > 3 ? 'long' : ''}"><b>${esc(cd.big)}</b><span>${esc(cd.unit)}</span></div>
      <span class="subj">${esc(examName(e))}</span><span class="meta">${esc(e.series || KIND[e.kind] || 'Exam')}</span><span class="meta">${esc(formatDay(e.date))}${e.start ? `, ${fmtTime(e.start)}` : ''}</span></li>`;
  }).join('')}</ul></section>`;
}

function studySection(s, today, now) {
  const tasks = normalizePlan(s.plans?.[today] || {}).tasks;
  let html = `<section class="hsec"><h2 class="htitle">Today's quests</h2>`;
  if (tasks.length) {
    html += `<ul class="tasks">${tasks.map((t) => `<li class="task ${t.done ? 'done' : ''}">
        <button type="button" class="tick" data-act="task-toggle" data-id="${esc(t.id)}" data-fk="tk:${esc(t.id)}" aria-pressed="${t.done}" aria-label="${t.done ? 'Not done: ' : 'Done: '}${esc(t.text)}">${t.done ? icon('check', { size: 16 }) : ''}</button>
        <div class="grow"><div class="ttext">${esc(t.text)}</div>${t.sid && subjectName(t.sid) ? `<div class="meta">${esc(subjectName(t.sid))}</div>` : ''}</div>
        <button type="button" class="icon-btn" data-act="task-del" data-id="${esc(t.id)}" aria-label="Remove ${esc(t.text)}">${icon('x', { size: 18 })}</button></li>`).join('')}</ul>`;
  } else {
    html += '<p class="hint lead-in">No pressure. Tap one if it fits your day</p>';
  }
  const have = new Set(tasks.map((t) => t.text.toLowerCase()));
  const sugs = tasks.length < 3 ? studySuggestions(s, today, now, subjectName).filter((x) => !have.has(x.text.toLowerCase())) : [];
  if (sugs.length) {
    html += `<div class="sugs">${tasks.length ? '<div class="meta sugs-label">More ideas</div>' : ''}${sugs.map((x) =>
      `<button type="button" class="sug" data-act="task-suggest" data-text="${esc(x.text)}" data-sid="${esc(x.sid)}" data-mins="${x.mins}" aria-label="Add to today: ${esc(x.text)}">${icon('plus', { size: 16 })}<span>${esc(x.text)}</span></button>`).join('')}</div>`;
  }
  if (tasks.length < MAX_TASKS) {
    html += `<div class="addrow"><label for="taskText" class="sr-only">Add your own</label><input id="taskText" placeholder="Add your own" autocomplete="off" enterkeyhint="done">
      <button type="button" data-act="task-add" aria-label="Add">${icon('plus', { size: 18 })}</button></div>`;
  }
  return html + '</section>';
}

function fixSection(s, today) {
  const stats = computeStats(s);
  const risky = s.subjects.map((sub) => ({ sub, x: stats[sub.id], thr: targetFor(s, sub.id) })).filter(({ x, thr }) => x.held && statusOf(x.attended, x.held, thr) === 'red');
  if (!risky.length) return '';
  return `<section class="hsec"><h2 class="htitle">Below target</h2><ul class="hlist">${risky.map(({ sub, x, thr }) => {
    const f = crossingForecast(s, sub.id, today, thr);
    const line = f?.kind === 'recover' ? `Attend every class: back at ${thr}% on ${formatDay(f.date)}` : f?.kind === 'unreachable' ? `Can't reach ${thr}% this semester. Talk to your class advisor` : `Target ${thr}%`;
    return `<li><div class="grow"><div class="subj">${esc(sub.name)}</div><div class="meta">${esc(line)}</div></div><span class="pc red">${fmtPct(percent(x.attended, x.held))}</span></li>`;
  }).join('')}</ul></section>`;
}

function welcome(s) {
  if (s.template.length || s.subjects.length) return '';
  const step = (act, n, t, sub) => `<button type="button" class="list-btn" data-act="${act}"><span class="lead">${n}</span><span><strong>${t}</strong><small>${sub}</small></span><span class="chev" aria-hidden="true">›</span></button>`;
  return `<section class="card welcome"><h2>Welcome to Quorum</h2><p class="hint" style="margin:4px 0 14px">Three quick steps and it starts doing the maths for you.</p>
    ${step('open-timetable', '1️⃣', 'Add your timetable', 'Photo, PDF, paste or type it in')}${step('open-previous', '2️⃣', 'Add your attendance so far', 'From your college report, or the totals')}${step('open-exams', '3️⃣', 'Add your exams', 'Read them from a photo, or add them by hand')}</section>`;
}

export function renderHome() {
  const s = ctx.store.state, today = todayISO(), now = nowHHMM();
  const ups = upcomingExams(s, today, now);
  return welcome(s) + attendanceDial(s) + examRail(ups, today, now) + studySection(s, today, now) + fixSection(s, today);
}
