// Add previous attendance: from a college report, per-subject opening balance, or bulk marking by date range.
import { ctx, esc } from './ctx.js';
import { showSheet, errorBox, focusErrors } from './sheet-core.js';
import { addDays, formatLong, fmtTime, isISODate, todayISO, eachDate } from './dates.js';
import { computeStats, findSubject, instancesBetween, logKey, newId } from './model.js';
import { createReportTab } from './report-tab.js';

let tab = 'report';
let report = null;
let backTo = null;
let totals = null;   // {errors, vals:{sid:{a,h,asOf}}}
let range = null;    // {from,to,errors,insts:[],marks:{}}

export function openPrevious(back = null) {
  backTo = back;
  report = createReportTab(() => draw(true));
  const s = ctx.store.state;
  const stats = computeStats(s);
  totals = { errors: [], vals: Object.fromEntries(s.subjects.map((x) => {
    const o = s.opening[x.id];
    return [x.id, { a: o ? String(o.attended) : '', h: o ? String(o.held) : '', asOf: o?.asOf || todayISO() }];
  })) };
  const yesterday = addDays(todayISO(), -1);
  const lo = s.settings.semStart || yesterday;
  range = { from: lo > yesterday ? yesterday : lo, to: yesterday, errors: [], insts: null, marks: {} };
  void stats;
  draw();
}

function draw(keepScroll = false) {
  const body = tab === 'report' ? report.html() : tab === 'totals' ? totalsHtml() : rangeHtml();
  showSheet({
    title: 'Previous attendance', back: backTo, keepScroll,
    html: `<div class="tabbar" role="group" aria-label="Method" style="grid-template-columns:repeat(3,1fr)">
      <button type="button" data-sact="tab" data-t="report" aria-pressed="${tab === 'report'}">From report</button>
      <button type="button" data-sact="tab" data-t="totals" aria-pressed="${tab === 'totals'}">Subject totals</button>
      <button type="button" data-sact="tab" data-t="range" aria-pressed="${tab === 'range'}">Date range</button></div>${body}`,
    acts: { tab: (el) => { tab = el.dataset.t; draw(); }, saveTotals, addSubject, showRange, rm, day: dayBulk, all: allBulk, apply, ...report.acts },
    inputs: {
      tot: (el) => { const [, sid, f] = el.dataset.sin.split(':'); totals.vals[sid][f] = el.value; },
      rng: (el) => { range[el.dataset.sin.split(':')[1]] = el.value; },
      ...report.inputs,
    },
  });
}

// ---------- (a) opening balances ----------
function totalsHtml() {
  const s = ctx.store.state;
  const stats = computeStats(s);
  return `<p class="hint" style="margin-top:0">Enter how many classes were <strong>held</strong> and how many you <strong>attended</strong> up to today. This is kept as a separate opening balance and is added to classes you log in the app. Entering it again replaces the previous opening balance.</p>
  ${errorBox(totals.errors)}
  ${s.subjects.length ? s.subjects.map((sub) => {
    const v = totals.vals[sub.id] || { a: '', h: '', asOf: todayISO() };
    const st = stats[sub.id];
    return `<section class="card" aria-label="${esc(sub.name)}"><div class="subj">${esc(sub.name)}</div>
      <div class="grid2"><div class="field"><label for="a-${sub.id}">Attended</label><input id="a-${sub.id}" inputmode="numeric" pattern="[0-9]*" data-sin="tot:${sub.id}:a" value="${esc(v.a)}"></div>
      <div class="field"><label for="h-${sub.id}">Held</label><input id="h-${sub.id}" inputmode="numeric" pattern="[0-9]*" data-sin="tot:${sub.id}:h" value="${esc(v.h)}"></div></div>
      <div class="field"><label for="d-${sub.id}">Counted up to (date)</label><input id="d-${sub.id}" type="date" data-sin="tot:${sub.id}:asOf" value="${esc(v.asOf)}"></div>
      <p class="hint">Logged in the app so far: ${st.logged.attended}/${st.logged.held} (separate from this).</p></section>`;
  }).join('') : '<div class="card empty"><p>No subjects yet. Add one below, or set up your timetable first.</p></div>'}
  <div class="card"><h3>Add a subject</h3><div class="field"><label for="newSub">Subject name</label><input id="newSub" autocomplete="off"></div>
  <button type="button" data-sact="addSubject">Add subject</button></div>
  <div class="actions"><button type="button" class="primary" data-sact="saveTotals" ${s.subjects.length ? '' : 'disabled'}>Save opening balances</button></div>`;
}

