// Menu, settings, backup, about, bunk calculator and single-class skip checker.
import { ctx, esc, fmtPct, fmtDelta, STATUS_TEXT } from './ctx.js';
import { initSheetCore, showSheet, errorBox, focusErrors } from './sheet-core.js';
import { openTimetable } from './timetable.js';
import { openPrevious } from './previous.js';
import { openCalendar } from './calendar.js';
import { openPlanner } from './planner.js';
import { openWidget } from './widget-sheet.js';
import { openExams } from './exams.js';
import { openProfile, idLine } from './profile-sheet.js';
import { hasProfile } from './profile.js';
import { openProofList } from './proof-sheet.js';
import { openAccount } from './cloud-sheet.js';
import { computeStats, upcomingCounts, instancesBetween, makeBackup, validateBackup, THRESHOLDS, findSubject, mergeSubjects, newSemesterState, targetFor, PALETTE, colorFor } from './model.js';
import { percent, skipAllowance, recovery, statusOf, projectMiss, projectAttend, projectSemesterEnd, semesterSkipBudget } from './calc.js';
import { icon } from './icons.js';
import { formatLong, fmtTime, isISODate, todayISO } from './dates.js';

export { openTimetable, openPrevious };
export const initSheets = initSheetCore;

export function openMenu() {
  const item = (act, ic, t, sub) => `<button type="button" class="list-btn" data-sact="${act}"><span class="lead">${/^[a-z-]+$/.test(ic) ? icon(ic, { size: 22 }) : ic}</span><span><strong>${t}</strong><small>${sub}</small></span><span class="chev">${icon('chevron-right', { size: 18 })}</span></button>`;
  showSheet({
    title: 'Menu',
    html: idLine() + item('prof', '🪪', 'Profile and privacy', 'Name, roll number and passcode lock')
      + item('acct', '☁️', 'Account and sync', 'Sign in to keep your data in the database')
      + item('proofs', '📸', 'Attendance proofs', 'Photos and records to show if you are marked absent')
      + item('tt', '🗓️', 'Timetable', 'Scan, review, or type your weekly timetable')
      + item('exams', '📝', 'Exams', 'IA, lab internals and end sems, with countdowns')
      + item('cal', '📆', 'Calendar', 'Month view coloured by attended and missed days')
      + item('plan', '🏖️', 'Plan a day off', 'See which subjects can afford a skipped day')
      + item('grades', '🎓', 'Grades', 'SGPA and CGPA from your marks')
      + item('prev', '⏪', 'Add previous attendance', 'Opening totals or bulk-mark a date range')
      + item('set', '⚙️', 'Settings', 'Target percentage, semester dates, subjects')
      + item('wid', '🧩', 'Home Screen widget', 'Show next classes and attendance on your Home or lock screen')
      + item('bak', '💾', 'Backup and restore', 'Export or import a JSON file')
      + item('about', 'ℹ️', 'About and assumptions', 'How numbers are calculated'),
    acts: { grades: () => import('./grades-sheet.js').then((m) => m.openGrades(openMenu)), acct: () => openAccount(openMenu), proofs: () => openProofList(openMenu), exams: () => openExams(openMenu), prof: () => openProfile(openMenu), wid: () => openWidget(openMenu), cal: () => openCalendar(null, openMenu), plan: () => openPlanner(null, openMenu), tt: () => openTimetable(openMenu), prev: () => openPrevious(openMenu), set: () => openSettings(), bak: () => openBackup(), about: () => openAbout() },
  });
}

