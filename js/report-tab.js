// "From report" tab of Previous attendance: read a college attendance report, match courses to subjects, save totals.
import { ctx, esc, fmtPct } from './ctx.js';
import { icon } from './icons.js';
import { errorBox, focusErrors } from './sheet-core.js';
import { isISODate, todayISO, formatLong } from './dates.js';
import { findSubject, newId } from './model.js';
import { statusOf } from './calc.js';
import { parseAttendanceReport, guessSubject } from './report.js';

export function createReportTab(redraw) {
  let rep = { rows: null, asOf: todayISO(), map: {}, how: {}, clear: true, errors: [], info: [], progress: null };

  const subjects = () => ctx.store.state.subjects;
  const priorMarks = () => {
    const ids = new Set(Object.values(rep.map).filter((m) => m && m !== '?' && m !== '__new'));
    return Object.entries(ctx.store.state.logs).filter(([k, v]) => ids.has(v.sid) && k.slice(0, 10) <= rep.asOf && v.st !== 'C').length;
  };

  function html() {
    const thr = ctx.store.state.settings.threshold;
    let out = `<p class="hint" style="margin-top:0">Upload the attendance report from your college portal, as a PDF, or a screenshot of the course-wise summary. The app reads the totals for each course. Nothing is saved until you press Save.</p>
      ${errorBox(rep.errors)}
      <div class="card"><label for="repFile">Attendance report (PDF or image)</label><input id="repFile" type="file" accept="application/pdf,image/*" data-sin="repfile">
      ${rep.progress ? `<p role="status" class="small">${esc(rep.progress)}</p>` : ''}</div>
      ${rep.info.map((m) => `<p class="assume">${icon('info', { size: 18 })}<span>${esc(m)}</span></p>`).join('')}`;
    if (!rep.rows) return out;
    const opts = (i) => `<option value="?" ${rep.map[i] === '?' ? 'selected' : ''}>Choose a subject…</option><option value="" ${rep.map[i] === '' ? 'selected' : ''}>Skip this course</option>`
      + subjects().map((s) => `<option value="${s.id}" ${rep.map[i] === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')
      + `<option value="__new" ${rep.map[i] === '__new' ? 'selected' : ''}>New subject: ${esc(rep.rows[i].code || rep.rows[i].name)}</option>`;
    out += `<div class="card"><div class="field" style="margin:0"><label for="repAsOf">These counts are up to</label><input id="repAsOf" type="date" data-sin="repdate" value="${esc(rep.asOf)}"></div>
      <p class="hint">Taken from the report's period. Classes you mark in the app after this date are added on top.</p></div>`;
    out += rep.rows.map((r, i) => `<div class="card ${r.ok ? '' : 'ttrow low'}">
      <div class="row-top"><div><div class="subj">${esc(r.code || r.name)}</div>${r.code ? `<div class="meta">${esc(r.name)}</div>` : ''}</div><span class="chip ${statusOf(r.attended, r.held, thr)}">${fmtPct(r.pct)}</span></div>
      <p class="small" style="margin:8px 0">Attended <strong>${r.attended}</strong> of <strong>${r.held}</strong>${r.ok ? ' · matches the report’s percentage' : ''}</p>
      ${r.ok ? '' : `<div class="lowtag">${icon('alert', { size: 16 })}Check: ${esc(r.flags.join(', '))}</div>`}
      <div class="field" style="margin:0"><label for="rm-${i}">Add to subject</label><select id="rm-${i}" data-sin="repmap:${i}">${opts(i)}</select>
      ${rep.how[i] ? `<p class="hint">Matched by ${esc(rep.how[i])}.</p>` : ''}</div></div>`).join('');
    const n = priorMarks();
    if (n) out += `<div class="card"><label class="checkrow"><input type="checkbox" data-sin="repclear" ${rep.clear ? 'checked' : ''}><span>Remove the ${n} class${n === 1 ? '' : 'es'} I already marked in the app up to ${esc(formatLong(rep.asOf))} for these subjects<small class="hint" style="display:block">The report already counts them. Leaving them would count them twice.</small></span></label></div>`;
    out += `<p class="hint">Saving replaces the opening balance of each chosen subject. If two courses go to one subject, their counts are added together.</p>
      <div class="actions"><button type="button" class="primary" data-sact="repApply">Save as opening balances</button></div>`;
    return out;
  }

  async function readFile(file) {
    rep = { ...rep, rows: null, errors: [], info: [], progress: 'Reading the report…' };
    redraw();
    try {
      const { readDocumentWords } = await import('./ocr.js');
      const doc = await readDocumentWords(file, (msg) => { rep.progress = msg; const p = document.querySelector('#sheetBody p[role=status]'); if (p) p.textContent = msg; });
      const r = parseAttendanceReport(doc.words);
      rep.progress = null;
      if (!r.rows.length) { rep.errors = r.warnings; redraw(); focusErrors(); return; }
      rep.rows = r.rows;
      rep.asOf = r.asOf || todayISO();
      rep.map = {}; rep.how = {};
      r.rows.forEach((row, i) => { const g = guessSubject(row, subjects()); rep.map[i] = g ? g.id : '?'; if (g) rep.how[i] = g.how; });
      const unmatched = r.rows.filter((_, i) => rep.map[i] === '?').length;
      rep.info = [`Read ${r.rows.length} courses from ${doc.source === 'pdf-text' ? `the PDF (${doc.pages} page${doc.pages === 1 ? '' : 's'})` : 'the image'}.${unmatched ? ` Choose a subject for the ${unmatched} course${unmatched === 1 ? '' : 's'} the app could not match by code.` : ''}`, ...r.warnings];
    } catch (err) {
      rep.progress = null;
      rep.errors = [err?.message || 'Could not read that file.'];
    }
    redraw();
    if (rep.errors.length) focusErrors();
  }

  function apply() {
    const pending = rep.rows.filter((_, i) => rep.map[i] === '?');
    if (pending.length) { rep.errors = [`Choose a subject (or Skip) for: ${pending.map((r) => r.code || r.name).join(', ')}.`]; redraw(); focusErrors(); return; }
    if (!isISODate(rep.asOf)) { rep.errors = ['Pick the date the counts run up to.']; redraw(); focusErrors(); return; }
    const pairs = rep.rows.map((r, i) => [r, rep.map[i]]).filter(([, m]) => m);
    if (!pairs.length) { rep.errors = ['Every course is set to Skip, so there is nothing to save.']; redraw(); focusErrors(); return; }
    const asOf = rep.asOf, clear = rep.clear && priorMarks() > 0;
    ctx.store.commit(`Opening balances from report (${pairs.length} course${pairs.length === 1 ? '' : 's'})`, (d) => {
      const sums = {};
      for (const [r, m] of pairs) {
        let sid = m;
        if (m === '__new') {
          const name = (r.code || r.name).slice(0, 60);
          let sub = findSubject(d, name);
          if (!sub) { sub = { id: newId(), name }; d.subjects.push(sub); }
          sid = sub.id;
        }
        sums[sid] = { attended: (sums[sid]?.attended || 0) + r.attended, held: (sums[sid]?.held || 0) + r.held };
      }
      for (const [sid, v] of Object.entries(sums)) d.opening[sid] = { attended: v.attended, held: v.held, asOf };
      if (clear) for (const [k, v] of Object.entries(d.logs)) if (sums[v.sid] && v.st !== 'C' && k.slice(0, 10) <= asOf) delete d.logs[k]; // keep 'No class' marks
    });
    rep = { rows: null, asOf: todayISO(), map: {}, how: {}, clear: true, errors: [], info: ['Saved. Your Subjects panel now starts from the report’s totals.'], progress: null };
    redraw();
  }

  return {
    html,
    acts: { repApply: apply },
    inputs: {
      repfile: (el) => { const f = el.files?.[0]; if (f) readFile(f); },
      repmap: (el) => { rep.map[Number(el.dataset.sin.split(':')[1])] = el.value; rep.errors = []; redraw(); },
      repdate: (el) => { if (isISODate(el.value)) { rep.asOf = el.value; redraw(); } },
      repclear: (el) => { rep.clear = el.checked; },
    },
  };
}
