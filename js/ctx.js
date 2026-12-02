// Tiny shared context so panels and sheets can talk without circular imports.
import { todayISO } from './dates.js';
export const ctx = {
  store: null,
  vault: null,
  profile: null,
  ui: { date: todayISO(), bunkN: 4, tab: 'today' },
  render: () => {},
  toast: () => {},
  openSheet: () => {},
  closeSheet: () => {},
};
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtPct = (p) => (p === null || p === undefined ? '–' : `${p.toFixed(1)}%`);
export const fmtDelta = (d) => (d === null || d === undefined ? '' : `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d).toFixed(1)} pts`);
export const STATUS_TEXT = { green: 'On track', amber: 'Close to limit', red: 'Below target', none: 'No data yet' };