// ---------- settings ----------
export function openSettings(errors = []) {
  const s = ctx.store.state;
  showSheet({
    title: 'Settings', back: openMenu,
    html: `${errorBox(errors)}
    <fieldset class="card" style="margin:0 0 10px"><legend><strong>Attendance target (your choice)</strong></legend>
      ${THRESHOLDS.map((t) => `<label style="display:flex;gap:10px;align-items:center;min-height:48px;font-weight:500"><input type="radio" name="thr" value="${t}" style="width:24px;min-height:24px" data-sin="thr" ${s.settings.threshold === t ? 'checked' : ''}> ${t}%${t === 75 ? ' (default)' : ''}</label>`).join('')}
      <p class="hint">This is a number you pick, <strong>not an official VTU rule</strong>. Rules can differ by college, course and year, so confirm the required percentage with your college.</p></fieldset>
    <div class="card"><h3>Exam eligibility (optional)</h3>
      <div class="field"><label for="el">Minimum percentage to sit exams</label><input id="el" inputmode="numeric" value="${s.settings.eligibleAt ?? ''}" placeholder="Leave empty to hide"></div>
      <p class="hint">Enter the number your college gives you. It shows an Eligible or Not eligible badge per subject. This app does not know your college's rules.</p><button type="button" data-sact="elig">Save</button></div>
    <div class="card"><h3>Semester dates</h3><div class="grid2">
      <div class="field"><label for="ss">Start</label><input id="ss" type="date" value="${esc(s.settings.semStart || '')}"></div>
      <div class="field"><label for="se">End</label><input id="se" type="date" value="${esc(s.settings.semEnd || '')}"></div></div>
      <button type="button" data-sact="dates">Save dates</button></div>
    <div class="card"><h3>Subjects</h3>${s.subjects.length ? s.subjects.map((x) => `<div class="field"><label for="n-${x.id}">Name</label>
      <input id="n-${x.id}" value="${esc(x.name)}"><div class="actions"><button type="button" data-sact="rename" data-id="${x.id}">Rename</button>
      <button type="button" class="danger" data-sact="delsub" data-id="${x.id}" aria-label="Delete ${esc(x.name)} and all its attendance">Delete</button></div>
      <div class="grid2" style="margin-top:8px;align-items:end"><div class="field" style="margin:0"><label for="tg-${x.id}">Own target %</label><input id="tg-${x.id}" inputmode="numeric" value="${s.targets?.[x.id] ?? ''}" placeholder="Default ${s.settings.threshold}"></div>
        <button type="button" data-sact="settarget" data-id="${x.id}" aria-label="Save target for ${esc(x.name)}">Save target</button></div>
      <div class="swatches" role="radiogroup" aria-label="Colour for ${esc(x.name)}">${PALETTE.map((c) => `<label class="swpick" title="${c}"><input type="radio" name="col-${x.id}" value="${c}" data-sin="color:${x.id}" ${colorFor(s, x.id) === c ? 'checked' : ''}><span style="background:var(--pal-${c})"></span></label>`).join('')}</div>
      ${s.subjects.length > 1 ? `<div class="grid2" style="margin-top:8px;align-items:end"><div class="field" style="margin:0"><label for="mg-${x.id}">Merge into</label><select id="mg-${x.id}"><option value="">Choose…</option>${s.subjects.filter((o) => o.id !== x.id).map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select></div>
      <button type="button" data-sact="merge" data-id="${x.id}" aria-label="Merge ${esc(x.name)} into the chosen subject">Merge</button></div>` : ''}</div>`).join('') : '<p class="hint">None yet.</p>'}
      ${s.subjects.length > 1 ? '<p class="hint">Merging moves the timetable slots, marks and opening balance of a subject into another subject, so they share one percentage. Labs stay labs. Use it when your college counts a lab or tutorial under its course.</p>' : ''}</div>
    <div class="card"><h3>Look</h3><p class="hint" style="margin-top:0">Auto follows your phone: Cream in light mode, Ink in dark mode.</p>
      ${[['auto', 'Auto'], ['cream', 'Cream, light'], ['night', 'Night, dark page with cream cards'], ['ink', 'Ink, all dark']].map(([v, t]) => `<label style="display:flex;gap:10px;align-items:center;min-height:48px;font-weight:700;font-size:1rem;margin:0"><input type="radio" name="theme" value="${v}" style="width:24px;min-height:24px" data-sin="theme" ${(window.attendanceTheme?.get() || 'auto') === v ? 'checked' : ''}>${t}</label>`).join('')}</div>
    <div class="card"><h3>Backdrop (dark looks)</h3>
      ${[['dots', 'Dots'], ['graph', 'Graph paper'], ['teal', 'Deep teal'], ['wine', 'Wine'], ['black', 'Plain black'], ['navy', 'Navy']].map(([v, t]) => `<label style="display:flex;gap:10px;align-items:center;min-height:48px;font-weight:700;font-size:1rem;margin:0"><input type="radio" name="bgpick" value="${v}" style="width:24px;min-height:24px" data-sin="bgpick" ${(window.attendanceTheme?.getBg() || 'dots') === v ? 'checked' : ''}>${t}</label>`).join('')}</div>
    <div class="card"><h3>New semester</h3><p class="hint" style="margin-top:0">Downloads a backup of this semester first, then clears the timetable, subjects, marks and exams so you can set up the next one. Your target percentage, exam eligibility and name stay.</p>
      <button type="button" class="primary" data-sact="newsem">Start a new semester</button></div>
    <div class="card"><h3>Reset</h3><p class="hint">Erases the timetable, subjects, opening balances and all logged attendance. Your name, roll number and passcode are removed too, and cannot be undone.</p>
      <button type="button" class="danger" data-sact="reset">Erase everything</button></div>`,
    acts: {
      elig: () => {
        const v = document.getElementById('el').value.trim();
        if (v !== '' && !(/^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 100)) return openSettings(['Enter a whole number from 1 to 100, or leave it empty.']), focusErrors();
        ctx.store.commit(v === '' ? 'Eligibility badge hidden' : `Eligibility set to ${v}%`, (d) => { d.settings.eligibleAt = v === '' ? null : Number(v); });
        openSettings();
      },
      dates: () => {
        const a = document.getElementById('ss').value, b = document.getElementById('se').value;
        if (!isISODate(a) || !isISODate(b) || a > b) return openSettings(['Enter valid semester dates with the start on or before the end.']), focusErrors();
        ctx.store.commit('Semester dates saved', (d) => { d.settings.semStart = a; d.settings.semEnd = b; });
        openSettings();
      },
      settarget: (el) => {
        const v = document.getElementById(`tg-${el.dataset.id}`).value.trim();
        if (v !== '' && !(/^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 100)) return openSettings(['Enter a whole number from 1 to 100, or leave it empty to use the default.']), focusErrors();
        ctx.store.commit(v === '' ? 'Target reset to the default' : `Target set to ${v}%`, (d) => { d.targets = d.targets || {}; if (v === '') delete d.targets[el.dataset.id]; else d.targets[el.dataset.id] = Number(v); });
        openSettings();
      },
      rename: (el) => {
        const name = document.getElementById(`n-${el.dataset.id}`).value.replace(/\s+/g, ' ').trim();
        const clash = findSubject(ctx.store.state, name);
        if (!name || (clash && clash.id !== el.dataset.id)) return openSettings([name ? `"${name}" is already a subject.` : 'Name cannot be empty.']), focusErrors();
        ctx.store.commit('Subject renamed', (d) => { d.subjects.find((x) => x.id === el.dataset.id).name = name; });
        openSettings();
      },
      merge: (el) => {
        const from = s.subjects.find((x) => x.id === el.dataset.id);
        const toId = document.getElementById(`mg-${el.dataset.id}`).value;
        const to = s.subjects.find((x) => x.id === toId);
        if (!to) return openSettings([`Choose which subject “${from.name}” should merge into.`]), focusErrors();
        if (!confirm(`Merge “${from.name}” into “${to.name}”? Its classes, marks and opening balance move to “${to.name}”, and “${from.name}” is removed. You can undo this.`)) return;
        ctx.store.commit(`Merged ${from.name} into ${to.name}`, (d) => mergeSubjects(d, from.id, to.id));
        openSettings();
      },
      delsub: (el) => {
        const sub = s.subjects.find((x) => x.id === el.dataset.id);
        if (!confirm(`Delete "${sub.name}" with its timetable slots, opening balance and logged attendance? You can undo this.`)) return;
        ctx.store.commit(`Subject "${sub.name}" deleted`, (d) => {
          const id = sub.id;
          d.subjects = d.subjects.filter((x) => x.id !== id); d.template = d.template.filter((t) => t.subjectId !== id);
          delete d.opening[id];
          for (const [k, v] of Object.entries(d.logs)) if (v.sid === id) delete d.logs[k];
        });
        openSettings();
      },
      newsem: async () => {
        if (!confirm('Start a new semester? A backup of this one downloads first, then the timetable, subjects, marks and exams are cleared. You can undo this straight afterwards.')) return;
        await download(false);
        ctx.store.commit('New semester started', (d) => { Object.assign(d, newSemesterState(d)); });
        ctx.closeSheet();
        ctx.goTo(0);
      },
      reset: () => {
        if (!confirm('Erase all data on this device? Attendance can be undone straight afterwards, but your name, roll number and passcode cannot. Export a backup first if unsure.')) return;
        ctx.vault.erase(); ctx.profile = null;
        ctx.store.commit('All data erased', (d) => { d.subjects = []; d.template = []; d.opening = {}; d.logs = {}; d.holidays = {}; d.extras = []; d.settings.semStart = null; d.settings.semEnd = null; });
        openSettings();
      },
    },
    inputs: { color: (el) => ctx.store.commit('Subject colour changed', (d) => { const sub = d.subjects.find((x) => x.id === el.dataset.sin.split(':')[1]); if (sub) sub.color = el.value; }), theme: (el) => window.attendanceTheme?.set(el.value), bgpick: (el) => window.attendanceTheme?.setBg(el.value), thr: (el) => ctx.store.commit(`Target set to ${el.value}%`, (d) => { d.settings.threshold = Number(el.value); }) },
  });
}

