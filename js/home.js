// Home: the next exam as a countdown, plus a few nudges that are known to help people follow through:
// a concrete "when / where / what" plan for today (implementation intentions), a visible streak,
// one clear thing to revise next, and progress you can see growing.
import { ctx, esc, fmtPct } from './ctx.js';
import { icon } from './icons.js';
import { fmtTime, formatDay, todayISO } from './dates.js';
import { upcomingExams, daysUntil, studyDaysBefore, revisionPick, planStreak, computeStats, crossingForecast, minutesBetween, normalizePlan, studySuggestions, MAX_TASKS } from './model.js';
import { percent, statusOf } from './calc.js';

export const READY = ['Not started', 'Started', 'Halfway', 'Nearly there', 'Ready'];
const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const subjectName = (id) => ctx.store.state.subjects.find((s) => s.id === id)?.name;
export const examName = (e) => e.title || subjectName(e.subjectId) || e.code;

function countdown(e, today, now) {
  const days = daysUntil(e.date, today);
  if (days > 1) return { big: String(days), unit: 'days' };
  const start = e.start || '09:00';
  const mins = days === 0 ? minutesBetween(now, start) : minutesBetween(now, '24:00') + minutesBetween('00:00', start);
  if (days === 0 && mins <= 0) return { big: 'Now', unit: '' };
  const h = Math.floor(mins / 60), m = mins % 60;
  return { big: h ? `${h}h ${m}m` : `${m}m`, unit: 'to go' };
}

/** Readiness as one slim row of 5 tappable segments (filled up to the current level), with the level named. */
const meter = (e, size = '') => {
  const r = e.readiness ?? 0;
  return `<div class="meter ${size}" role="group" aria-label="Readiness for ${esc(examName(e))}: ${esc(READY[r])}">${READY.map((label, v) =>
    `<button type="button" class="seg-${r > 0 && v <= r ? 'on' : r === 0 && v === 0 ? 'zero' : 'off'}" data-act="exam-ready" data-id="${esc(e.id)}" data-v="${v}" aria-pressed="${r === v}" aria-label="${esc(label)}" data-fk="rd:${esc(e.id)}:${v}"></button>`).join('')}</div><div class="meter-label">${esc(READY[r])}</div>`;
};

