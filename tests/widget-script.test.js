// Smoke-tests the Scriptable script outside Scriptable using small stand-ins for its API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { widgetSummary } from '../js/widget.js';
import { emptyState, assignSlotIds, logKey } from '../js/model.js';

const require = createRequire(import.meta.url);

class Rec { // records everything added to a widget
  constructor() { this.items = []; }
  addText(s) { const t = { text: s }; this.items.push(t); return t; }
  addStack() { const st = new Rec(); st.layoutHorizontally = () => {}; st.centerAlignContent = () => {}; this.items.push(st); return st; }
  addSpacer() {} setPadding() {}
}
function load() {
  globalThis.Color = class { constructor(h) { this.hex = h; } static dynamic(a, b) { return { light: a, dark: b }; } };
  globalThis.Font = { semiboldSystemFont: (n) => ({ n, w: 600 }), systemFont: (n) => ({ n, w: 400 }) };
  globalThis.Size = class {};
  globalThis.ListWidget = Rec;
  globalThis.config = {};
  delete require.cache[require.resolve('../widget/AttendanceWidget.js')];
  return require('../widget/AttendanceWidget.js');
}
const allText = (r) => r.items.flatMap((i) => (i.items ? allText(i) : [i.text]));

function data() {
  const s = emptyState();
  s.settings.semStart = '2026-08-03'; s.settings.semEnd = '2026-12-31';
  s.subjects = [{ id: 'm', name: 'Maths' }, { id: 'p', name: 'Physics Lab' }];
  s.template = assignSlotIds([
    { subjectId: 'm', day: 1, start: '09:00', end: '10:00', type: 'theory', room: '101' },
    { subjectId: 'p', day: 1, start: '14:00', end: '16:00', type: 'lab', room: 'L2' },
  ]);
  s.opening.m = { attended: 30, held: 40, asOf: null }; s.opening.p = { attended: 20, held: 30, asOf: null };
  return widgetSummary(s, '2026-08-10', new Date(2026, 7, 10, 8, 0), 'https://example.test/app/?view=today');
}

test('pickUpcoming drops finished, cancelled and holiday classes', () => {
  const W = load(); const d = data();
  const at = (h, m) => new Date(2026, 7, 10, h, m);
  assert.deepEqual(W.pickUpcoming(d, at(8, 0)).slice(0, 2).map((c) => c.subject), ['Maths', 'Physics Lab']);
  assert.equal(W.pickUpcoming(d, at(10, 30))[0].subject, 'Physics Lab'); // Maths ended
  assert.equal(W.pickUpcoming(d, at(17, 0))[0].date, '2026-08-17');      // today finished -> next Monday
  d.classes[1].status = 'C';
  assert.equal(W.pickUpcoming(d, at(10, 30))[0].date, '2026-08-17');     // cancelled lab skipped
});

test('lowestSubjects sorts worst first and ignores subjects with no data', () => {
  const W = load(); const d = data();
  d.subjects.push({ name: 'New', attended: 0, held: 0, pct: null, status: 'none' });
  assert.deepEqual(W.lowestSubjects(d).map((s) => s.name), ['Physics Lab', 'Maths']);
});

test('medium widget shows next classes, lowest subjects, target', () => {
  const W = load(); const d = data();
  const w = W.buildHome('medium', d, new Date(2026, 7, 10, 8, 0));
  const t = allText(w).join(' | ');
  assert.match(t, /Next up/); assert.match(t, /Maths/); assert.match(t, /9:00am/); assert.match(t, /Physics Lab/); assert.match(t, /67%/); assert.match(t, /Target 75%/);
  assert.equal(w.url, 'https://example.test/app/?view=today');
});

test('stale data is labelled; lock screen variants render', () => {
  const W = load(); const d = data();
  const later = new Date(2026, 7, 13, 8, 0);
  assert.match(allText(W.buildHome('small', d, later)).join(' '), /Updated 3d ago/);
  assert.match(allText(W.buildLock('accessoryInline', d, new Date(2026, 7, 10, 8, 0))).join(' '), /9:00am Maths/);
  assert.match(allText(W.buildLock('accessoryRectangular', d, new Date(2026, 7, 10, 8, 0))).join(' '), /Lowest: Physics Lab 67%/);
  assert.equal(allText(W.buildLock('accessoryCircular', d, new Date(2026, 7, 10, 8, 0)))[0], '67%');
});

test('missing or invalid data shows a plain instruction, not a crash', () => {
  const W = load();
  assert.match(allText(W.emptyWidget('No data yet.')).join(' '), /No data yet/);
});
