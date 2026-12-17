// The attendance gauge: a half-circle dial with a needle and a mark at your target.
// On app open the needle revs to full and settles on the real number, like a scooter dashboard starting up.

export const SWEEP_MS = { up: 1400, hold: 240, down: 1800 };

const CX = 160, CY = 168, R = 128;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const pt = (pct, r) => { const a = Math.PI * (pct / 100); return [CX - r * Math.cos(a), CY - r * Math.sin(a)]; };
const f = (n) => n.toFixed(1);
const ARC = `M${CX - R} ${CY} A${R} ${R} 0 0 1 ${CX + R} ${CY}`;

/** Needle rotation in degrees: -90 is pointing left (0%), 0 is straight up (50%), 90 is pointing right (100%). */
export const needleAngle = (pct) => clamp(pct, 0, 100) * 1.8 - 90;

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 4);

/** The percentage shown `elapsed` ms after the sweep starts: up to 100, a short hold, then down to `pct`. */
export function sweepValue(elapsed, pct) {
  const { up, hold, down } = SWEEP_MS;
  if (elapsed <= 0) return 0;
  if (elapsed < up) return 100 * easeInOut(elapsed / up);
  if (elapsed < up + hold) return 100;
  if (elapsed < up + hold + down) return 100 - (100 - pct) * easeOut((elapsed - up - hold) / down);
  return pct;
}

function ticks() {
  let out = '';
  for (let p = 0; p <= 100; p += 5) {
    const major = p % 25 === 0;
    const [x1, y1] = pt(p, major ? 100 : 106), [x2, y2] = pt(p, 114);
    out += `<line class="tk${major ? ' major' : ''}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`;
    if (major) { const [lx, ly] = pt(p, 84); out += `<text class="tl" x="${f(lx)}" y="${f(ly + 4)}" text-anchor="middle">${p}</text>`; }
  }
  return out;
}

/** The big dial. `data-pct` and the starting markup are the final state, so a re-render never replays the sweep. */
export function dialHTML(pct, target, status, label) {
  const [mx1, my1] = pt(target, R - 14), [mx2, my2] = pt(target, R + 12);
  return `<button type="button" class="dial ${status}" data-act="dial-replay" data-pct="${pct}" aria-label="${label}. Tap to replay the gauge">
    <svg viewBox="0 0 320 188" aria-hidden="true">
      <path class="track" d="${ARC}" pathLength="100"/>
      <path class="val" d="${ARC}" pathLength="100" stroke-dasharray="${clamp(pct, 0, 100).toFixed(2)} 100"/>
      ${ticks()}
      <line class="target" x1="${f(mx1)}" y1="${f(my1)}" x2="${f(mx2)}" y2="${f(my2)}"/>
      <g class="needle" transform="rotate(${needleAngle(pct).toFixed(2)} ${CX} ${CY})"><line x1="${CX}" y1="${CY}" x2="${CX}" y2="${CY - R + 22}"/></g>
      <circle class="hub" cx="${CX}" cy="${CY}" r="9"/><circle class="hub-in" cx="${CX}" cy="${CY}" r="3.5"/>
    </svg></button>`;
}

/** A small static dial for list rows. */
export function miniDialHTML(pct, target, status) {
  const a = Math.PI * (target / 100), at = (r) => `${f(36 - r * Math.cos(a))}" y1="${f(38 - r * Math.sin(a))}`;
  const x2 = f(36 - 33 * Math.cos(a)), y2 = f(38 - 33 * Math.sin(a));
  return `<svg class="mini ${status}" viewBox="0 0 72 44" aria-hidden="true"><path class="track" d="M8 38 A28 28 0 0 1 64 38" pathLength="100"/>
    <path class="val" d="M8 38 A28 28 0 0 1 64 38" pathLength="100" stroke-dasharray="${clamp(pct ?? 0, 0, 100).toFixed(2)} 100"/>
    <line class="target" x1="${at(22)}" x2="${x2}" y2="${y2}"/></svg>`;
}

let running = 0;
/** Play the start-up sweep on a dial that is on screen. Resolves when done; stops quietly if the dial is re-rendered away. */
export function sweepDial(root, numEl, pct, onTick = null) {
  if (!root || typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const needle = root.querySelector('.needle'), val = root.querySelector('.val');
  let lastTick = 0;
  const apply = (v) => {
    if (onTick && Math.abs(v - lastTick) >= 10) { lastTick = Math.floor(v / 10) * 10; onTick(); }
    needle.setAttribute('transform', `rotate(${needleAngle(v).toFixed(2)} ${CX} ${CY})`);
    val.setAttribute('stroke-dasharray', `${clamp(v, 0, 100).toFixed(2)} 100`);
    if (numEl) numEl.textContent = `${v.toFixed(1)}%`;
  };
  const id = ++running;
  const start = performance.now();
  apply(0);
  const frame = (now) => {
    if (id !== running || !root.isConnected) return;
    const t = now - start;
    apply(sweepValue(t, pct));
    if (t < SWEEP_MS.up + SWEEP_MS.hold + SWEEP_MS.down) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ---------- the battery meter (Gen Z look) ----------
/** Ten cells; whole cells are full, the next one is partly full. Returns the fill (0 to 1) of each cell. */
export function batteryCells(pct, n = 10) {
  const p = clamp(pct, 0, 100) / (100 / n);
  return Array.from({ length: n }, (_, i) => clamp(p - i, 0, 1));
}

export function batteryHTML(pct, target, status, label) {
  return `<button type="button" class="battery ${status}" data-act="dial-replay" data-pct="${pct}" aria-label="${label}. Tap to replay the meter">
    <span class="cells">${batteryCells(pct).map((c) => `<i><b style="width:${(c * 100).toFixed(1)}%"></b></i>`).join('')}<span class="flag" style="left:${target}%" aria-hidden="true">${target}</span></span></button>`;
}

/** The start-up sweep for the battery: fills to full, holds, then drains to the real number. */
export function sweepBattery(root, numEl, pct, onTick = null) {
  if (!root || typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const bars = [...root.querySelectorAll('.cells i b')];
  let lastTick = 0;
  const apply = (v) => {
    if (onTick && Math.abs(v - lastTick) >= 10) { lastTick = Math.floor(v / 10) * 10; onTick(); }
    batteryCells(v).forEach((c, i) => { if (bars[i]) bars[i].style.width = `${(c * 100).toFixed(1)}%`; });
    if (numEl) numEl.textContent = `${v.toFixed(1)}%`;
  };
  const id = ++running;
  const start = performance.now();
  apply(0);
  const frame = (now) => {
    if (id !== running || !root.isConnected) return;
    const t = now - start;
    apply(sweepValue(t, pct));
    if (t < SWEEP_MS.up + SWEEP_MS.hold + SWEEP_MS.down) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