export function renderHome() {
  const s = ctx.store.state, today = todayISO(), now = nowHHMM();
  const ups = upcomingExams(s, today, now);
  let html = '';

  if (!ups.length) {
    html += `<div class="card flat empty"><div class="badge">${icon('calendar', { size: 26 })}</div><h3>No exams added yet</h3><p>Add your IA, lab internal and end-sem dates to get a countdown and a revision plan.</p>
      <div class="actions"><button type="button" class="primary" data-act="open-exams">Add exams</button></div></div>`;
  } else {
    const next = ups[0];
    const series = next.series ? ups.filter((e) => e.series === next.series) : [next];
    const cd = countdown(next, today, now);
    const study = studyDaysBefore(s, today, series[0].date);
    const seriesDays = new Set(series.map((e) => e.date)).size;
    html += `<section class="hero" aria-label="Next exam">
      <div class="eyebrow">${esc(next.series || 'Next exam')} · ${esc(next.kind === 'endsem' ? 'End sem' : next.kind === 'lab' ? 'Lab' : next.kind === 'ia' ? 'Internal' : 'Exam')}</div>
      <div class="count"><span class="big">${esc(cd.big)}</span><span class="unit">${esc(cd.unit)}</span></div>
      <div class="what">${esc(examName(next))}${next.code && next.title ? ` <span class="code">${esc(next.code)}</span>` : ''}</div>
      <div class="when">${esc(formatDay(next.date))}${next.start ? ` · ${fmtTime(next.start)}` : ''}</div>
      ${series.length > 1 ? `<div class="sub">${esc(next.series)}: ${series.length} papers over ${seriesDays} day${seriesDays === 1 ? '' : 's'}. ${study} study day${study === 1 ? '' : 's'} before it starts, about ${(study / series.length).toFixed(1)} per paper.</div>` : `<div class="sub">${study} study day${study === 1 ? '' : 's'} before it.</div>`}
    </section>`;

    const pct = Math.round((series.reduce((a, e) => a + (e.readiness ?? 0), 0) / (series.length * 4)) * 100);
    html += `<div class="hero-foot"><span>Ready for ${esc(next.series || 'it')}</span><span class="pct-small">${pct}%</span></div>
      <div class="bar thin" aria-hidden="true"><i style="width:${pct}%"></i></div>`;

  }

  // Today's study: a short list of small, specific tasks (short lists get started), suggestions that use
  // retrieval practice instead of rereading, a focus timer per task, and a streak for any day with one task done.
  const tasks = normalizePlan(s.plans?.[today] || {}).tasks;
  const streak = planStreak(s, today);
  const doneN = tasks.filter((t) => t.done).length;
  html += `<section class="hsec"><div class="hrow"><h2 class="htitle">Today's study</h2>${streak ? `<span class="chip green">${icon('check', { size: 14 })}${streak}-day streak</span>` : ''}</div>`;
  if (tasks.length) {
    html += `<ul class="tasks">${tasks.map((t) => `<li class="task ${t.done ? 'done' : ''}">
        <button type="button" class="tick" data-act="task-toggle" data-id="${esc(t.id)}" data-fk="tk:${esc(t.id)}" aria-pressed="${t.done}" aria-label="${t.done ? 'Undo: ' : 'Done: '}${esc(t.text)}">${t.done ? icon('check', { size: 18 }) : ''}</button>
        <div class="grow"><div class="ttext">${esc(t.text)}</div><div class="meta">${t.sid && subjectName(t.sid) ? `${esc(subjectName(t.sid))} · ` : ''}${t.mins} min</div></div>
        ${t.done ? '' : `<button type="button" class="icon-btn ghost" data-act="focus-start" data-id="${esc(t.id)}" aria-label="Start a ${t.mins} minute focus timer for ${esc(t.text)}">${icon('clock', { size: 20 })}</button>`}
        <button type="button" class="icon-btn ghost" data-act="task-del" data-id="${esc(t.id)}" aria-label="Remove ${esc(t.text)}">${icon('x', { size: 18 })}</button></li>`).join('')}</ul>
      <div class="hero-foot" style="margin-top:6px"><span>${doneN} of ${tasks.length} done</span>${doneN && doneN === tasks.length ? '<span class="pct-small">All done. Rest counts too.</span>' : ''}</div>
      <div class="bar thin" aria-hidden="true"><i style="width:${Math.round((doneN / tasks.length) * 100)}%"></i></div>`;
  } else {
    html += '<p class="hint" style="margin-top:0">Pick up to 3 small tasks. Testing yourself sticks far better than rereading.</p>';
  }
  const have = new Set(tasks.map((t) => t.text.toLowerCase()));
  const sugs = tasks.length < 3 ? studySuggestions(s, today, now, subjectName).filter((x) => !have.has(x.text.toLowerCase())) : [];
  if (sugs.length) {
    html += `<div class="sugs"><div class="meta" style="margin-bottom:6px">Suggested for your next exams</div>${sugs.map((x) =>
      `<button type="button" class="sug" data-act="task-suggest" data-text="${esc(x.text)}" data-sid="${esc(x.sid)}" data-mins="${x.mins}">${icon('plus', { size: 16 })}<span>${esc(x.text)}<small>${x.mins} min</small></span></button>`).join('')}</div>`;
  }
  if (tasks.length < MAX_TASKS) {
    html += `<div class="addtask"><label for="taskText" class="sr-only">New task</label><input id="taskText" placeholder="Add your own task" autocomplete="off" enterkeyhint="done">
      <div class="addrow"><label for="taskMins" class="sr-only">Time</label><select id="taskMins">${[15, 25, 45, 60].map((m) => `<option value="${m}" ${m === 25 ? 'selected' : ''}>${m} min</option>`).join('')}</select>
      <button type="button" data-act="task-add">${icon('plus', { size: 18 })}Add</button></div></div>`;
  }
  html += '</section>';

  // attendance that could block the exams
  const stats = computeStats(s), thr = s.settings.threshold;
  const risky = s.subjects.map((sub) => ({ sub, x: stats[sub.id] })).filter(({ x }) => x.held && statusOf(x.attended, x.held, thr) === 'red');
  if (risky.length) {
    html += `<section class="hsec"><h2 class="htitle">Attendance to fix</h2><ul class="hlist">${risky.map(({ sub, x }) => {
      const f = crossingForecast(s, sub.id, today, thr);
      const line = f?.kind === 'recover' ? `Attend every class: back at ${thr}% on ${formatDay(f.date)}` : f?.kind === 'unreachable' ? `Can't reach ${thr}% this semester. Talk to your class advisor.` : '';
      return `<li><div class="grow"><div class="subj">${esc(sub.name)}</div><div class="meta">${esc(line)}</div></div><span class="chip red">${fmtPct(percent(x.attended, x.held))}</span></li>`;
    }).join('')}</ul></section>`;
  }

  // what's coming
  if (ups.length) {
    html += `<section class="hsec"><div class="hrow"><h2 class="htitle">Coming up</h2><button type="button" class="ghost link" data-act="open-exams">All exams</button></div>
      <ul class="hlist">${ups.slice(0, 5).map((e) => { const d = daysUntil(e.date, today); return `<li class="exam-row"><div class="dleft"><b>${d || '0'}</b><small>${d === 1 ? 'day' : 'days'}</small></div>
        <div class="grow"><div class="subj">${esc(examName(e))}</div><div class="meta">${esc(e.series || '')} · ${esc(formatDay(e.date))}${e.start ? ` · ${fmtTime(e.start)}` : ''}</div>${meter(e, 'small')}</div></li>`; }).join('')}</ul>
      ${ups.length > 5 ? `<p class="hint">${ups.length - 5} more after these.</p>` : ''}</section>`;
  }
  return html;
}
