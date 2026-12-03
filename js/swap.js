// Swap two classes for one day, or move a class into a free period / another time. Only that date changes.
import { ctx, esc } from './ctx.js';
import { icon } from './icons.js';
import { showSheet, errorBox, focusErrors } from './sheet-core.js';
import { fmtTime, formatLong } from './dates.js';
import { instancesBetween, relocateClass, swapClasses, canRelocate, replaceClass, hideReplaced } from './model.js';

let draft = null;

export function openSwap(date, slotId) {
  const all = hideReplaced(instancesBetween(ctx.store.state, date, date, { free: true }), ctx.store.state);
  const a = all.find((i) => i.slotId === slotId && !i.free);
  if (!a || !canRelocate(a)) { ctx.toast('This class is already marked, so it cannot be moved'); return; }
  const classes = all.filter((i) => !i.free);
  draft = { a, date, others: classes.filter((i) => i.slotId !== slotId && canRelocate(i)),
    free: all.filter((i) => i.free && !classes.some((c) => c.start < i.end && c.end > i.start)), start: a.start, end: a.end, errors: [] };
  draw();
}

const name = (id) => ctx.store.state.subjects.find((s) => s.id === id)?.name ?? '';

function draw() {
  const { a } = draft;
  const row = (act, id, i, label) => `<button type="button" class="list-btn" data-sact="${act}" data-id="${esc(id)}"><span class="lead">${icon('history', { size: 22 })}</span>
    <span><strong>${esc(label)}</strong><small>${fmtTime(i.start)} – ${fmtTime(i.end)}</small></span><span class="chev">${icon('chevron-right', { size: 18 })}</span></button>`;
  showSheet({
    title: 'Swap or move', back: ctx.closeSheet, keepScroll: true,
    html: `${errorBox(draft.errors)}
    <div class="card"><div class="subj">${esc(name(a.subjectId))}</div><div class="meta">${esc(formatLong(draft.date))} · ${fmtTime(a.start)} – ${fmtTime(a.end)}</div></div>
    <p class="assume">${icon('info', { size: 18 })}<span>Only this day changes. The class shows at its new time with a label saying where it came from, and “Undo change” puts it back.</span></p>
    <h3>Swap with another class</h3>
    ${draft.others.length ? draft.others.map((i) => row('swap', i.slotId, i, `${name(i.subjectId)}`)).join('') : '<p class="hint">No other unmarked class today.</p>'}
    <h3 style="margin-top:16px">Move into a free period</h3>
    ${draft.free.length ? draft.free.map((i) => row('free', i.slotId, i, `Free period (${i.label})`)).join('') : '<p class="hint">No free period today.</p>'}
    <div class="card"><h3>Replace with another subject</h3><p class="hint" style="margin-top:0">For when a different teacher takes this period.</p>
      <div class="field"><label for="rpS">Subject</label><select id="rpS">${ctx.store.state.subjects.filter((x) => x.id !== a.subjectId).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
      <button type="button" data-sact="replace">Replace this class</button></div>
    <div class="card"><h3>Move to another time</h3><div class="grid2">
      <div class="field"><label for="ms">Start</label><input id="ms" type="time" data-sin="t:start" value="${esc(draft.start)}"></div>
      <div class="field"><label for="me">End</label><input id="me" type="time" data-sin="t:end" value="${esc(draft.end)}"></div></div>
      <button type="button" data-sact="time">Move to this time</button></div>`,
    acts: {
      swap: (el) => {
        const b = draft.others.find((i) => i.slotId === el.dataset.id);
        ctx.store.commit(`Swapped ${name(a.subjectId)} and ${name(b.subjectId)}`, (d) => swapClasses(d, a, b));
        ctx.closeSheet();
      },
      free: (el) => {
        const f = draft.free.find((i) => i.slotId === el.dataset.id);
        ctx.store.commit(`${name(a.subjectId)} moved to ${fmtTime(f.start)}`, (d) => relocateClass(d, a, f.start, f.end));
        ctx.closeSheet();
      },
      replace: () => {
        const sid = document.getElementById('rpS').value;
        if (!sid) return;
        ctx.store.commit(`${name(a.subjectId)} replaced by ${name(sid)}`, (d) => replaceClass(d, a, sid));
        ctx.closeSheet();
      },
      time: () => {
        const T = /^([01]\d|2[0-3]):[0-5]\d$/;
        if (!T.test(draft.start) || !T.test(draft.end) || draft.start >= draft.end) { draft.errors = ['Enter a start time that is before the end time.']; draw(); focusErrors(); return; }
        ctx.store.commit(`${name(a.subjectId)} moved to ${fmtTime(draft.start)}`, (d) => relocateClass(d, a, draft.start, draft.end));
        ctx.closeSheet();
      },
    },
    inputs: { t: (el) => { draft[el.dataset.sin.split(':')[1]] = el.value; } },
  });
}
