// Local-time date helpers. Dates are 'YYYY-MM-DD' strings; weekday is ISO (Mon=1 .. Sun=7).
const pad = (n) => String(n).padStart(2, '0');

export function toISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function fromISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0); // noon avoids DST edge cases
}
export const isISODate = (s) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toISO(fromISO(s)) === s;
export const todayISO = () => toISO(new Date());
export function addDays(iso, n) {
  const d = fromISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
export function weekday(iso) {
  const g = fromISO(iso).getDay();
  return g === 0 ? 7 : g;
}
export function* eachDate(from, to) {
  for (let d = from; d <= to; d = addDays(d, 1)) yield d;
}
export const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function formatLong(iso) {
  return fromISO(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
export const timeToMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export function fmtTime(t) {
  let h = Number(t.slice(0, 2));
  const ap = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}:${t.slice(3, 5)} ${ap}`;
}
export function formatDay(iso) {
  return fromISO(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
