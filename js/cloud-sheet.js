// Menu > Account: sign in, and keep this phone and the database in step.
import { ctx, esc } from './ctx.js';
import { showSheet, errorBox, focusErrors } from './sheet-core.js';
import { CLOUD } from './config.js';
import { createCloud, syncDecision, fingerprint } from './cloud.js';
import { emptyState, validateBackup, makeBackup } from './model.js';

export const cloud = createCloud(CLOUD);
let running = Promise.resolve(), lastError = '', conflict = null;

const locked = () => document.body.classList.contains('locked');
const mark = (user, syncedAt) => cloud.setMeta({ userId: user.id, syncedAt, hash: fingerprint(JSON.stringify(ctx.store.state)) });

async function step(choice) {
  const user = cloud.user();
  if (!cloud.configured || !user || locked()) return 'off';
  const remote = await cloud.fetchRemote();
  const meta = cloud.meta(), mine = meta?.userId === user.id ? meta : null;
  const state = ctx.store.state, sent = JSON.stringify(state);
  const hasLocal = !!(state.subjects.length || state.template.length || state.exams.length);
  let action = choice || syncDecision({ remoteAt: remote?.updated_at || null, syncedAt: mine?.syncedAt || null, localChanged: mine ? fingerprint(sent) !== mine.hash : hasLocal, hasLocal, otherUser: !!meta && meta.userId !== user.id });
  conflict = action === 'conflict' ? { hasRemote: !!remote } : null;
  if (action === 'fresh') { ctx.store.commit('Started empty', (d) => Object.assign(d, emptyState())); action = 'push'; }
  if (action === 'push') {
    const data = ctx.store.state, hash = fingerprint(JSON.stringify(data));
    cloud.setMeta({ userId: user.id, syncedAt: await cloud.push(data, remote?.updated_at || null), hash });
  }
  if (action === 'pull' && remote) {
    const res = validateBackup(makeBackup(remote.data));
    if (!res.ok) throw new Error('The saved copy in your account is damaged. Nothing was changed.');
    ctx.store.commit('Downloaded from your account', (d) => Object.assign(d, res.state));
    mark(user, remote.updated_at);
  }
  return action;
}

/** Runs one sync at a time. choice forces 'push', 'pull' or 'fresh'. */
export function syncNow(choice) {
  const next = running.catch(() => {}).then(() => step(choice)).then((r) => { lastError = ''; return r; }, (e) => { lastError = e.message; throw e; });
  running = next;
  return next;
}

async function quietSync() {
  try { if ((await syncNow()) === 'conflict') ctx.toast('Open Menu > Account to choose which data to keep'); } catch { /* offline: shown in Account */ }
}

export function startSync() {
  if (!cloud.configured) return;
  let timer;
  ctx.store.subscribe(() => { clearTimeout(timer); timer = setTimeout(quietSync, 4000); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') quietSync(); });
  quietSync();
}

const SETUP = `<div class="card"><h3>Database not connected yet</h3><p class="hint" style="margin-top:0">The app works offline without it. To let other people have accounts, the owner does this once:</p>
  <ol class="small"><li>Create a free project at supabase.com</li><li>SQL Editor: paste and run supabase/schema.sql</li><li>Put the project URL and public key in js/config.js, then publish</li></ol></div>`;

export function openAccount(back = null, errors = []) {
  if (!cloud.configured) return showSheet({ title: 'Account', back, html: SETUP });
  const user = cloud.user();
  if (!user) return signedOut(back, errors);
  const redraw = (errs) => openAccount(back, errs);
  const act = (choice) => async () => { try { const r = await syncNow(choice); ctx.toast(r === 'conflict' ? 'Choose which data to keep' : 'Synced'); redraw(); } catch (e) { redraw([e.message]); focusErrors(); } };
  showSheet({
    title: 'Account', back,
    html: `${errorBox(errors.length ? errors : lastError ? [lastError] : [])}<div class="card"><h3>${esc(user.email)}</h3>
      ${conflict ? `<p class="hint" style="margin-top:0">This phone${conflict.hasRemote ? ' and your account hold different data. Pick the one to keep; the other is replaced.' : ' holds data from someone else.'}</p>
        <div class="actions"><button type="button" data-sact="push">Keep this phone's data</button><button type="button" data-sact="${conflict.hasRemote ? 'pull' : 'fresh'}">${conflict.hasRemote ? "Use the account's data" : 'Start empty'}</button></div>`
      : '<p class="hint" style="margin-top:0">Changes upload on their own when you are online.</p><div class="actions"><button type="button" class="primary" data-sact="sync">Sync now</button></div>'}
      <div class="actions"><button type="button" data-sact="out">Sign out</button></div></div>`,
    acts: {
      sync: act(), push: act('push'), pull: act('pull'), fresh: act('fresh'),
      out: async () => {
        let saved = false;
        try { saved = (await syncNow()) !== 'conflict'; } catch { /* offline */ }
        await cloud.signOut();
        if (saved && confirm('Also remove the attendance data from this phone? It stays in your account. Cancel keeps it here.')) {
          localStorage.removeItem('attendance-tracker/v1'); localStorage.removeItem('attendance-tracker/undo'); cloud.setMeta(null);
          location.reload();
          return;
        }
        redraw();
      },
    },
  });
}

function signedOut(back, errors, typed = '') {
  let email = typed, password = '', busy = false;
  const go = (method) => async () => {
    if (busy) return;
    if (!email || password.length < 8) { signedOut(back, ['Enter your email and a password of at least 8 characters.'], email); return focusErrors(); }
    busy = true;
    try {
      const session = await cloud[method](email, password);
      if (!session) { signedOut(back, ['Check your email to confirm the account, then sign in.'], email); return; }
      await syncNow();
      openAccount(back);
    } catch (e) { cloud.user() ? openAccount(back, [e.message]) : signedOut(back, [e.message], email); focusErrors(); }
  };
  showSheet({
    title: 'Account', back,
    html: `${errorBox(errors)}<div class="card"><p class="hint" style="margin-top:0">Sign in to keep your attendance in the database and use it on another phone. Name, roll number and proof photos stay on this phone.</p>
      <div class="field"><label for="acEmail">Email</label><input id="acEmail" type="email" autocomplete="username" autocapitalize="off" data-sin="email" value="${esc(typed)}"></div>
      <div class="field"><label for="acPass">Password</label><input id="acPass" type="password" autocomplete="current-password" data-sin="pass"></div>
      <div class="actions"><button type="button" class="primary" data-sact="in">Sign in</button><button type="button" data-sact="up">Create account</button></div></div>`,
    inputs: { email: (el) => { email = el.value.trim(); }, pass: (el) => { password = el.value; } },
    acts: { in: go('signIn'), up: go('signUp') },
  });
}