// ---------- backup ----------
export function openBackup(result = null) {
  showSheet({
    title: 'Backup and restore', back: openMenu,
    html: `<div class="card"><h3>Export</h3><p class="hint" style="margin-top:0">Saves your attendance, timetable and settings to a JSON file. Keep it somewhere safe (Files, iCloud Drive).</p>
      <label class="checkrow"><input type="checkbox" id="incProfile" ${hasProfile(ctx.profile) ? '' : 'disabled'}><span>Include my name and roll number<small class="hint" style="display:block">Off by default. If ticked, the file holds them as plain readable text, so keep it private.</small></span></label>
      <div class="actions"><button type="button" class="primary" data-sact="export">Download backup</button>${navigator.canShare ? '<button type="button" data-sact="share">Share / Save to Files</button>' : ''}</div></div>
    <div class="card"><h3>Import</h3><p class="hint" style="margin-top:0">Choose a backup file made by this app. It replaces the current data (you can undo).</p>
      <label for="impFile">Backup file (.json)</label><input id="impFile" type="file" accept="application/json,.json" data-sin="imp">
      ${result ? (result.ok ? `<div class="assume" role="status"><strong>Backup is valid:</strong> ${result.state.subjects.length} subjects, ${result.state.template.length} timetable rows, ${Object.keys(result.state.logs).length} logged classes.${result.profile ? ' It also contains a name and roll number, which will be restored.' : ''}
        <div class="actions"><button type="button" class="primary" data-sact="doImport">Replace my data with this backup</button></div></div>`
        : errorBox(result.errors)) : ''}</div>`,
    acts: {
      export: () => download(false),
      share: () => download(true),
      doImport: async () => {
        ctx.store.commit('Backup imported', (d) => { Object.assign(d, result.state); });
        if (result.profile) { await ctx.vault.save(result.profile); ctx.profile = result.profile; }
        openBackup();
      },
    },
    inputs: {
      imp: async (el) => {
        const f = el.files?.[0];
        if (!f) return;
        let res;
        if (f.size > 20e6) res = { ok: false, errors: ['That file is too large to be a backup.'] };
        else res = validateBackup(await f.text().catch(() => '')) ;
        openBackup(res);
        if (!res.ok) focusErrors();
      },
    },
  });
}

