// Builds the small JSON file the Scriptable widget reads. Pure function; no DOM.
import { computeStats, instancesBetween, targetFor } from './model.js';
import { percent, skipAllowance, recovery, statusOf } from './calc.js';
import { addDays } from './dates.js';

export const WIDGET_FILE = 'attendance-widget.json';
export const WIDGET_DAYS = 14;

/** Snapshot of subject totals plus the next 14 days of classes. `now` is injectable for tests. */
export function widgetSummary(state, today, now = new Date(), appUrl = '') {
  const thr = state.settings.threshold;
  const stats = computeStats(state);
  const name = Object.fromEntries(state.subjects.map((s) => [s.id, s.name]));
  return {
    v: 1,
    app: 'attendance-tracker-widget',
    generatedAt: now.toISOString(),
    today,
    threshold: thr,
    appUrl,
    subjects: state.subjects.map((s) => {
      const x = stats[s.id];
      return { name: s.name, attended: x.attended, held: x.held, pct: percent(x.attended, x.held), status: statusOf(x.attended, x.held, targetFor(state, s.id)), skip: skipAllowance(x.attended, x.held, targetFor(state, s.id)), recover: recovery(x.attended, x.held, targetFor(state, s.id)) };
    }),
    classes: instancesBetween(state, today, addDays(today, WIDGET_DAYS - 1)).map((i) => ({
      date: i.date, start: i.start, end: i.end, subject: name[i.subjectId] ?? '', room: i.room, type: i.type, status: i.status,
    })),
  };
}
