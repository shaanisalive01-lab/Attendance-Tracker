// Home: the attendance dial, the next exam, then low-pressure study ideas.
// Deliberately no streaks, counters or readiness scores for studying: nothing here turns into a zero that judges you.
// Ideas use techniques that beat rereading (testing yourself, practice questions, explaining out loud).
import { ctx, esc, fmtPct } from './ctx.js';
import { icon } from './icons.js';
import { fmtTime, formatDay, todayISO } from './dates.js';
import { upcomingExams, daysUntil, computeStats, overallStats, crossingForecast, minutesBetween, normalizePlan, studySuggestions, MAX_TASKS } from './model.js';
import { percent, statusOf, skipAllowance, recovery } from './calc.js';
import { dialHTML } from './dial.js';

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
  return `<section class="cluster" aria-label="Overall attendance">${dialHTML(all.pct, thr, st, label)}
    <div class="read"><b class="num ${st}" data-num>${fmtPct(all.pct)}</b><span class="of">${all.attended} of ${all.held} classes · target ${thr}%</span></div>
    <p class="verdict">${esc(line)}</p></section>`;
}

function examCard(ups, today, now) {
  if (!ups.length) {
    return `<section class="empty-note"><p>No exams added yet</p><button type="button" class="primary" data-act="open-exams">Add exams</button></section>`;
  }
  const next = ups[0];
  const series = next.series ? ups.filter((e) => e.series === next.series) : [next];
  const cd = countdown(next, today, now);
  const days = new Set(series.map((e) => e.date)).size;
  return `<section class="exam" aria-label="Next exam"><div class="cd"><b>${esc(cd.big)}</b><span>${esc(cd.unit)}</span></div>
    <div class="grow"><div class="subj">${esc(examName(next))}</div>
    <div class="meta"><span>${esc(next.series || KIND[next.kind] || 'Exam')}</span><span>${esc(formatDay(next.date))}${next.start ? `, ${fmtTime(next.start)}` : ''}</span></div>
    ${series.length > 1 ? `<div class="meta"><span>${series.length} papers over ${days} days</span></div>` : ''}</div></section>`;
}

function studySection(s, today, now) {
  const tasks = normalizePlan(s.plans?.[today] || {}).tasks;
  let html = `<section class="hsec"><h2 class="htitle">Today's study</h2>`;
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
  const stats = computeStats(s), thr = s.settings.threshold;
  const risky = s.subjects.map((sub) => ({ sub, x: stats[sub.id] })).filter(({ x }) => x.held && statusOf(x.attended, x.held, thr) === 'red');
  if (!risky.length) return '';
  return `<section class="hsec"><h2 class="htitle">Below ${thr}%</h2><ul class="hlist">${risky.map(({ sub, x }) => {
    const f = crossingForecast(s, sub.id, today, thr);
    const line = f?.kind === 'recover' ? `Attend every class: back at ${thr}% on ${formatDay(f.date)}` : f?.kind === 'unreachable' ? `Can't reach ${thr}% this semester. Talk to your class advisor` : '';
    return `<li><div class="grow"><div class="subj">${esc(sub.name)}</div><div class="meta">${esc(line)}</div></div><span class="pc red">${fmtPct(percent(x.attended, x.held))}</span></li>`;
  }).join('')}</ul></section>`;
}

function comingUp(ups, today) {
  if (ups.length < 2) return '';
  return `<section class="hsec"><div class="hrow"><h2 class="htitle">Coming up</h2><button type="button" class="textbtn" data-act="open-exams">All exams</button></div>
    <ul class="hlist">${ups.slice(1, 5).map((e) => { const d = daysUntil(e.date, today); return `<li><div class="dleft"><b>${d}</b><small>${d === 1 ? 'day' : 'days'}</small></div>
      <div class="grow"><div class="subj">${esc(examName(e))}</div><div class="meta">${esc(e.series || '')} · ${esc(formatDay(e.date))}${e.start ? ` · ${fmtTime(e.start)}` : ''}</div></div></li>`; }).join('')}</ul></section>`;
}

export function renderHome() {
  const s = ctx.store.state, today = todayISO(), now = nowHHMM();
  const ups = upcomingExams(s, today, now);
  return attendanceDial(s) + examCard(ups, today, now) + studySection(s, today, now) + fixSection(s, today) + comingUp(ups, today);
}
