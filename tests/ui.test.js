import test from 'node:test';
import assert from 'node:assert/strict';
import { unmarkedOver } from '../js/model.js';

const cls = (slotId, start, end, extra = {}) => ({ slotId, date: '2026-12-11', start, end, status: null, ...extra });

test('unmarkedOver returns only finished, unmarked, real classes', () => {
  const list = [
    cls('done', '09:00', '09:55'),
    cls('marked', '09:55', '10:50', { status: 'A' }),
    cls('free', '11:00', '11:55', { free: true }),
    cls('running', '12:00', '13:00'),
    cls('later', '14:00', '15:00'),
  ];

  const result = unmarkedOver(list, '2026-12-11', '12:30');

  assert.deepEqual(result.map((i) => i.slotId), ['done']);
});

test('unmarkedOver treats every class on a past day as finished and none on a future day', () => {
  const list = [cls('a', '14:00', '15:00')];

  assert.equal(unmarkedOver(list, '2026-12-12', '08:00').length, 1);
  assert.equal(unmarkedOver(list, '2026-12-10', '23:00').length, 0);
});
