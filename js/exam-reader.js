// Read an exam timetable from a photo, PDF or pasted text, then check every row before anything is saved.
import { ctx, esc } from './ctx.js';
import { icon } from './icons.js';
import { showSheet, errorBox, focusErrors } from './sheet-core.js';
import { checkExam, cleanExam, newId } from './model.js';
import { parseExamLines, detectExamKind } from './examparse.js';
import { todayISO } from './dates.js';

const KIND_LABEL = { ia: 'Internal (IA)', lab: 'Lab', endsem: 'End semester', other: 'Other' };
const LAB_RE = /\blab(?:oratory)?\b|practical/i;
let draft = null, backTo = null;

export function openExamReader(back = null) {
  backTo = back;
  draft = { rows: [], kind: 'ia', series: '', errors: [], info: [], progress: null, pasteText: '' };
  draw();
}

const subjectOptions = (cur) => `<option value="">No subject</option>${ctx.store.state.subjects.map((s) => `<option value="${s.id}" ${s.id === cur ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}`;

function rowHtml(r, i) {
  return `<div class="card ttrow ${r.low ? 'low' : ''}" id="xr-${i}">
    ${r.low ? `<div class="lowtag">${icon('alert', { size: 16 })}Check this row: ${esc(r.flags.join(', '))}</div>` : ''}
    <div class="field"><label for="x-t-${i}">Paper</label><input id="x-t-${i}" data-sin="r:${i}:title" value="${esc(r.title)}" autocomplete="off"></div>
    <div class="grid2"><div class="field"><label for="x-c-${i}">Course code</label><input id="x-c-${i}" data-sin="r:${i}:code" value="${esc(r.code)}" autocomplete="off" autocapitalize="characters"></div>
      <div class="field"><label for="x-d-${i}">Date</label><input id="x-d-${i}" type="date" data-sin="r:${i}:date" value="${esc(r.date)}"></div></div>
    <div class="grid2"><div class="field"><label for="x-a-${i}">Start</label><input id="x-a-${i}" type="time" data-sin="r:${i}:start" value="${esc(r.start)}"></div>
      <div class="field"><label for="x-e-${i}">End</label><input id="x-e-${i}" type="time" data-sin="r:${i}:end" value="${esc(r.end)}"></div></div>
    <div class="field"><label for="x-s-${i}">Your subject</label><select id="x-s-${i}" data-sin="r:${i}:subjectId">${subjectOptions(r.subjectId)}</select></div>
    <button type="button" class="danger" data-sact="del" data-i="${i}" aria-label="Delete row ${i + 1}: ${esc(r.title || r.code || 'untitled')}">Delete row</button></div>`;
}

function draw(keepScroll = false) {
  const n = draft.rows.length;
  showSheet({
    title: 'Read exam timetable', back: backTo, keepScroll,
    html: `<p class="hint" style="margin-top:0"><strong>Nothing is saved until you press Save.</strong> Reading a photo can get dates and codes wrong, so check every row.</p>
    ${errorBox(draft.errors)}${draft.info.map((m) => `<p class="assume">${esc(m)}</p>`).join('')}
    <div class="card"><h3>Photo or PDF</h3>
      <p class="hint" style="margin-top:0">The image stays on this phone. The reading engine is downloaded once, so you need internet the first time. For a PDF, the first page is read.</p>
      <label for="exFile" class="sr-only">Exam timetable photo, screenshot or PDF</label>
      <input id="exFile" type="file" accept="image/*,application/pdf" data-sin="xscan">
      ${draft.progress ? `<div class="progress" aria-hidden="true"><i style="width:${Math.round(draft.progress.v * 100)}%"></i></div><p role="status" class="small">${esc(draft.progress.msg)}</p>` : ''}</div>
    <div class="card"><h3>Or paste the text</h3>
      <p class="hint" style="margin-top:0">Copy the table from a PDF, Word or a website. One paper per line, like “19/12/2026 1BMATM101 Maths 9:30 AM - 10:30 AM”.</p>
      <label for="exPaste" class="sr-only">Exam timetable text</label>
      <textarea id="exPaste" class="area" rows="4" spellcheck="false" autocapitalize="off" data-sin="xpaste" placeholder="Paste here">${esc(draft.pasteText)}</textarea>
      <div class="actions"><button type="button" data-sact="paste">Read pasted text</button></div></div>
    ${n ? `<div class="card"><h3>All ${n} paper${n === 1 ? '' : 's'}</h3><div class="grid2">
        <div class="field"><label for="xb-k">Kind</label><select id="xb-k" data-sin="b:kind">${Object.entries(KIND_LABEL).map(([k, t]) => `<option value="${k}" ${draft.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label for="xb-s">Series name</label><input id="xb-s" data-sin="b:series" value="${esc(draft.series)}" placeholder="IA 2" autocomplete="off"></div></div></div>
      ${draft.rows.map(rowHtml).join('')}
      <div class="actions"><button type="button" class="primary" data-sact="save">Save ${n} exam${n === 1 ? '' : 's'}</button><button type="button" data-sact="cancel">Cancel</button></div>` : ''}`,
    acts: {
      del: (el) => { draft.rows.splice(Number(el.dataset.i), 1); draw(true); },
      paste: () => readLines(draft.pasteText.split(/\r?\n/)),
      cancel: () => (backTo ? backTo() : ctx.closeSheet()),
      save,
    },
    inputs: {
      xscan: (el) => { const f = el.files?.[0]; if (f) scan(f); },
      xpaste: (el) => { draft.pasteText = el.value; },
      b: (el) => { draft[el.dataset.sin.split(':')[1]] = el.value; },
      r: (el) => {
        const [, i, field] = el.dataset.sin.split(':');
        const r = draft.rows[Number(i)];
        r[field] = el.value;
        if (r.low) { r.low = false; r.flags = []; document.getElementById(`xr-${i}`)?.classList.remove('low'); document.querySelector(`#xr-${i} .lowtag`)?.remove(); }
      },
    },
  });
}

