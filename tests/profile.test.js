import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProfile, hasProfile } from '../js/profile.js';
import { createVault } from '../js/vault.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };

test('profile validation cleans input and rejects bad values', () => {
  const ok = validateProfile({ name: '  Asha   K.  Rao ', roll: ' 1ks21cs001 ', college: ' Some  College ' });
  assert.deepEqual(ok.value, { name: 'Asha K. Rao', roll: '1KS21CS001', college: 'Some College' });
  assert.ok(validateProfile({ name: 'Ravi <script>' }).errors[0].startsWith('Name'));
  assert.ok(validateProfile({ roll: 'x' }).errors[0].startsWith('Roll'));
  assert.ok(validateProfile({ college: '<b>x</b>' }).errors[0].startsWith('College'));
  assert.ok(validateProfile({ name: 'a'.repeat(61) }).errors.length);
  assert.equal(validateProfile({ name: 'ಅನನ್ಯ ಶೆಟ್ಟಿ' }).ok, true); // Kannada names are fine
  assert.deepEqual(validateProfile(null).value, { name: '', roll: '', college: '' });
  assert.equal(hasProfile({ name: '', roll: '', college: '' }), false);
});

test('without a passcode the profile is stored plainly and survives reload', async () => {
  const st = mem(); const v = createVault(st, undefined, undefined, 1000);
  await v.save({ name: 'A', roll: '1AB21CS001', college: '' });
  assert.equal(createVault(st, undefined, undefined, 1000).read().roll, '1AB21CS001');
  assert.equal(v.hasPasscode(), false);
});

test('with a passcode the stored record contains no readable personal data', async () => {
  const st = mem(); const v = createVault(st, undefined, undefined, 1000);
  await v.save({ name: 'Asha Rao', roll: '1KS21CS001', college: 'Test College' });
  await v.setPasscode('correct horse');
  const raw = st.getItem('attendance-tracker/profile');
  for (const secret of ['Asha', 'Rao', '1KS21CS001', 'Test College']) assert.ok(!raw.includes(secret), `leaked ${secret}`);
  assert.equal(v.hasPasscode(), true);
  assert.equal(v.read().name, 'Asha Rao'); // still unlocked in this session
});

test('locked vault refuses reads until the right passcode is given', async () => {
  const st = mem(); const a = createVault(st, undefined, undefined, 1000);
  await a.save({ name: 'Asha', roll: '1KS21CS001', college: '' });
  await a.setPasscode('correct horse');
  const b = createVault(st, undefined, undefined, 1000); // fresh session
  assert.equal(b.isLocked(), true);
  assert.throws(() => b.read(), /locked/);
  assert.equal((await b.unlock('wrong passcode')).ok, false);
  assert.throws(() => b.read(), /locked/);
  assert.equal((await b.unlock('correct horse')).ok, true);
  assert.equal(b.read().name, 'Asha');
  await b.save({ name: 'Asha K', roll: '1KS21CS001', college: '' });
  const c = createVault(st, undefined, undefined, 1000); await c.unlock('correct horse');
  assert.equal(c.read().name, 'Asha K');
});

test('wrong passcodes are slowed down after three tries and cleared on success', async () => {
  const st = mem(); let t = 1_000_000;
  const v = createVault(st, undefined, () => t, 1000);
  await v.setPasscode('correct horse'); v.lock();
  for (let i = 0; i < 3; i++) assert.equal((await v.unlock('nope nope')).ok, false);
  const r = await v.unlock('correct horse'); // blocked even with the right passcode
  assert.equal(r.ok, false); assert.ok(r.wait > 0);
  t += 6000; // wait elapsed
  assert.equal((await v.unlock('correct horse')).ok, true);
  assert.equal(st.getItem('attendance-tracker/lockfails'), null);
});

test('passcode must be long enough; remove and erase work', async () => {
  const st = mem(); const v = createVault(st, undefined, undefined, 1000);
  await assert.rejects(() => v.setPasscode('12345'), /6 to 64/);
  await v.save({ name: 'Asha', roll: '', college: '' });
  await v.setPasscode('correct horse');
  await v.removePasscode();
  assert.equal(v.hasPasscode(), false);
  assert.equal(createVault(st, undefined, undefined, 1000).read().name, 'Asha');
  v.erase();
  assert.equal(st.getItem('attendance-tracker/profile'), null);
});

import { makeBackup, validateBackup, emptyState } from '../js/model.js';

test('backup omits personal info by default and carries it only when asked', () => {
  const s = emptyState();
  const plain = makeBackup(s);
  assert.equal('profile' in plain, false);
  assert.ok(!JSON.stringify(plain).includes('1KS21CS001'));
  const withP = makeBackup(s, { name: 'Asha', roll: '1ks21cs001', college: '' });
  assert.equal(withP.profile.roll, '1KS21CS001');
  const r = validateBackup(withP);
  assert.ok(r.ok, r.errors.join(';'));
  assert.deepEqual(r.profile, { name: 'Asha', roll: '1KS21CS001', college: '' });
  assert.equal(validateBackup(plain).profile, null);
});

test('a backup with malformed personal details is rejected', () => {
  const b = makeBackup(emptyState());
  b.profile = { name: '<img onerror=x>', roll: '!!', college: '' };
  const r = validateBackup(b);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /personal details/);
  b.profile = 'string';
  assert.equal(validateBackup(b).ok, false);
});

test('undo history and widget file never hold personal info', async () => {
  const { createStore } = await import('../js/store.js');
  const st = mem(); const store = createStore(st);
  store.commit('x', (d) => { d.settings.threshold = 85; });
  for (const v of st._m.values()) assert.ok(!v.includes('"roll"'));
});
