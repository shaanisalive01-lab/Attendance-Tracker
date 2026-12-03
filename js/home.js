// Home: the next exam as a countdown, plus a few nudges that are known to help people follow through:
// a concrete "when / where / what" plan for today (implementation intentions), a visible streak,
// one clear thing to revise next, and progress you can see growing.
import { ctx, esc, fmtPct } from './ctx.js';
import { icon } from './icons.js';
import { fmtTime, formatDay, todayISO } from './dates.js';
import { upcomingExams, daysUntil, studyDaysBefore, revisionPick, planStreak, computeStats, crossingForecast, minutesBetween } from './model.js';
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

const readyChips = (e) => `<div class="ready" role="group" aria-label="How ready are you for ${esc(examName(e))}?">${READY.map((label, v) =>
  `<button type="button" data-act="exam-ready" data-id="${esc(e.id)}" data-v="${v}" aria-pressed="${(e.readiness ?? 0) === v}" data-fk="rd:${esc(e.id)}:${v}">${esc(label)}</button>`).join('')}</div>`;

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

    // overall readiness for the next series: progress you can see filling up
    const pct = Math.round((series.reduce((a, e) => a + (e.readiness ?? 0), 0) / (series.length * 4)) * 100);
    html += `<div class="card"><div class="row-top"><strong>Ready for ${esc(next.series || 'it')}</strong><span class="chip type">${pct}%</span></div>
      <div class="bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
      <p class="hint" style="margin:6px 0 0">Rate each paper below as you revise. Small steps count.</p></div>`;

    const pick = revisionPick(s, today, now);
    if (pick) html += `<div class="card focus"><div class="eyebrow">${icon('zap', { size: 14 })} Revise today</div>
      <div class="subj">${esc(examName(pick))}</div>
      <p class="hint" style="margin:4px 0 8px">${daysUntil(pick.date, today)} days left and marked “${esc(READY[pick.readiness ?? 0])}”. It needs your time most right now.</p>${readyChips(pick)}</div>`;
  }

  // today's plan: when, where, what (an if-then plan makes it far more likely to happen)
  const plan = s.plans?.[today];
  const streak = planStreak(s, today);
  html += `<div class="card"><div class="row-top"><h3 style="margin:0">Today's study plan</h3>${streak ? `<span class="chip green">${icon('check', { size: 14 })}${streak}-day streak</span>` : ''}</div>`;
  if (plan && plan.what && !ctx.ui.editPlan) {
    html += `<p class="plan">At <strong>${esc(plan.when ? fmtTime(plan.when) : 'a set time')}</strong>${plan.where ? ` in <strong>${esc(plan.where)}</strong>` : ''}, I will <strong>${esc(plan.what)}</strong>.</p>
      <div class="actions"><button type="button" class="${plan.done ? '' : 'primary'}" data-act="plan-done" aria-pressed="${!!plan.done}">${icon('check', { size: 18 })}${plan.done ? 'Done today' : 'Mark as done'}</button><button type="button" data-act="plan-edit">Change</button></div>`;
  } else {
    const p = plan || {};
    html += `<p class="hint" style="margin-top:4px">Decide exactly when and where. People who do follow through far more often.</p>
      <div class="grid2"><div class="field"><label for="planWhen">When</label><input id="planWhen" type="time" value="${esc(p.when || '19:00')}"></div>
      <div class="field"><label for="planWhere">Where</label><input id="planWhere" value="${esc(p.where || '')}" placeholder="Library"></div></div>
      <div class="field"><label for="planWhat">I will</label><input id="planWhat" value="${esc(p.what || '')}" placeholder="${esc(ups[0] ? `revise ${examName(revisionPick(s, today, now) || ups[0])} for 45 minutes` : 'revise one chapter')}"></div>
      <button type="button" class="primary" data-act="plan-save">Save plan</button>`;
  }
  html += '</div>';

  // attendance that could block the exams
  const stats = computeStats(s), thr = s.settings.threshold;
  const risky = s.subjects.map((sub) => ({ sub, x: stats[sub.id] })).filter(({ x }) => x.held && statusOf(x.attended, x.held, thr) === 'red');
  if (risky.length) {
    html += `<div class="card"><h3>Attendance to fix before end sems</h3>${risky.map(({ sub, x }) => {
      const f = crossingForecast(s, sub.id, today, thr);
      const line = f?.kind === 'recover' ? `Attend every class and you are back at ${thr}% on ${formatDay(f.date)}.` : f?.kind === 'unreachable' ? `Even full attendance will not reach ${thr}% this semester. Talk to your class advisor early.` : '';
      return `<div class="risk"><div class="row-top"><strong>${esc(sub.name)}</strong><span class="chip red">${fmtPct(percent(x.attended, x.held))}</span></div><p class="hint" style="margin:2px 0 0">${esc(line)}</p></div>`;
    }).join('')}</div>`;
  }

  // what's coming
  if (ups.length) {
    html += `<div class="card"><div class="row-top"><h3 style="margin:0">Coming up</h3><button type="button" data-act="open-exams" style="min-height:40px">All exams</button></div>
      <ul class="examlist">${ups.slice(0, 8).map((e) => `<li><div class="d"><b>${daysUntil(e.date, today) || 'Today'}</b><small>${daysUntil(e.date, today) ? 'days' : ''}</small></div>
        <div class="t"><div class="subj">${esc(examName(e))}</div><div class="meta">${esc(e.series || '')} · ${esc(formatDay(e.date))}${e.start ? ` · ${fmtTime(e.start)}` : ''}</div>${readyChips(e)}</div></li>`).join('')}</ul></div>`;
  }
  return html;
}
