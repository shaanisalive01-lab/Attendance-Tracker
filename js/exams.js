// Menu > Exams: list, add, edit, delete, and import an exam list file.
import { ctx, esc } from './ctx.js';
import { icon } from './icons.js';
import { showSheet, errorBox, focusErrors } from './sheet-core.js';
import { formatDay, fmtTime, isISODate, todayISO } from './dates.js';
import { EXAM_KINDS, checkExam, cleanExam, newId, findSubject, daysUntil } from './model.js';
import { examName } from './home.js';

const KIND_LABEL = { ia: 'Internal (IA)', lab: 'Lab internal', endsem: 'End sem', other: 'Other' };
let editing = null; // draft exam or null
let errors = [];
let info = [];

export function openExams(back = null) { editing = null; errors = []; info = []; draw(back); }

function draw(back) {
  const s = ctx.store.state, today = todayISO();
  const list = [...(s.exams || [])].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const subjOpts = (sel) => `<option value="">Not linked</option>${s.subjects.map((x) => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}`;
  let html = errorBox(errors) + info.map((m) => `<p class="assume">${icon('info', { size: 18 })}<span>${esc(m)}</span></p>`).join('');
  if (editing) {
    const e = editing;
    html += `<div class="card"><h3>${e._new ? 'Add an exam' : 'Edit exam'}</h3>
      <div class="field"><label for="exT">Paper</label><input id="exT" data-sin="ex:title" value="${esc(e.title)}" placeholder="Maths"></div>
      <div class="grid2"><div class="field"><label for="exK">Type</label><select id="exK" data-sin="ex:kind">${EXAM_KINDS.map((k) => `<option value="${k}" ${k === e.kind ? 'selected' : ''}>${KIND_LABEL[k]}</option>`).join('')}</select></div>
      <div class="field"><label for="exS">Group</label><input id="exS" data-sin="ex:series" value="${esc(e.series)}" placeholder="IA 2"></div></div>
      <div class="field"><label for="exD">Date</label><input id="exD" type="date" data-sin="ex:date" value="${esc(e.date)}"></div>
      <div class="grid2"><div class="field"><label for="exA">Start (optional)</label><input id="exA" type="time" data-sin="ex:start" value="${esc(e.start)}"></div>
      <div class="field"><label for="exE">End (optional)</label><input id="exE" type="time" data-sin="ex:end" value="${esc(e.end)}"></div></div>
      <div class="grid2"><div class="field"><label for="exC">Course code (optional)</label><input id="exC" data-sin="ex:code" value="${esc(e.code)}" autocapitalize="characters"></div>
      <div class="field"><label for="exL">Subject in this app</label><select id="exL" data-sin="ex:subjectId">${subjOpts(e.subjectId)}</select></div></div>
      <div class="actions"><button type="button" class="primary" data-sact="save">Save exam</button><button type="button" data-sact="cancel">Cancel</button>${e._new ? '' : `<button type="button" class="danger" data-sact="del">Delete</button>`}</div></div>`;
  } else {
    html += `<div class="actions" style="margin-top:0"><button type="button" class="primary" data-sact="add">${icon('plus', { size: 18 })}Add an exam</button></div>`;
    if (!list.length) html += '<div class="card flat empty"><p>No exams yet. Add them one by one, or import an exam list file.</p></div>';
    let lastSeries = null;
    for (const e of list) {
      if ((e.series || '') !== lastSeries) { lastSeries = e.series || ''; html += `<h3 style="margin-top:16px">${esc(lastSeries || 'Other exams')}</h3>`; }
      const d = daysUntil(e.date, today);
      html += `<button type="button" class="list-btn" data-sact="edit" data-id="${esc(e.id)}" aria-label="Edit ${esc(examName(e))} on ${esc(formatDay(e.date))}"><span class="lead">${d < 0 ? icon('check', { size: 20 }) : `<b style="font-size:.95rem">${d}</b>`}</span>
        <span><strong>${esc(examName(e))}</strong><small>${esc(formatDay(e.date))}${e.start ? ` · ${fmtTime(e.start)}${e.end ? `–${fmtTime(e.end)}` : ''}` : ''}${e.code ? ` · ${esc(e.code)}` : ''}${d < 0 ? ' · done' : ''}</small></span><span class="chev">${icon('chevron-right', { size: 18 })}</span></button>`;
    }
    html += `<div class="card" style="margin-top:16px"><h3>Read from a photo or PDF</h3><p class="hint" style="margin-top:0">Take a photo of the exam timetable. You check every row before anything is saved.</p><div class="actions"><button type="button" data-sact="reader">${icon('calendar', { size: 18 })}Read exam timetable</button></div></div>
    <div class="card" style="margin-top:12px"><h3>Import an exam list</h3><p class="hint" style="margin-top:0">A file made for this app (.json). Exams already here are skipped, so importing twice is safe.</p>
      <label for="exFile">Exam list file</label><input id="exFile" type="file" accept="application/json,.json" data-sin="exfile"></div>`;
  }
  showSheet({
    title: 'Exams', back: back || ctx.closeSheet, keepScroll: !!editing,
    html,
    acts: {
      reader: () => import('./exam-reader.js').then((m) => m.openExamReader(() => openExams(back))),
      add: () => { editing = { _new: true, id: `ex${newId()}`, kind: 'ia', series: '', title: '', code: '', subjectId: '', date: todayISO(), start: '', end: '', readiness: 0 }; errors = []; info = []; draw(back); },
      edit: (el) => { editing = { ...s.exams.find((x) => x.id === el.dataset.id) }; errors = []; info = []; draw(back); },
      cancel: () => { editing = null; errors = []; draw(back); },
      del: () => {
        if (!confirm(`Delete ${examName(editing)} on ${formatDay(editing.date)}?`)) return;
        const id = editing.id;
        ctx.store.commit('Exam deleted', (d) => { d.exams = d.exams.filter((x) => x.id !== id); });
        editing = null; draw(back);
      },
      save: () => {
        const e = cleanExam(editing);
        const err = checkExam(e, new Set(s.subjects.map((x) => x.id)));
        if (err) { errors = [`This exam ${err}.`]; draw(back); focusErrors(); return; }
        const isNew = editing._new;
        ctx.store.commit(isNew ? `Exam added: ${examName(e)}` : 'Exam updated', (d) => { if (isNew) d.exams.push(e); else d.exams = d.exams.map((x) => (x.id === e.id ? e : x)); });
        editing = null; errors = []; draw(back);
      },
    },
    inputs: {
      ex: (el) => { editing[el.dataset.sin.split(':')[1]] = el.value; },
      exfile: async (el) => {
        const f = el.files?.[0];
        if (!f) return;
        const r = importExamList(await f.text().catch(() => ''));
        errors = r.errors; info = r.info; draw(back);
        if (errors.length) focusErrors();
      },
    },
  });
}

