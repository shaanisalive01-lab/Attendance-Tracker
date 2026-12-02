// Stores the personal profile on this device. With a passcode it is encrypted (AES-GCM, key from PBKDF2-SHA-256).
// Only the profile is encrypted. Attendance numbers are not secret and stay in ordinary storage.
import { emptyProfile } from './profile.js';

const KEY = 'attendance-tracker/profile';
const FAILS = 'attendance-tracker/lockfails';
const ITER = 210000;
export const MIN_PASSCODE = 6;
const enc = new TextEncoder(), dec = new TextDecoder();

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function createVault(storage = globalThis.localStorage, c = globalThis.crypto, now = () => Date.now(), iterations = ITER) {
  let key = null, profile = null;
  const rec = () => { try { return JSON.parse(storage.getItem(KEY) || 'null'); } catch { return null; } };
  const derive = async (pass, salt, iter) => {
    const base = await c.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
    return c.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  };
  const seal = async (k, value) => {
    const iv = c.getRandomValues(new Uint8Array(12));
    const ct = await c.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(JSON.stringify(value)));
    return { iv: b64(iv), ct: b64(ct) };
  };
  const waitSeconds = () => {
    let f; try { f = JSON.parse(storage.getItem(FAILS) || 'null'); } catch { f = null; }
    if (!f || f.n < 3) return 0;
    return Math.max(0, Math.ceil((f.t + Math.min(300, 5 * 2 ** (f.n - 3)) * 1000 - now()) / 1000));
  };

  return {
    hasPasscode: () => rec()?.enc === true,
    isLocked: () => rec()?.enc === true && key === null,
    waitSeconds,
    /** Current profile; throws if locked. */
    read() {
      const r = rec();
      if (!r) return emptyProfile();
      if (r.enc) { if (!profile) throw new Error('locked'); return { ...profile }; }
      return { ...emptyProfile(), ...r.data };
    },
    async save(p) {
      const r = rec();
      if (r?.enc) {
        if (!key) throw new Error('locked');
        storage.setItem(KEY, JSON.stringify({ v: 1, enc: true, salt: r.salt, iter: r.iter, ...(await seal(key, p)) }));
        profile = { ...p };
      } else storage.setItem(KEY, JSON.stringify({ v: 1, enc: false, data: p }));
    },
    async setPasscode(pass) {
      if (typeof pass !== 'string' || pass.length < MIN_PASSCODE || pass.length > 64) throw new Error(`Passcode must be ${MIN_PASSCODE} to 64 characters.`);
      const current = this.read();
      const salt = c.getRandomValues(new Uint8Array(16));
      key = await derive(pass, salt, iterations);
      profile = { ...current };
      storage.setItem(KEY, JSON.stringify({ v: 1, enc: true, salt: b64(salt), iter: iterations, ...(await seal(key, current)) }));
      storage.removeItem(FAILS);
    },
    /** Returns {ok} or {ok:false, wait?} . Wrong passcodes slow down after 3 tries. */
    async unlock(pass) {
      const r = rec();
      if (!r?.enc) return { ok: true };
      const wait = waitSeconds();
      if (wait > 0) return { ok: false, wait };
      try {
        const k = await derive(pass, unb64(r.salt), r.iter);
        const plain = await c.subtle.decrypt({ name: 'AES-GCM', iv: unb64(r.iv) }, k, unb64(r.ct));
        key = k; profile = { ...emptyProfile(), ...JSON.parse(dec.decode(plain)) };
        storage.removeItem(FAILS);
        return { ok: true };
      } catch {
        let f; try { f = JSON.parse(storage.getItem(FAILS) || 'null'); } catch { f = null; }
        storage.setItem(FAILS, JSON.stringify({ n: (f?.n || 0) + 1, t: now() }));
        return { ok: false, wait: waitSeconds() };
      }
    },
    lock() { key = null; profile = null; },
    async removePasscode() {
      if (!this.hasPasscode()) return;
      if (!key) throw new Error('locked');
      const p = { ...profile };
      storage.setItem(KEY, JSON.stringify({ v: 1, enc: false, data: p }));
      key = null; profile = null;
    },
    /** Remove the profile and passcode completely. */
    erase() { storage.removeItem(KEY); storage.removeItem(FAILS); key = null; profile = null; },
  };
}
