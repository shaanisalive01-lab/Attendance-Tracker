// Lock screen + auto-lock. Shows before anything else when a passcode is set.
import { ctx } from './ctx.js';

const $ = (id) => document.getElementById(id);
let vault, onChange;

function show(message = '') {
  ctx.closeSheet();
  document.body.classList.add('locked');
  $('lock').hidden = false;
  $('lockMsg').textContent = message;
  $('lockPass').value = '';
  setTimeout(() => $('lockPass').focus(), 0);
}

function hide() {
  $('lock').hidden = true;
  document.body.classList.remove('locked');
  $('lockPass').value = '';
  $('lockMsg').textContent = '';
}

export function lockNow() {
  if (!vault.hasPasscode()) return false;
  vault.lock();
  ctx.profile = null;
  onChange?.(false);
  show();
  return true;
}

/** vault: createVault() result; wipeAll: erases everything on this device; unlocked(profile): called after each unlock. */
export function initLock(v, { wipeAll, unlocked, changed }) {
  vault = v; onChange = changed;
  if (vault.isLocked()) show(); else ctx.profile = safeRead();

  $('lockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('lockGo'); btn.disabled = true;
    const r = await vault.unlock($('lockPass').value);
    btn.disabled = false;
    if (r.ok) { ctx.profile = safeRead(); hide(); unlocked(ctx.profile); return; }
    $('lockMsg').textContent = r.wait ? `Too many tries. Wait ${r.wait} seconds and try again.` : 'That passcode is not right.';
    $('lockPass').select();
  });
  $('lockForgot').addEventListener('click', () => {
    if (!confirm('A forgotten passcode cannot be recovered. Erasing clears ALL data on this device (attendance, timetable, name and roll number). You can restore a backup afterwards. Erase everything?')) return;
    wipeAll();
  });

  // lock again when the app comes back after being away for a minute
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 60000) lockNow();
    hiddenAt = 0;
  });
}

function safeRead() { try { return vault.read(); } catch { return null; } }
