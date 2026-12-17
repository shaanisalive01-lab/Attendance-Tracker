// Home: the next exam as a countdown, then low-pressure study ideas for today.
// Deliberately no streaks, counters or readiness scores: nothing here turns into a zero that judges you.
// Ideas use techniques that beat rereading (testing yourself, practice questions, explaining out loud).
import { ctx, esc, fmtPct } from './ctx.js';
import { icon } from './icons.js';
import { fmtTime, formatDay, todayISO } from './dates.js';
import { upcomingExams, daysUntil, computeStats, overallStats, crossingForecast, minutesBetween, normalizePlan, studySuggestions, MAX_TASKS } from './model.js';
import { percent, statusOf } from './calc.js';

const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const subjectName = (id) => ctx.store.state.subjects.find((s) => s.id === id)?.name;
export const examName = (e) => e.title || subjectName(e.subjectId) || e.code;
const KIND = { endsem: 'End sem', lab: 'Lab', ia: 'Internal', other: 'Exam' };

function countdown(e, today, now) {
  const days = daysUntil(e.date, today);
  if (days > 1) return { big: String(days), unit: 'days' };
  const start = e.start || '09:00';
  const mins = days === 0 ? minutesBetween(now, start) : minutesBetween(now, '24:00') + minutesBetween('00:00', start);
  if (days === 0 && mins <= 0) return { big: 'Now', unit: '' };
  const h = Math.floor(mins / 60), m = mins % 60;
  return { big: h ? `${h}h ${m}m` : `${m}m`, unit: 'to go' };
}

/** Overall attendance as a half-circle: the arc fills to your percentage, a tick marks your target. */
function attendanceDial(s) {
  const all = overallStats(computeStats(s));
  if (all.pct === null) return '';
  const thr = s.settings.threshold, st = statusOf(all.attended, all.held, thr);
  const R = 80, C = 100, a = Math.PI * (thr / 100);
  const at = (r) => `${(C - r * Math.cos(a)).toFixed(1)}" y1="${(C - r * Math.sin(a)).toFixed(1)}`;
  const arc = `M${C - R} ${C} A${R} ${R} 0 0 1 ${C + R} ${C}`;
  return `<section class="hsec" aria-label="Overall attendance: ${all.pct.toFixed(1)} percent, ${all.attended} of ${all.held} classes, target ${thr} percent">
    <div class="dial ${st}"><svg viewBox="0 0 200 108" aria-hidden="true"><path class="track" d="${arc}" fill="none" stroke-width="12" stroke-linecap="round" pathLength="100"/>
      <path class="val" d="${arc}" fill="none" stroke-width="12" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.min(100, all.pct).toFixed(2)} 100"/>
      <line class="mark" x1="${at(70)}" x2="${(C - 94 * Math.cos(a)).toFixed(1)}" y2="${(C - 94 * Math.sin(a)).toFixed(1)}" stroke-width="2"/></svg>
      <div class="read"><b>${fmtPct(all.pct)}</b></div></div>
    <p class="dial-cap">Overall, ${all.attended} of ${all.held} classes. Target ${thr}%</p></section>`;
}

export function renderHome() {
  const s = ctx.store.state, today = todayISO(), now = nowHHMM();
  const ups = upcomingExams(s, today, now);
  let html = '';

  if (!ups.length) {
    html += `<div class="card flat empty"><div class="badge">${icon('calendar', { size: 26 })}</div><h3>No exams added yet</h3><p>Add your IA, lab internal and end-sem dates to get a countdown.</p>
      <div class="actions"><button type="button" class="primary" data-act="open-exams">Add exams</button></div></div>`;
  } else {
    const next = ups[0];
    const series = next.series ? ups.filter((e) => e.series === next.series) : [next];
    const cd = countdown(next, today, now);
    const seriesDays = new Set(series.map((e) => e.date)).size;
    html += `<section class="hero" aria-label="Next exam">
      <div class="count"><span class="big">${esc(cd.big)}</span><span class="unit">${cd.unit === 'days' ? 'days to' : esc(cd.unit)}</span></div>
      <div class="what">${esc(examName(next))}</div>
      <div class="when">${esc(next.series || KIND[next.kind] || 'Exam')} · ${esc(formatDay(next.date))}${next.start ? ` · ${fmtTime(next.start)}` : ''}</div>
      ${series.length > 1 ? `<div class="when">${series.length} papers over ${seriesDays} days</div>` : ''}
    </section>`;
  }

  html += attendanceDial(s);

  // Today's study: ideas first, your own list if you want one. Ticking is optional and counts nothing.
  const tasks = normalizePlan(s.plans?.[today] || {}).tasks;
  html += `<section class="hsec"><h2 class="htitle">Today's study</h2>`;
  if (tasks.length) {
    html += `<ul class="tasks">${tasks.map((t) => `<li class="task ${t.done ? 'done' : ''}">
        <button type="button" class="tick" data-act="task-toggle" data-id="${esc(t.id)}" data-fk="tk:${esc(t.id)}" aria-pressed="${t.done}" aria-label="${t.done ? 'Not done: ' : 'Done: '}${esc(t.text)}">${t.done ? icon('check', { size: 18 }) : ''}</button>
        <div class="grow"><div class="ttext">${esc(t.text)}</div>${t.sid && subjectName(t.sid) ? `<div class="meta">${esc(subjectName(t.sid))}</div>` : ''}</div>
        <button type="button" class="icon-btn ghost" data-act="task-del" data-id="${esc(t.id)}" aria-label="Remove ${esc(t.text)}">${icon('x', { size: 18 })}</button></li>`).join('')}</ul>`;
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
  html += '</section>';

  // attendance that could block the exams
  const stats = computeStats(s), thr = s.settings.threshold;
  const risky = s.subjects.map((sub) => ({ sub, x: stats[sub.id] })).filter(({ x }) => x.held && statusOf(x.attended, x.held, thr) === 'red');
  if (risky.length) {
    html += `<section class="hsec"><h2 class="htitle">Attendance to fix</h2><ul class="hlist">${risky.map(({ sub, x }) => {
      const f = crossingForecast(s, sub.id, today, thr);
      const line = f?.kind === 'recover' ? `Attend every class: back at ${thr}% on ${formatDay(f.date)}` : f?.kind === 'unreachable' ? `Can't reach ${thr}% this semester. Talk to your class advisor` : '';
      return `<li><div class="grow"><div class="subj">${esc(sub.name)}</div><div class="meta">${esc(line)}</div></div><span class="pc red">${fmtPct(percent(x.attended, x.held))}</span></li>`;
    }).join('')}</ul></section>`;
  }

  // what's coming
  if (ups.length > 1) {
    html += `<section class="hsec"><div class="hrow"><h2 class="htitle">Coming up</h2><button type="button" class="ghost link" data-act="open-exams">All exams</button></div>
      <ul class="hlist">${ups.slice(1, 5).map((e) => { const d = daysUntil(e.date, today); return `<li><div class="dleft"><b>${d}</b><small>${d === 1 ? 'day' : 'days'}</small></div>
        <div class="grow"><div class="subj">${esc(examName(e))}</div><div class="meta">${esc(e.series || '')} · ${esc(formatDay(e.date))}${e.start ? ` · ${fmtTime(e.start)}` : ''}</div></div></li>`; }).join('')}</ul></section>`;
  }
  return html;
}
