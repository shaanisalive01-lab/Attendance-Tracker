// Month calendar heatmap: each day coloured by what was marked. Tap a day to open it in Attendance.
import { ctx, esc } from './ctx.js';
import { icon } from './icons.js';
import { showSheet } from './sheet-core.js';
import { addDays, formatLong, todayISO, weekday } from './dates.js';
import { instancesBetween } from './model.js';

let ym = null; // 'YYYY-MM'

const monthStart = (m) => `${m}-01`;
function shift(m, n) { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
const daysIn = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };

function dayState(list) {
  if (!list.length) return { k: 'empty' };
  const counted = list.filter((i) => i.status !== 'C' && i.status !== 'H');
  if (counted.length && counted.every((i) => i.status === 'R')) return { k: 'recorded' };
  const real = list.filter((i) => i.status !== 'C' && i.status !== 'R');
  if (list.every((i) => i.status === 'H')) return { k: 'holiday' };
  if (!real.length) return { k: 'cancelled' };
  const a = real.filter((i) => i.status === 'A').length, m = real.filter((i) => i.status === 'M').length, n = real.filter((i) => i.status === null).length;
  if (n === real.length) return { k: 'todo' };
  if (m === 0 && n === 0) return { k: 'all' };
  if (a === 0 && n === 0) return { k: 'none' };
  return { k: 'mixed' };
}
const LABEL = { recorded: 'already marked (in your totals)', all: 'all attended', none: 'all missed', mixed: 'mixed', todo: 'not marked', holiday: 'holiday', cancelled: 'no class', empty: 'no classes' };
const MARK = { all: 'check', none: 'x', mixed: 'minus', recorded: 'check' };

export function openCalendar(month, back = null) {
  ym = month || todayISO().slice(0, 7);
  draw(back);
}

function draw(back) {
  const first = monthStart(ym), n = daysIn(ym), last = `${ym}-${String(n).padStart(2, '0')}`;
  const byDate = {};
  for (const i of instancesBetween(ctx.store.state, first, last)) (byDate[i.date] ||= []).push(i);
  const lead = weekday(first) - 1, t = todayISO();
  const cells = [...Array(lead).fill('<span></span>')];
  for (let d = 1; d <= n; d++) {
    const date = `${ym}-${String(d).padStart(2, '0')}`;
    const st = dayState(byDate[date] || []);
    const exams = (ctx.store.state.exams || []).filter((e) => e.date === date);
    cells.push(`<button type="button" class="cal ${st.k} ${date === t ? 'today' : ''} ${exams.length ? 'exam' : ''}" data-sact="open" data-date="${date}" aria-label="${esc(formatLong(date))}, ${LABEL[st.k]}${exams.length ? `, ${exams.length} exam${exams.length === 1 ? '' : 's'}` : ''}">
      <span>${d}</span>${MARK[st.k] ? icon(MARK[st.k], { size: 12 }) : ''}</button>`);
  }
  const title = new Date(first + 'T12:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  showSheet({
    title: 'Calendar', back: back || ctx.closeSheet, keepScroll: true,
    html: `<div class="daybar"><button type="button" class="icon-btn" data-sact="prev" aria-label="Previous month">${icon('chevron-left', { size: 22 })}</button>
      <div class="title" style="text-align:center"><strong>${esc(title)}</strong></div>
      <button type="button" class="icon-btn" data-sact="next" aria-label="Next month">${icon('chevron-right', { size: 22 })}</button></div>
      <div class="calgrid" role="group" aria-label="${esc(title)}">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => `<small class="dow">${x}</small>`).join('')}${cells.join('')}</div>
      <ul class="legend"><li><i class="sw all"></i>${icon('check', { size: 12 })} All attended</li><li><i class="sw mixed"></i>${icon('minus', { size: 12 })} Mixed</li><li><i class="sw none"></i>${icon('x', { size: 12 })} All missed</li>
        <li><i class="sw exam"></i> Exam day</li><li><i class="sw todo"></i> Not marked</li><li><i class="sw recorded"></i>${icon('check', { size: 12 })} Already marked</li><li><i class="sw holiday"></i> Holiday or no class</li></ul>`,
    acts: {
      prev: () => { ym = shift(ym, -1); draw(back); }, next: () => { ym = shift(ym, 1); draw(back); },
      open: (el) => { ctx.ui.date = el.dataset.date; ctx.render(); ctx.closeSheet(); ctx.goTo(2); },
    },
  });
}
void addDays;
