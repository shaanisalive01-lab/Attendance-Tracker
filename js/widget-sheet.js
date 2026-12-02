// Menu > Widget: export the data file for the Scriptable widget and copy the widget script.
import { ctx, esc } from './ctx.js';
import { icon } from './icons.js';
import { showSheet } from './sheet-core.js';
import { todayISO } from './dates.js';
import { widgetSummary, WIDGET_FILE } from './widget.js';

let script = null;

export function openWidget(back = null) {
  const sum = widgetSummary(ctx.store.state, todayISO());
  const appUrl = new URL('?view=today', location.href).href;
  showSheet({
    title: 'Home Screen widget', back: back || ctx.closeSheet, keepScroll: true,
    html: `<p class="hint" style="margin-top:0">A web app cannot draw a widget itself. This uses the free <strong>Scriptable</strong> app to draw one from a small data file. The widget shows your next classes and lowest subjects, and the lock screen versions work too.</p>
    <div class="card"><h3>1. Install</h3><p class="small" style="margin:0">Install <strong>Scriptable</strong> from the App Store, open it once, and turn on iCloud Drive for it.</p></div>
    <div class="card"><h3>2. Add the script</h3>
      <p class="small" style="margin:0 0 8px">In Scriptable tap +, paste this script, and name it “Attendance”.</p>
      <label for="wscript">Widget script</label>
      <textarea id="wscript" readonly rows="5" style="width:100%;border-radius:var(--r-md);border:1.5px solid var(--line);background:var(--surface);color:var(--text);padding:10px;font:12px/1.4 ui-monospace,Menlo,monospace">${script ? esc(script) : 'Loading…'}</textarea>
      <div class="actions"><button type="button" data-sact="copy" ${script ? '' : 'disabled'}>${icon('save', { size: 18 })}Copy script</button></div></div>
    <div class="card"><h3>3. Save your data</h3>
      <p class="small" style="margin:0">${sum.subjects.length} subject${sum.subjects.length === 1 ? '' : 's'} and ${sum.classes.length} upcoming class${sum.classes.length === 1 ? '' : 'es'} will be saved. Tap the button, choose <strong>Save to Files</strong>, pick <strong>iCloud Drive › Scriptable</strong>, and replace the old file.</p>
      <div class="actions"><button type="button" class="primary" data-sact="save">${icon('save', { size: 18 })}Save widget data</button></div>
      <p class="hint">Repeat this whenever you want the widget's numbers refreshed. Class times keep working on their own for two weeks. The widget says how old the data is.</p></div>
    <div class="card"><h3>4. Add the widget</h3><p class="small" style="margin:0">Long-press the Home Screen, tap +, choose Scriptable, pick a size, then edit it and set Script to “Attendance”. For the lock screen, long-press it, tap Customize, and add a Scriptable widget.</p></div>
    <p class="assume">${icon('info', { size: 18 })}<span>The file holds only subject names, totals, and the next 14 days of classes. It stays in your own iCloud Drive.</span></p>`,
    acts: { copy, save: () => saveData(appUrl) },
  });
  if (!script) fetch('widget/AttendanceWidget.js').then((r) => (r.ok ? r.text() : Promise.reject())).then((t) => { script = t; openWidget(back); }).catch(() => {
    const ta = document.getElementById('wscript'); if (ta) ta.value = 'Could not load the script. Open widget/AttendanceWidget.js from the project folder and paste it instead.';
  });
}

async function copy() {
  const ta = document.getElementById('wscript');
  try { await navigator.clipboard.writeText(ta.value); } catch { ta.focus(); ta.select(); document.execCommand?.('copy'); }
  ctx.toast('Script copied');
}

async function saveData(appUrl) {
  const json = JSON.stringify(widgetSummary(ctx.store.state, todayISO(), new Date(), appUrl), null, 1);
  const file = new File([json], WIDGET_FILE, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: WIDGET_FILE }); ctx.toast('Widget data ready'); return; }
  } catch (e) { if (e?.name === 'AbortError') return; }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: WIDGET_FILE });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  ctx.toast('Widget data downloaded');
}
