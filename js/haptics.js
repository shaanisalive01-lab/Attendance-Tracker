// A light tap on touch. Android Chrome supports navigator.vibrate. iPhone Safari does not, but iOS 17.4+ gives a small haptic
// when a native switch control is toggled during a tap, so a hidden switch is clicked from inside the tap handler.
let sw = null;
function iosSwitch() {
  if (sw) return sw;
  const label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText = 'position:fixed;left:-99px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
  const input = document.createElement('input');
  input.type = 'checkbox'; input.setAttribute('switch', ''); input.tabIndex = -1;
  label.append(input); document.body.append(label);
  sw = label;
  return sw;
}

/** kind: 'tap' (one light tick) or 'success' (two quick ticks). Never throws, does nothing where unsupported. */
let lastAt = 0;
export function haptic(kind = 'tap') {
  const now = Date.now();
  if (now - lastAt < 30) return; // sliding fires fast; one tick per move is plenty
  lastAt = now;
  try {
    if (typeof navigator.vibrate === 'function') { navigator.vibrate(kind === 'success' ? [10, 40, 14] : 8); return; }
    const label = iosSwitch();
    label.click();
    if (kind === 'success') setTimeout(() => label.click(), 70);
  } catch { /* haptics are a nicety */ }
}
