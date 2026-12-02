// Full-screen <dialog> used for every secondary screen. Accessible: focus moves to the title, Esc closes,
// focus returns to whatever opened it, and actions are delegated through data-sact / data-sin attributes.
import { ctx, esc } from './ctx.js';

const dlg = () => document.getElementById('sheet');
let handlers = { acts: {}, inputs: {} };
let opener = null;
let backFn = null;

export function initSheetCore() {
  const d = dlg();
  document.getElementById('sheetClose').addEventListener('click', () => d.close());
  document.getElementById('sheetBack').addEventListener('click', () => backFn && backFn());
  d.addEventListener('close', () => { handlers = { acts: {}, inputs: {} }; opener?.focus?.({ preventScroll: true }); opener = null; });
  d.addEventListener('click', (e) => {
    const el = e.target.closest('[data-sact]');
    if (el && handlers.acts[el.dataset.sact]) handlers.acts[el.dataset.sact](el, e);
  });
  const onInput = (e) => {
    const el = e.target.closest('[data-sin]');
    if (el && handlers.inputs[el.dataset.sin.split(':')[0]]) handlers.inputs[el.dataset.sin.split(':')[0]](el, e);
  };
  d.addEventListener('input', onInput);
  d.addEventListener('change', onInput);
  ctx.closeSheet = () => d.close();
}

/** Show (or replace) the sheet content. Returns the body element. */
export function showSheet({ title, html, back = null, acts = {}, inputs = {}, keepScroll = false }) {
  const d = dlg();
  const body = document.getElementById('sheetBody');
  const top = keepScroll ? body.scrollTop : 0;
  const focusKey = document.activeElement?.dataset?.fk;
  handlers = { acts, inputs };
  backFn = back;
  document.getElementById('sheetBack').hidden = !back;
  const h = document.getElementById('sheetTitle');
  const titleChanged = h.textContent !== title;
  h.textContent = title;
  body.innerHTML = html;
  body.scrollTop = top;
  if (!d.open) { opener = document.activeElement; d.showModal(); }
  if (focusKey) document.querySelector(`#sheet [data-fk="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  else if (titleChanged || !keepScroll) h.focus({ preventScroll: true });
  return body;
}

export const errorBox = (errors) =>
  errors.length ? `<div class="errors" role="alert" tabindex="-1" id="errBox"><strong>Please fix:</strong><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : '';

export function focusErrors() { document.getElementById('errBox')?.focus(); document.getElementById('errBox')?.scrollIntoView({ block: 'center' }); }
