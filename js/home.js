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

    const pick = revisionPick(s, today, now);
    if (pick) html += `<section class="hsec"><h2 class="htitle">${icon('zap', { size: 16 })}Revise today</h2>
      <div class="pick"><div class="subj">${esc(examName(pick))}</div><p class="hint">${daysUntil(pick.date, today)} days left. It needs your time most right now.</p>${meter(pick)}</div></section>`;
  }

  // today's plan: when, where, what (an if-then plan makes it far more likely to happen)
  const plan = s.plans?.[today];
  const streak = planStreak(s, today);
  html += `<section class="hsec"><div class="hrow"><h2 class="htitle">Today's plan</h2>${streak ? `<span class="chip green">${icon('check', { size: 14 })}${streak}-day streak</span>` : ''}</div>`;
  if (plan && plan.what && !ctx.ui.editPlan) {
    html += `<p class="plan">At <strong>${esc(plan.when ? fmtTime(plan.when) : 'a set time')}</strong>${plan.where ? ` in <strong>${esc(plan.where)}</strong>` : ''}, I will <strong>${esc(plan.what)}</strong>.</p>
      <div class="actions"><button type="button" class="${plan.done ? '' : 'primary'}" data-act="plan-done" aria-pressed="${!!plan.done}">${icon('check', { size: 18 })}${plan.done ? 'Done today' : 'Mark as done'}</button><button type="button" class="ghost" data-act="plan-edit">Change</button></div>`;
  } else {
    const p = plan || {};
    html += `<p class="hint">Pick a time and place. You are far more likely to do it.</p>
      <div class="plan-form"><div class="field"><label for="planWhen">When</label><input id="planWhen" type="time" value="${esc(p.when || '19:00')}"></div>
      <div class="field"><label for="planWhere">Where</label><input id="planWhere" value="${esc(p.where || '')}" placeholder="Library"></div></div>
      <div class="field"><label for="planWhat">I will</label><input id="planWhat" value="${esc(p.what || '')}" placeholder="${esc(ups[0] ? `revise ${examName(revisionPick(s, today, now) || ups[0])} for 45 minutes` : 'revise one chapter')}"></div>
      <button type="button" class="primary" data-act="plan-save">Save plan</button>`;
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
