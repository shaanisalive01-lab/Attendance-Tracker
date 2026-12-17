// Sliding a finger along a row of buttons: each time it moves onto a new one you feel a tick, and lifting selects it.
import { haptic } from './haptics.js';

/** Index of the rect the x position is over, or the nearest one when it is in a gap or outside the row. -1 when there are none. */
export function indexAt(rects, x) {
  let best = -1, bestDist = Infinity;
  rects.forEach((r, i) => {
    const d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    if (d < bestDist) { best = i; bestDist = d; }
  });
  return best;
}

/**
 * root: a stable element. itemSel: the buttons. groupSel: the element holding one row of them (defaults to root).
 * onEnter(item, index): the finger reached a new item. onCommit(item): the finger lifted on a different item than it started on.
 * A plain tap is left to the normal click.
 */
export function attachSlide(root, itemSel, { groupSel = null, onEnter = null, onCommit = null, hoverClass = 'slide-hover' } = {}) {
  let down = null;
  const clear = () => { if (down) down.group.querySelectorAll(`.${hoverClass}`).forEach((el) => el.classList.remove(hoverClass)); };
  root.addEventListener('pointerdown', (e) => {
    const item = e.target.closest(itemSel);
    if (!item || !root.contains(item) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    down = { item, cur: item, moved: false, id: e.pointerId, group: groupSel ? item.closest(groupSel) || root : root };
  });
  root.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const items = [...down.group.querySelectorAll(itemSel)];
    const i = indexAt(items.map((el) => el.getBoundingClientRect()), e.clientX);
    if (i < 0 || items[i] === down.cur) return;
    down.cur = items[i]; down.moved = true;
    clear(); items[i].classList.add(hoverClass);
    haptic('tap');
    if (onEnter) onEnter(items[i], i);
  });
  const finish = (e) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down;
    clear(); down = null;
    if (e.type === 'pointerup' && d.moved && d.cur !== d.item && onCommit) onCommit(d.cur);
  };
  root.addEventListener('pointerup', finish);
  root.addEventListener('pointercancel', finish);
}