function addSubject() {
  const input = document.getElementById('newSub');
  const name = input.value.replace(/\s+/g, ' ').trim();
  if (!name) { totals.errors = ['Enter a subject name.']; draw(true); focusErrors(); return; }
  if (findSubject(ctx.store.state, name)) { totals.errors = [`"${name}" already exists.`]; draw(true); focusErrors(); return; }
  const id = newId();
  ctx.store.commit(`Subject "${name}" added`, (d) => { d.subjects.push({ id, name }); });
  totals.vals[id] = { a: '', h: '', asOf: todayISO() };
  totals.errors = [];
  draw(true);
}

function saveTotals() {
  const s = ctx.store.state;
  const errs = [], next = {};
  for (const sub of s.subjects) {
    const v = totals.vals[sub.id];
    if (v.a.trim() === '' && v.h.trim() === '') continue;
    if (!/^\d{1,5}$/.test(v.a.trim()) || !/^\d{1,5}$/.test(v.h.trim())) { errs.push(`${sub.name}: enter whole numbers for both attended and held.`); continue; }
    const a = Number(v.a), h = Number(v.h);
    if (a > h) { errs.push(`${sub.name}: attended (${a}) cannot be more than held (${h}).`); continue; }
    if (!isISODate(v.asOf)) { errs.push(`${sub.name}: pick a valid date.`); continue; }
    next[sub.id] = { attended: a, held: h, asOf: v.asOf };
  }
  totals.errors = errs;
  if (errs.length) { draw(true); focusErrors(); return; }
  ctx.store.commit('Opening balances saved', (d) => { d.opening = next; });
  draw(true);
}