/** Adds the exams from an exam-list file. Matches each to a subject by its name or code. Returns {errors, info}. */
export function importExamList(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { return { errors: ['That file is not valid JSON.'], info: [] }; }
  if (!obj || obj.app !== 'attendance-tracker-exams' || !Array.isArray(obj.exams)) return { errors: ['This is not an exam list made for this app.'], info: [] };
  const s = ctx.store.state;
  const have = new Set((s.exams || []).map((e) => `${e.date}|${e.start}|${(e.title || e.code).toLowerCase()}`));
  const add = [], bad = [];
  for (const raw of obj.exams.slice(0, 200)) {
    const sub = (raw.subjectName && findSubject(s, raw.subjectName)) || (raw.code && findSubject(s, raw.code)) || null;
    const e = cleanExam({ ...raw, id: `ex${newId()}`, subjectId: sub ? sub.id : '', readiness: 0 });
    const err = checkExam(e);
    if (err) { bad.push(`${raw.title || raw.code || 'An exam'}: ${err}`); continue; }
    const key = `${e.date}|${e.start}|${(e.title || e.code).toLowerCase()}`;
    if (have.has(key)) continue;
    have.add(key); add.push(e);
  }
  if (add.length) ctx.store.commit(`Imported ${add.length} exam${add.length === 1 ? '' : 's'}`, (d) => { d.exams.push(...add); });
  const skipped = obj.exams.length - add.length - bad.length;
  return { errors: bad.slice(0, 10), info: [`Added ${add.length} exam${add.length === 1 ? '' : 's'}${skipped ? `, skipped ${skipped} already here` : ''}.`] };
}
