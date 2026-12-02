// Timetable editor + review screen. The same screen is used for manual entry, editing, and OCR review.
// Nothing is written to storage until the student presses Save.
import { ctx, esc } from './ctx.js';
import { icon } from './icons.js';
import { showSheet, errorBox, focusErrors } from './sheet-core.js';
import { DAY_NAMES } from './dates.js';
import { isISODate, todayISO } from './dates.js';
import { TYPES, assignSlotIds, findSubject, newId } from './model.js';
import { parseTimetable } from './parse.js';
import { parsePastedGrid } from './paste.js';

let draft = null;
let backTo = null;

const cleanName = (s) => s.replace(/\s+/g, ' ').trim();

export function openTimetable(back = null) {
  backTo = back;
  const s = ctx.store.state;
  const name = (id) => s.subjects.find((x) => x.id === id)?.name ?? '';
  draft = {
    semStart: s.settings.semStart || '', semEnd: s.settings.semEnd || '',
    rows: s.template.map((t) => ({ subject: t.type === 'free' ? (t.label || 'Free') : name(t.subjectId), day: t.day, start: t.start, end: t.end, type: t.type, room: t.room, low: false, flags: [] })),
    errors: [], info: [], progress: null, splitLabs: false, pasteText: '',
  };
  draw();
}