// ---------- (b) date range ----------
function rangeHtml() {
  const s = ctx.store.state;
  const setup = !s.template.length || !s.settings.semStart ? '<div class="card empty"><p>Set up your timetable and semester dates first. Range marking uses your timetable.</p></div>' : '';
  const insts = range.insts;
  let list = '';
  if (insts) {
    const changes = changeCount();
    const name = (id) => s.subjects.find((x) => x.id === id)?.name ?? '';
    const warn = s.subjects.filter((x) => s.opening[x.id]?.asOf && s.opening[x.id].asOf >= range.from).map((x) => x.name);
    const days = [...new Set(insts.map((i) => i.date))];
    list = `${warn.length ? `<p class="assume"><strong>Possible double counting:</strong> the opening balance for ${esc(warn.join(', '))} already covers dates inside this range. Marking them here adds to it.</p>` : ''}
      ${range.recorded ? `<p class="assume">${range.recorded} class${range.recorded === 1 ? ' is' : 'es are'} already marked through your subject totals, so ${range.recorded === 1 ? 'it is' : 'they are'} not listed here.</p>` : ''}
      <div class="card"><strong>Mark everything in this range</strong><p class="hint">Holidays? Set those days to “Clear” after.</p>
      <div class="grid3"><button type="button" data-sact="all" data-v="A">All attended</button><button type="button" data-sact="all" data-v="M">All missed</button><button type="button" data-sact="all" data-v="N">Clear all</button></div></div>
      ${days.length ? days.map((date) => `<div class="daybox"><h3><span>${esc(formatLong(date))}</span><span class="mini">
        <button type="button" data-sact="day" data-date="${date}" data-v="A" aria-label="Mark all of ${esc(formatLong(date))} attended">All ✓</button>
        <button type="button" data-sact="day" data-date="${date}" data-v="M" aria-label="Mark all of ${esc(formatLong(date))} missed">All ✕</button>
        <button type="button" data-sact="day" data-date="${date}" data-v="N" aria-label="Clear ${esc(formatLong(date))}">Clear</button></span></h3>
        ${insts.filter((i) => i.date === date).map((i) => {
          const k = logKey(i.date, i.slotId), cur = range.marks[k] ?? 'N';
          const b = (v, t) => `<button type="button" data-sact="rm" data-k="${esc(k)}" data-v="${v}" data-fk="r:${esc(k)}:${v}" aria-pressed="${cur === v}" aria-label="${esc(name(i.subjectId))} ${fmtTime(i.start)}: ${t}">${t}</button>`;
          return `<div class="card" role="group" aria-label="${esc(name(i.subjectId))} ${fmtTime(i.start)}"><div class="row-top"><div class="subj">${esc(name(i.subjectId))}</div><span class="time">${fmtTime(i.start)}</span></div>
          <div class="seg">${b('A', 'Attended')}${b('M', 'Missed')}${b('N', 'Not yet')}</div></div>`;
        }).join('')}</div>`).join('') : '<div class="card empty"><p>No classes fall in this range.</p></div>'}
      <div class="actions"><button type="button" class="primary" data-sact="apply" ${changes ? '' : 'disabled'}>Apply ${changes} change${changes === 1 ? '' : 's'}</button></div>`;
  }
  return `<p class="hint" style="margin-top:0">Pick dates, then mark whole days or single classes. Nothing changes until you press Apply.</p>${setup}${errorBox(range.errors)}
    <div class="grid2"><div class="field"><label for="rf">From</label><input id="rf" type="date" data-sin="rng:from" value="${esc(range.from)}"></div>
    <div class="field"><label for="rt">To</label><input id="rt" type="date" data-sin="rng:to" value="${esc(range.to)}"></div></div>
    <button type="button" data-sact="showRange" ${setup ? 'disabled' : ''}>Show classes in range</button><div style="height:14px"></div>${list}`;
}

function showRange() {
  const errs = [];
  if (!isISODate(range.from) || !isISODate(range.to)) errs.push('Pick both dates.');
  else if (range.from > range.to) errs.push('“From” must be on or before “To”.');
  else if ([...eachDate(range.from, range.to)].length > 400) errs.push('Choose a range of at most 400 days.');
  range.errors = errs;
  if (errs.length) { range.insts = null; draw(true); focusErrors(); return; }
  const all = instancesBetween(ctx.store.state, range.from, range.to);
  range.recorded = all.filter((i) => i.status === 'R').length; // already counted in opening totals: not markable here
  range.insts = all.filter((i) => i.status !== 'R');
  range.marks = Object.fromEntries(range.insts.map((i) => [logKey(i.date, i.slotId), i.status ?? 'N']));
  draw(true);
}
const original = (k) => { const [date, slot] = k.split('|'); return range.insts.find((i) => i.date === date && i.slotId === slot)?.status ?? 'N'; };
const changeCount = () => Object.keys(range.marks).filter((k) => range.marks[k] !== original(k)).length;
const rm = (el) => { range.marks[el.dataset.k] = el.dataset.v; draw(true); };
const dayBulk = (el) => { for (const i of range.insts.filter((x) => x.date === el.dataset.date)) range.marks[logKey(i.date, i.slotId)] = el.dataset.v; draw(true); };
const allBulk = (el) => { for (const k of Object.keys(range.marks)) range.marks[k] = el.dataset.v; draw(true); };

function apply() {
  const byKey = Object.fromEntries(range.insts.map((i) => [logKey(i.date, i.slotId), i]));
  const n = changeCount();
  ctx.store.commit(`Range attendance applied (${n} change${n === 1 ? '' : 's'})`, (d) => {
    for (const [k, v] of Object.entries(range.marks)) {
      if (v === original(k)) continue;
      if (v === 'N') delete d.logs[k]; else d.logs[k] = { sid: byKey[k].subjectId, st: v };
    }
  });
  showRange();
}
