// Pure attendance maths. All comparisons use integer arithmetic (no float drift).
// threshold is a whole percentage such as 65, 75 or 85.

export const AMBER_BAND = 5; // percentage points above the threshold

export function percent(attended, held) {
  return held > 0 ? (attended * 100) / held : null;
}

/** skip-allowance = floor(attended*100/threshold - held), never below 0. held=0 -> 0. */
export function skipAllowance(attended, held, threshold) {
  if (held <= 0) return 0;
  const v = Math.floor((attended * 100 - threshold * held) / threshold);
  return Math.max(0, v);
}

/** recovery = ceil((threshold*held - 100*attended)/(100-threshold)); 0 if already at/above. held=0 -> 0. */
export function recovery(attended, held, threshold) {
  if (held <= 0 || attended * 100 >= threshold * held) return 0;
  return Math.ceil((threshold * held - 100 * attended) / (100 - threshold));
}

/** 'none' (nothing held) | 'red' (below) | 'amber' (threshold..threshold+5) | 'green' (>= threshold+5) */
export function statusOf(attended, held, threshold) {
  if (held <= 0) return 'none';
  if (attended * 100 < threshold * held) return 'red';
  if (attended * 100 < (threshold + AMBER_BAND) * held) return 'amber';
  return 'green';
}

/** Percentage if the next k classes are missed (held grows by k, attended unchanged). */
export function projectMiss(attended, held, k) {
  const now = percent(attended, held);
  const next = percent(attended, held + k);
  return { pct: next, delta: now === null || next === null ? null : next - now };
}

/** Percentage if the next k classes are attended. */
export function projectAttend(attended, held, k = 1) {
  const now = percent(attended, held);
  const next = percent(attended + k, held + k);
  return { pct: next, delta: now === null || next === null ? null : next - now };
}

/**
 * End-of-semester projection: `remaining` classes are left, the student misses `k`
 * of them and attends all the rest. k is clamped to [0, remaining].
 */
export function projectSemesterEnd(attended, held, remaining, k) {
  const kk = Math.max(0, Math.min(k, remaining));
  const finalHeld = held + remaining;
  const finalAtt = attended + remaining - kk;
  const now = percent(attended, held);
  const next = percent(finalAtt, finalHeld);
  return { pct: next, delta: now === null || next === null ? null : next - now, clamped: kk !== k, missed: kk };
}

/** Largest number of classes that could ever be missed this semester and still end >= threshold. */
export function semesterSkipBudget(attended, held, remaining, threshold) {
  const total = held + remaining;
  if (total <= 0) return 0;
  // need (attended + remaining - k)*100 >= threshold*total
  const k = Math.floor(((attended + remaining) * 100 - threshold * total) / 100);
  return Math.max(0, Math.min(remaining, k));
}

/** Does attended/held meet a minimum percentage? (integer maths; false when nothing held) */
export function meets(attended, held, minPercent) {
  return held > 0 && attended * 100 >= minPercent * held;
}
