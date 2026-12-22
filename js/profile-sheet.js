// Menu > Profile and privacy: name, roll number, passcode, and a plain list of what is stored where.
import { ctx, esc } from './ctx.js';
import { icon } from './icons.js';
import { showSheet, errorBox, focusErrors } from './sheet-core.js';
import { validateProfile, hasProfile } from './profile.js';
import { MIN_PASSCODE } from './vault.js';

let vault, lockNow;
export function initProfileSheet(v, lockFn) { vault = v; lockNow = lockFn; }

const initial = (p) => (p?.name?.trim()[0] || '?').toUpperCase();

export function idLine() {
  const p = ctx.profile;
  if (!hasProfile(p)) return '';
  return `<div class="card idcard"><div class="avatar" aria-hidden="true">${esc(initial(p))}</div><div><strong>${esc(p.name || 'No name')}</strong><div class="meta">${esc([p.roll, p.college].filter(Boolean).join(' · '))}</div></div></div>`;
}

export function openProfile(back = null, errors = [], notice = '') {
  const p = ctx.profile || { name: '', roll: '', college: '' };
  const locked = vault.hasPasscode();
  showSheet({
    title: 'Profile and privacy', back: back || ctx.closeSheet,
    html: `${errorBox(errors)}${notice ? `<p class="assume" role="status">${icon('check', { size: 18 })}<span>${esc(notice)}</span></p>` : ''}
    <div class="card"><h3>Your details (optional)</h3>
      <div class="field"><label for="pn">Name</label><input id="pn" autocomplete="name" autocapitalize="words" maxlength="60" value="${esc(p.name)}"></div>
      <div class="field"><label for="pr">Roll number (USN)</label><input id="pr" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" value="${esc(p.roll)}" placeholder="1KS21CS001"></div>
      <div class="field"><label for="pc">College</label><input id="pc" autocomplete="off" maxlength="80" value="${esc(p.college)}"></div>
      <div class="actions"><button type="button" class="primary" data-sact="save">Save details</button>
      ${hasProfile(p) ? '<button type="button" class="danger" data-sact="clear">Remove my details</button>' : ''}</div>
      <p class="hint">Nothing here is needed for the app to work, and it is never sent anywhere.</p></div>
    <div class="card"><h3>Passcode lock</h3>
      <p class="small" style="margin:0 0 8px">${locked ? 'On. The app asks for it on opening and after a minute away. Your details are stored encrypted.' : 'Off. Turn it on to hide the whole app behind a passcode and store your details encrypted.'}</p>
      ${locked ? `<div class="actions"><button type="button" data-sact="lock">${icon('check', { size: 18 })}Lock now</button><button type="button" data-sact="remove">Turn off</button></div>
        <div class="field" style="margin-top:12px"><label for="np">New passcode (${MIN_PASSCODE}+ characters)</label><input id="np" type="password" autocomplete="off"></div><button type="button" data-sact="change">Change passcode</button>`
      : `<div class="field"><label for="np">Passcode (${MIN_PASSCODE}+ characters)</label><input id="np" type="password" autocomplete="off" autocapitalize="off"></div>
         <div class="field"><label for="np2">Repeat passcode</label><input id="np2" type="password" autocomplete="off" autocapitalize="off"></div><button type="button" class="primary" data-sact="set">Turn on passcode</button>`}
      <p class="hint">A longer passcode is safer. If you forget it, the only way back in is erasing the app's data and restoring a backup. It cannot be recovered.</p></div>
    <div class="card"><h3>What is stored, and where</h3><ul class="small" style="margin:0;padding-left:18px">
      <li>Name and roll number stay in this browser on this phone, even if you sign in. No tracking.</li>
      <li>Name and roll number: ${locked ? 'encrypted with your passcode' : 'stored as plain text (turn on the passcode to encrypt them)'}.</li>
      <li>Attendance, timetable and notes are not encrypted. They are not personal identifiers, and the passcode hides them behind the lock screen.</li>
      <li>Backups and the widget file leave out your name and roll number unless you tick the box when exporting a backup.</li>
      <li>The page can only contact the OCR library host, and only when you scan a photo.</li></ul></div>`,
    acts: {
      save: async () => {
        const r = validateProfile({ name: v('pn'), roll: v('pr'), college: v('pc') });
        if (!r.ok) { openProfile(back, r.errors); focusErrors(); return; }
        await vault.save(r.value); ctx.profile = r.value; openProfile(back, [], 'Details saved.');
      },
      clear: async () => {
        if (!confirm('Remove your name, roll number and college from this device?')) return;
        await vault.save({ name: '', roll: '', college: '' }); ctx.profile = { name: '', roll: '', college: '' }; openProfile(back, [], 'Details removed.');
      },
      set: async () => {
        const a = v('np'), b = v('np2');
        if (a !== b) { openProfile(back, ['The two passcodes do not match.']); focusErrors(); return; }
        try { await vault.setPasscode(a); } catch (e) { openProfile(back, [e.message]); focusErrors(); return; }
        openProfile(back, [], 'Passcode is on.');
      },
      change: async () => {
        try { await vault.setPasscode(v('np')); } catch (e) { openProfile(back, [e.message]); focusErrors(); return; }
        openProfile(back, [], 'Passcode changed.');
      },
      remove: async () => {
        if (!confirm('Turn off the passcode? Your details will be stored without encryption.')) return;
        await vault.removePasscode(); openProfile(back, [], 'Passcode is off.');
      },
      lock: () => lockNow(),
    },
  });
}
const v = (id) => document.getElementById(id)?.value ?? '';