function readLines(lines) {
  const found = detectExamKind(lines);
  const { rows } = parseExamLines(lines, { today: todayISO(), subjects: ctx.store.state.subjects });
  draft.errors = []; draft.info = [];
  if (!rows.length) {
    draft.errors = ['Could not find any exam dates. Make sure the photo shows the whole table and is sharp, or type the exams in by hand.'];
  } else {
    if (!draft.rows.length) { draft.kind = found.kind; draft.series = found.series; }
    draft.rows.push(...rows.map((r) => ({ ...r, kind: LAB_RE.test(r.title) ? 'lab' : '' })));
    const unmatched = rows.filter((r) => !r.subjectId).length;
    draft.info = [`Found ${rows.length} paper${rows.length === 1 ? '' : 's'}.${unmatched ? ` ${unmatched} need a subject picked.` : ''} Check each row, then press Save.`];
  }
  draw();
  if (draft.errors.length) focusErrors();
}

async function scan(file) {
  draft.errors = []; draft.info = [];
  const setProgress = (msg, v) => { draft.progress = { msg, v }; const bar = document.querySelector('#sheetBody .progress > i'); if (bar) { bar.style.width = `${Math.round(v * 100)}%`; const p = document.querySelector('#sheetBody p[role=status]'); if (p) p.textContent = msg; } else draw(true); };
  try {
    setProgress('Starting…', 0.02);
    const [{ recognizeTimetable }, { toLines }] = await Promise.all([import('./ocr.js'), import('./parse.js')]);
    const res = await recognizeTimetable(file, setProgress);
    draft.progress = null;
    readLines(toLines(res.words).map((l) => l.text));
  } catch (err) {
    draft.progress = null;
    draft.errors = [err?.message || 'Could not read that file. You can paste the text or type the exams in by hand.'];
    draw(); focusErrors();
  }
}

function save() {
  const have = new Set(ctx.store.state.exams.map((e) => `${e.date}|${e.start}|${(e.title || e.code).toLowerCase()}`));
  const ids = new Set(ctx.store.state.subjects.map((s) => s.id));
  const errors = [], add = [];
  draft.rows.forEach((r, i) => {
    const kind = r.kind || draft.kind;
    const e = cleanExam({ id: `ex${newId()}`, kind, series: kind === 'lab' && r.kind ? 'Lab internals' : draft.series, title: r.title || r.code, code: r.code, subjectId: r.subjectId, date: r.date, start: r.start, end: r.end, readiness: 0 });
    const err = checkExam(e, ids);
    if (err) { errors.push(`Row ${i + 1} (${r.title || r.code || 'untitled'}): ${err}.`); return; }
    const key = `${e.date}|${e.start}|${(e.title || e.code).toLowerCase()}`;
    if (have.has(key)) return;
    have.add(key); add.push(e);
  });
  draft.errors = errors;
  if (errors.length) { draw(true); focusErrors(); return; }
  if (add.length) ctx.store.commit(`${add.length} exam${add.length === 1 ? '' : 's'} added`, (d) => { d.exams.push(...add); });
  else ctx.toast('Those exams are already saved');
  backTo ? backTo() : ctx.closeSheet();
}
