// localStorage persistence + undo stack. No network, no accounts.
import { emptyState, validateBackup, makeBackup } from './model.js';

const KEY = 'attendance-tracker/v1';
const UNDO_KEY = 'attendance-tracker/undo';
const MAX_UNDO = 15;

export function createStore(storage = globalThis.localStorage) {
  let state = emptyState();
  let undo = []; // [{label, json}]
  let loadNotice = null;
  const subs = new Set();

  try {
    const raw = storage.getItem(KEY);
    if (raw) {
      const res = validateBackup(makeBackup(JSON.parse(raw)));
      if (res.ok) state = res.state;
      else { storage.setItem(KEY + '/corrupt', raw); loadNotice = 'Saved data looked damaged, so the app started empty. A copy was kept on this device.'; }
    }
    const u = JSON.parse(storage.getItem(UNDO_KEY) || '[]');
    if (Array.isArray(u)) undo = u.filter((x) => x && typeof x.json === 'string').slice(-MAX_UNDO);
  } catch { loadNotice = 'Saved data could not be read, so the app started empty.'; }

  function persist() {
    try {
      storage.setItem(KEY, JSON.stringify(state));
      storage.setItem(UNDO_KEY, JSON.stringify(undo));
      return true;
    } catch {
      try { undo = undo.slice(-2); storage.setItem(KEY, JSON.stringify(state)); storage.setItem(UNDO_KEY, JSON.stringify(undo)); return true; } catch { return false; }
    }
  }
  const emit = (info) => subs.forEach((f) => f(info));

  return {
    get state() { return state; },
    get loadNotice() { return loadNotice; },
    canUndo: () => undo.length > 0,
    undoLabel: () => (undo.length ? undo[undo.length - 1].label : ''),
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    /** mutate(draft) edits a deep copy; the store swaps it in, saves, and records an undo step. */
    commit(label, mutate) {
      const prev = JSON.stringify(state);
      const draft = JSON.parse(prev);
      mutate(draft);
      state = draft;
      undo.push({ label, json: prev });
      if (undo.length > MAX_UNDO) undo.shift();
      const saved = persist();
      emit({ kind: 'commit', label, saved });
    },
    /** Change something that should not appear in Undo history (e.g. 'last backup' date). */
    patch(mutate) {
      const draft = JSON.parse(JSON.stringify(state));
      mutate(draft);
      state = draft;
      const saved = persist();
      emit({ kind: 'patch', label: '', saved });
    },
    undo() {
      const step = undo.pop();
      if (!step) return false;
      state = JSON.parse(step.json);
      const saved = persist();
      emit({ kind: 'undo', label: step.label, saved });
      return true;
    },
  };
}