const noteBackup = () => ctx.store.patch((d) => { d.settings.lastBackup = todayISO(); });
async function download(share) {
  const include = document.getElementById('incProfile')?.checked && hasProfile(ctx.profile);
  const json = JSON.stringify(makeBackup(ctx.store.state, include ? ctx.profile : null), null, 2);
  const name = `attendance-backup-${todayISO()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (share && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); noteBackup(); return; }
  } catch (e) { if (e?.name === 'AbortError') return; }
  noteBackup();
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  ctx.toast('Backup downloaded');
}

// ---------- about ----------
function openAbout() {
  showSheet({
    title: 'About and assumptions', back: openMenu,
    html: `<div class="card"><h3>Your data</h3><p>Data is stored on this device in the browser. It is copied online only if you sign in under Menu, Account and sync. There is no connection to any college website. The Home Screen app and Safari keep <strong>separate</strong> storage, so use Backup to move data between them.</p></div>
    <div class="card"><h3>How the numbers work</h3><ul>
      <li>Total held = opening balance + classes you marked. Missed and Attended both count as held. “Not yet” counts as nothing.</li>
      <li>Percentage = attended ÷ held.</li>
      <li>Can still miss = floor(attended × 100 ÷ target − held).</li>
      <li>Classes to attend in a row = ceil((target × held − 100 × attended) ÷ (100 − target)).</li>
      <li>Colours: green is at least 5 points above your target, amber is from the target up to 5 points above, red is below it.</li></ul></div>
    <div class="card"><h3>App version</h3><p class="small" style="margin-top:0">Updates arrive by themselves when you open the app online. If something still looks old, this reloads the newest version. Your data is not touched.</p>
      <button type="button" data-sact="update">${icon('history', { size: 18 })}Get the latest version</button></div>
        <div class="card"><h3>Not official</h3><p>The target is your own setting (65, 75 or 85). It is not claimed to be an official VTU rule. Confirm the rule with your college. Holidays and cancelled classes count only if you mark them, so leave those as “Not yet”.</p></div>`,
    acts: {
      update: async () => {
        try {
          for (const r of (await navigator.serviceWorker?.getRegistrations?.()) || []) await r.unregister();
          for (const k of (await caches?.keys?.()) || []) await caches.delete(k);
        } catch { /* nothing cached: just reload */ }
        location.reload();
      },
    },
  });
}

// ---------- bunk calculator ----------
const rowsFor = (n) => [1, 2, 3, n];

function bunkTable(x, rem, n, thr) {
  const lines = rowsFor(n).map((k, idx) => {
    const m = projectMiss(x.attended, x.held, k);
    const e = rem > 0 ? projectSemesterEnd(x.attended, x.held, rem, k) : null;
    const hl = idx === 3;
    return `<tr class="${hl ? 'hl' : ''}"><td>${hl ? `N = ${k}` : `Miss ${k}`}</td><td>${fmtPct(m.pct)}</td><td>${fmtDelta(m.delta) || '–'}</td>
      <td>${e ? `${fmtPct(e.pct)}${e.clamped ? '*' : ''}` : '–'}</td></tr>`;
  }).join('');
  const clampNote = rem > 0 && n > rem ? `<p class="hint">* Only ${rem} classes remain, so the end-of-semester column uses ${rem}.</p>` : '';
  return `<table><caption class="sr-only" style="position:absolute;left:-999px">Projected percentage if you miss the next classes</caption>
    <thead><tr><th scope="col">If you miss the next</th><th scope="col">% after</th><th scope="col">Change</th><th scope="col">End of semester</th></tr></thead><tbody>${lines}</tbody></table>${clampNote}`;
}

export function openBunk(sid) {
  const s = ctx.store.state;
  const x = computeStats(s)[sid];
  if (!x) return;
  const thr = targetFor(s, sid);
  const rem = upcomingCounts(s, todayISO())[sid] || 0;
  const p = percent(x.attended, x.held), st = statusOf(x.attended, x.held, thr);
  const skip = skipAllowance(x.attended, x.held, thr), rec = recovery(x.attended, x.held, thr);
  const budget = semesterSkipBudget(x.attended, x.held, rem, thr);
  const n = () => Math.max(1, Math.min(99, Number(ctx.ui.bunkN) || 1));
  const results = () => `${bunkTable(x, rem, n(), thr)}
    <dl class="kv" style="margin-top:10px">
      <dt>Can miss before dropping below ${thr}%</dt><dd><strong>${x.held ? skip : '–'}</strong></dd>
      ${rem > 0 ? `<dt>Of the ${rem} remaining, can miss and still finish ≥ ${thr}%</dt><dd><strong>${budget}</strong></dd>` : ''}
      ${st === 'red' ? `<dt>Attend in a row to get back to ${thr}%</dt><dd><strong>${rec}</strong></dd>` : ''}</dl>
    ${x.held === 0 ? '<p class="hint">No classes counted yet, so there is no percentage to project. Add previous attendance or mark some classes.</p>' : ''}`;
  showSheet({
    title: x.name, back: ctx.closeSheet, 
    html: `<div class="card"><div class="row-top"><div><div class="pct">${fmtPct(p)}</div><div class="meta">${x.attended} attended of ${x.held} held · target ${thr}%</div></div><span class="chip ${st}">${STATUS_TEXT[st]}</span></div></div>
    <p class="assume">${icon('info', { size: 18 })}<span>Assumption: you attend every other class until the end of the semester (${rem} unmarked classes remain from today). The target is your own setting, not an official VTU rule.</span></p>
    <div class="card"><label for="nIn">Number of upcoming classes to miss (N)</label>
      <div class="stepper"><button type="button" data-sact="dec" aria-label="Decrease N">${icon('minus', { size: 22 })}</button><input id="nIn" type="number" inputmode="numeric" min="1" max="99" value="${n()}" data-sin="n"><button type="button" data-sact="inc" aria-label="Increase N">${icon('plus', { size: 22 })}</button></div>
      <input type="range" min="1" max="${Math.max(10, Math.min(60, rem || 10))}" value="${Math.min(n(), Math.max(10, Math.min(60, rem || 10)))}" data-sin="nr" aria-label="Set N with a slider" style="margin-top:8px;padding:0">
    </div>
    <div class="card" id="bunkOut" aria-live="polite">${results()}</div>`,
    acts: {
      dec: () => setN(n() - 1), inc: () => setN(n() + 1),
    },
    inputs: { n: (el) => setN(el.value, el), nr: (el) => setN(el.value, el) },
  });
  function setN(v, from) {
    ctx.ui.bunkN = Math.max(1, Math.min(99, Number(v) || 1));
    const nIn = document.getElementById('nIn'), r = document.querySelector('#sheetBody input[type=range]');
    if (from !== nIn && !(from && from.value === '' )) nIn.value = n();
    if (from !== r) r.value = Math.min(n(), Number(r.max));
    document.getElementById('bunkOut').innerHTML = results(); // live preview in place
  }
}

// ---------- single class ----------
export function openSkip(date, slotId) {
  const s = ctx.store.state;
  const inst = instancesBetween(s, date, date).find((i) => i.slotId === slotId);
  if (!inst) return;
  const x = computeStats(s)[inst.subjectId], thr = targetFor(s, inst.subjectId);
  const miss = projectMiss(x.attended, x.held, 1), att = projectAttend(x.attended, x.held, 1);
  const stAfter = statusOf(x.attended, x.held + 1, thr);
  const skip = skipAllowance(x.attended, x.held, thr);
  showSheet({
    title: 'Can I skip this class?', back: ctx.closeSheet,
    html: `<div class="card"><div class="subj">${esc(x.name)}</div><div class="meta">${esc(formatLong(date))} · ${fmtTime(inst.start)} – ${fmtTime(inst.end)}${inst.room ? ' · Room ' + esc(inst.room) : ''}</div></div>
    <div class="card"><dl class="kv"><dt>Now</dt><dd>${fmtPct(percent(x.attended, x.held))} (${x.attended}/${x.held})</dd>
      <dt>If you attend this class</dt><dd>${fmtPct(att.pct)} ${esc(fmtDelta(att.delta))}</dd>
      <dt>If you miss this class</dt><dd><strong>${fmtPct(miss.pct)} ${esc(fmtDelta(miss.delta))}</strong></dd>
      <dt>Status after missing</dt><dd><span class="chip ${stAfter}">${STATUS_TEXT[stAfter]}</span></dd>
      <dt>Classes you can miss in total</dt><dd>${x.held ? skip : '–'}</dd></dl></div>
    <p class="assume">Based on today’s totals and counting only this class. You are assumed to attend the rest of the semester. Target ${thr}% is your own setting, not an official VTU rule.</p>
    <div class="actions"><button type="button" data-sact="bunk">Open bunk calculator</button></div>`,
    acts: { bunk: () => openBunk(inst.subjectId) },
  });
}