const opt = (v, cur, label) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${label}</option>`;

function rowHtml(r, i) {
  return `<div class="card ttrow ${r.low ? 'low' : ''}" id="row-${i}">
    ${r.low ? `<div class="lowtag">${icon('alert', { size: 16 })}Check this row: ${esc(r.flags.join(', ') || 'low confidence')}</div>` : ''}
    <div class="field"><label for="f-s-${i}">${r.type === 'free' ? 'Label (for example LIB)' : 'Subject'}</label><input id="f-s-${i}" list="subjList" data-sin="f:${i}:subject" value="${esc(r.subject)}" autocomplete="off"></div>
    <div class="grid3">
      <div class="field"><label for="f-d-${i}">Day</label><select id="f-d-${i}" data-sin="f:${i}:day">${DAY_NAMES.slice(1).map((n, k) => opt(k + 1, r.day, n.slice(0, 3))).join('')}</select></div>
      <div class="field"><label for="f-a-${i}">Start</label><input id="f-a-${i}" type="time" data-sin="f:${i}:start" value="${esc(r.start)}"></div>
      <div class="field"><label for="f-e-${i}">End</label><input id="f-e-${i}" type="time" data-sin="f:${i}:end" value="${esc(r.end)}"></div>
    </div>
    <div class="grid2">
      <div class="field"><label for="f-t-${i}">Type</label><select id="f-t-${i}" data-sin="f:${i}:type">${[...TYPES, 'free'].map((t) => opt(t, r.type, t === 'free' ? 'Free period' : t[0].toUpperCase() + t.slice(1))).join('')}</select></div>
      <div class="field"><label for="f-r-${i}">Room (optional)</label><input id="f-r-${i}" data-sin="f:${i}:room" value="${esc(r.room)}" autocomplete="off"></div>
    </div>
    <button type="button" class="danger" data-sact="del" data-i="${i}" aria-label="Delete row ${i + 1}: ${esc(r.subject || 'untitled')}">Delete row</button></div>`;
}

function draw(keepScroll = false) {
  const names = [...new Set(ctx.store.state.subjects.map((s) => s.name).concat(draft.rows.map((r) => r.subject).filter(Boolean)))];
  const rows = [...draft.rows.keys()].sort((a, b) => draft.rows[a].day - draft.rows[b].day || draft.rows[a].start.localeCompare(draft.rows[b].start));
  showSheet({
    title: 'Timetable', back: backTo, keepScroll,
    html: `
    <p class="hint" style="margin-top:0"><strong>Nothing is saved until you press Save.</strong> OCR can be wrong, so check every row.</p>
    ${errorBox(draft.errors)}
    ${draft.info.map((m) => `<p class="assume">${esc(m)}</p>`).join('')}
    <div class="card"><h3>Semester dates</h3>
      <div class="grid2"><div class="field"><label for="semS">Start date</label><input id="semS" type="date" data-sin="sem:start" value="${esc(draft.semStart)}"></div>
      <div class="field"><label for="semE">End date</label><input id="semE" type="date" data-sin="sem:end" value="${esc(draft.semEnd)}"></div></div></div>
    <div class="card"><h3>Paste from Excel or Google Sheets</h3>
      <p class="hint" style="margin-top:0">Select your table in <strong>Word or Excel</strong>, copy it, and paste it here. Days go in the first column and time ranges across the first row, with <strong>each time range on one line</strong> like <strong>09:00-09:55</strong> (or <strong>09.00 AM to 09.55 AM</strong>). Tea and lunch columns are skipped. <strong>LG</strong>, <strong>LIB</strong> and <strong>Free</strong> become free periods. Put <strong>[2]</strong> after a subject that covers two periods, for example <em>Chem Lab [2]</em>.</p>
      <label for="pasteBox">Copied timetable</label>
      <textarea id="pasteBox" class="area" rows="5" spellcheck="false" autocapitalize="off" data-sin="pastetext" placeholder="Paste here">${esc(draft.pasteText)}</textarea>
      <div class="actions"><button type="button" class="primary" data-sact="paste">Add classes from paste</button></div></div>
    <div class="card"><h3>Read from a photo or PDF</h3>
      <p class="hint" style="margin-top:0">The image stays on this phone. The OCR engine is downloaded once (needs internet the first time).</p>
      <label for="scanFile" class="sr-only" style="position:absolute;left:-999px">Timetable photo, screenshot or PDF</label>
      <input id="scanFile" type="file" accept="image/*,application/pdf" data-sin="scan">
      ${draft.progress ? `<div class="progress" aria-hidden="true"><i style="width:${Math.round(draft.progress.v * 100)}%"></i></div><p role="status" class="small">${esc(draft.progress.msg)}</p>` : ''}</div>
    <datalist id="subjList">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
    <h3>${draft.rows.length} class${draft.rows.length === 1 ? '' : 'es'} per week</h3>
    ${draft.rows.length ? rows.map((i) => rowHtml(draft.rows[i], i)).join('') : '<div class="card empty"><p>No rows yet. Scan a timetable or add a row.</p></div>'}
    <label style="display:flex;gap:10px;align-items:center;min-height:48px;font-weight:500"><input type="checkbox" style="width:24px;min-height:24px" data-sin="split" ${draft.splitLabs ? 'checked' : ''}> Track lab classes as separate subjects</label>
    <p class="hint" style="margin-top:0">On save, a lab class of “DBMS” becomes “DBMS Lab”, so theory and lab get their own percentage.</p>
    <div class="actions"><button type="button" data-sact="add" data-fk="add">Add row</button><button type="button" class="danger" data-sact="clear" ${draft.rows.length ? '' : 'disabled'}>Clear all rows</button></div>
    <div class="actions" style="margin-top:16px"><button type="button" class="primary" data-sact="save">Save timetable</button><button type="button" data-sact="cancel">Cancel</button></div>`,
    acts: {
      add: () => { draft.rows.push({ subject: '', day: 1, start: '09:00', end: '10:00', type: 'theory', room: '', low: false, flags: [] }); draw(); setTimeout(() => document.getElementById(`f-s-${draft.rows.length - 1}`)?.focus(), 0); },
      del: (el) => { draft.rows.splice(Number(el.dataset.i), 1); draw(true); },
      clear: () => { if (confirm('Remove all rows from this draft? (Your saved timetable is unchanged until you press Save.)')) { draft.rows = []; draw(); } },
      paste: () => {
        const r = parsePastedGrid(draft.pasteText);
        draft.errors = r.errors; draft.info = [];
        if (!r.errors.length) {
          draft.rows.push(...r.rows);
          draft.info = [`Added ${r.rows.length} classes from your paste. Check the list below, then press Save.`, ...r.warnings];
          draft.pasteText = '';
        }
        draw(); if (draft.errors.length) focusErrors();
      },
      cancel: () => (backTo ? backTo() : ctx.closeSheet()),
      save,
    },
    inputs: {
      f: (el) => {
        const [, i, field] = el.dataset.sin.split(':');
        const r = draft.rows[Number(i)];
        r[field] = field === 'day' ? Number(el.value) : el.value;
        if (r.low) { r.low = false; r.flags = []; document.getElementById(`row-${i}`)?.classList.remove('low'); document.querySelector(`#row-${i} .lowtag`)?.remove(); }
      },
      sem: (el) => { draft[el.dataset.sin.split(':')[1] === 'start' ? 'semStart' : 'semEnd'] = el.value; },
      pastetext: (el) => { draft.pasteText = el.value; },
      split: (el) => { draft.splitLabs = el.checked; },
      scan: (el) => { const f = el.files?.[0]; if (f) scan(f); },
    },
  });
}

