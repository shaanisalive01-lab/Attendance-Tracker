// One-off class on a specific date (extra class, makeup class, or a swap: cancel the slot, add the replacement).
import { ctx, esc } from './ctx.js';
import { icon } from './icons.js';
import { showSheet, errorBox, focusErrors } from './sheet-core.js';
import { formatLong, isISODate } from './dates.js';
import { TYPES, findSubject, newId } from './model.js';

let draft = null;

export function openExtra(date, pre = {}) {
  draft = { date, subject: '', start: pre.start || '14:00', end: pre.end || '15:00', type: 'theory', room: '', errors: [] };
  draw();
}

function draw() {
  const names = ctx.store.state.subjects.map((s) => s.name);
  showSheet({
    title: 'Add a class', back: ctx.closeSheet,
    html: `<p class="hint" style="margin-top:0">For a makeup class, an extra lab, or a swap: mark the normal class as “No class” on the Attendance panel, then add the replacement here.</p>
    ${errorBox(draft.errors)}
    <div class="card">
      <div class="field"><label for="xd">Date</label><input id="xd" type="date" data-sin="x:date" value="${esc(draft.date)}"></div>
      <div class="field"><label for="xs">Subject</label><input id="xs" list="xsubj" data-sin="x:subject" value="${esc(draft.subject)}" autocomplete="off"><datalist id="xsubj">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
        <p class="hint">Pick an existing subject or type a new name.</p></div>
      <div class="grid2"><div class="field"><label for="xa">Start</label><input id="xa" type="time" data-sin="x:start" value="${esc(draft.start)}"></div>
      <div class="field"><label for="xe">End</label><input id="xe" type="time" data-sin="x:end" value="${esc(draft.end)}"></div></div>
      <div class="grid2"><div class="field"><label for="xt">Type</label><select id="xt" data-sin="x:type">${TYPES.map((t) => `<option value="${t}" ${t === draft.type ? 'selected' : ''}>${t[0].toUpperCase() + t.slice(1)}</option>`).join('')}</select></div>
      <div class="field"><label for="xr">Room (optional)</label><input id="xr" data-sin="x:room" value="${esc(draft.room)}" autocomplete="off"></div></div>
    </div>
    <div class="actions"><button type="button" class="primary" data-sact="save">${icon('plus', { size: 18 })}Add class</button><button type="button" data-sact="cancel">Cancel</button></div>`,
    acts: { cancel: () => ctx.closeSheet(), save },
    inputs: { x: (el) => { draft[el.dataset.sin.split(':')[1]] = el.value; } },
  });
}

function save() {
  const name = draft.subject.replace(/\s+/g, ' ').trim();
  const T = /^([01]\d|2[0-3]):[0-5]\d$/;
  const errs = [];
  if (!isISODate(draft.date)) errs.push('Pick a valid date.');
  if (!name) errs.push('Enter a subject.');
  if (!T.test(draft.start) || !T.test(draft.end)) errs.push('Enter valid start and end times.');
  else if (draft.start >= draft.end) errs.push('Start time must be before end time.');
  draft.errors = errs;
  if (errs.length) { draw(); focusErrors(); return; }
  const date = draft.date;
  ctx.store.commit(`Class added on ${formatLong(date)}`, (d) => {
    let sub = findSubject(d, name);
    if (!sub) { sub = { id: newId(), name }; d.subjects.push(sub); }
    d.extras.push({ id: `x${newId()}`, date, subjectId: sub.id, start: draft.start, end: draft.end, type: draft.type, room: draft.room.trim() });
  });
  ctx.ui.date = date;
  ctx.render();
  ctx.closeSheet();
}
