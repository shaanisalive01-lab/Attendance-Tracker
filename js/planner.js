// Safe-to-skip planner: pick a day, see what skipping every unmarked class that day does to each subject.
import { ctx, esc, fmtPct, fmtDelta } from './ctx.js';
import { icon } from './icons.js';
import { showSheet } from './sheet-core.js';
import { addDays, formatLong, isISODate, todayISO } from './dates.js';
import { skipDayPlan } from './model.js';

let date = null;

export function openPlanner(d, back = null) {
  date = d && isISODate(d) ? d : addDays(todayISO(), 1);
  draw(back);
}

function draw(back) {
  const s = ctx.store.state, thr = s.settings.threshold;
  const plan = skipDayPlan(s, date);
  const rows = plan.items.map((i) => `<div class="card"><div class="row-top"><div><div class="subj">${esc(i.name)}</div>
      <div class="meta">${i.k} class${i.k === 1 ? '' : 'es'} that day · ${fmtPct(i.before)} → <strong>${fmtPct(i.after)}</strong> (${esc(fmtDelta(i.before === null ? null : i.after - i.before)) || 'no change'})</div></div>
      <span class="chip ${i.ok ? 'green' : 'red'}">${icon(i.ok ? 'check' : 'x', { size: 14 })}${i.ok ? 'Stays above' : 'Drops below'} ${thr}%</span></div></div>`).join('');
  const verdict = plan.empty ? '<div class="assume">' + icon('info', { size: 18 }) + '<span>No unmarked classes on this day, so skipping changes nothing.</span></div>'
    : plan.allOk ? `<div class="callout green">${icon('check', { size: 18 })}<span><strong>Safe to take the whole day off.</strong> Every subject stays at or above ${thr}%.</span></div>`
    : `<div class="callout red">${icon('alert', { size: 18 })}<span><strong>Not safe for every subject.</strong> Some would drop below ${thr}%. Attend those, skip the rest.</span></div>`;
  showSheet({
    title: 'Plan a day off', back: back || ctx.closeSheet, keepScroll: true,
    html: `<div class="card"><div class="field" style="margin:0"><label for="pd">Day to skip</label><input id="pd" type="date" data-sin="d" value="${esc(date)}"></div><p class="hint">${esc(formatLong(date))}</p></div>
      ${verdict}${rows}
      <p class="assume">${icon('info', { size: 18 })}<span>Uses today's totals and only counts that day. Your target of ${thr}% is your own setting, not an official VTU rule.</span></p>`,
    inputs: { d: (el) => { if (isISODate(el.value)) { date = el.value; draw(back); } } },
  });
}