async function scan(file) {
  draft.errors = []; draft.info = [];
  const setProgress = (msg, v) => { draft.progress = { msg, v }; const bar = document.querySelector('#sheetBody .progress > i'); if (bar) { bar.style.width = `${Math.round(v * 100)}%`; document.querySelector('#sheetBody p[role=status]').textContent = msg; } else draw(true); };
  try {
    setProgress('Starting…', 0.02);
    const { recognizeTimetable } = await import('./ocr.js');
    const res = await recognizeTimetable(file, setProgress);
    const parsed = parseTimetable(res.words, { source: res.source });
    draft.progress = null;
    if (!parsed.rows.length) { draft.errors = parsed.warnings; draft.info = []; }
    else {
      draft.rows.push(...parsed.rows.map(({ subject, day, start, end, type, room, low, flags }) => ({ subject, day, start, end, type, room, low, flags })));
      draft.info = [...(parsed.unplaced?.length ? [`Could not place ${parsed.unplaced.length} item${parsed.unplaced.length === 1 ? '' : 's'}: ${parsed.unplaced.map((u) => `${DAY_NAMES[u.day].slice(0, 3)} “${u.text}”`).join(', ')}. They sit past the last period whose time was readable, so add them by hand.`] : []), `Read ${parsed.rows.length} classes from ${res.source === 'pdf-text' ? 'the PDF text' : 'the image'} (layout: ${parsed.layout}${res.skew ? `, straightened ${res.skew}°` : ''}). Highlighted rows need checking.`, ...parsed.warnings];
    }
  } catch (err) {
    draft.progress = null;
    draft.errors = [err?.message || 'Could not read that file. You can enter the timetable manually.'];
  }
  draw();
  if (draft.errors.length) focusErrors();
}

function validate() {
  const errs = [];
  if (!isISODate(draft.semStart) || !isISODate(draft.semEnd)) errs.push('Set both semester dates.');
  else if (draft.semStart > draft.semEnd) errs.push('Semester start must be before its end.');
  const T = /^([01]\d|2[0-3]):[0-5]\d$/;
  draft.rows.forEach((r, i) => {
    const n = `Row ${i + 1}${r.subject ? ` (${cleanName(r.subject)})` : ''}`;
    if (r.type !== 'free' && !cleanName(r.subject)) errs.push(`${n}: enter a subject name.`);
    if (!T.test(r.start) || !T.test(r.end)) errs.push(`${n}: enter valid start and end times.`);
    else if (r.start >= r.end) errs.push(`${n}: start time must be before end time.`);
  });
  return errs;
}

function save() {
  draft.errors = validate();
  if (draft.errors.length) { draw(true); focusErrors(); return; }
  const rows = [...draft.rows].sort((a, b) => a.day - b.day || a.start.localeCompare(b.start) || a.subject.localeCompare(b.subject));
  ctx.store.commit('Timetable saved', (d) => {
    d.settings.semStart = draft.semStart; d.settings.semEnd = draft.semEnd;
    const slots = rows.map((r) => {
      if (r.type === 'free') return { subjectId: '', day: r.day, start: r.start, end: r.end, type: 'free', room: '', label: (cleanName(r.subject) || 'Free').slice(0, 30) };
      let name = cleanName(r.subject);
      if (draft.splitLabs && r.type === 'lab' && !/\blab(oratory)?\b/i.test(name)) name += ' Lab';
      let sub = findSubject(d, name);
      if (!sub) { sub = { id: newId(), name }; d.subjects.push(sub); }
      return { subjectId: sub.id, day: r.day, start: r.start, end: r.end, type: r.type, room: cleanName(r.room) };
    });
    d.template = assignSlotIds(slots);
  });
  ctx.ui.date = ctx.ui.date || todayISO();
  backTo ? backTo() : ctx.closeSheet();
}
