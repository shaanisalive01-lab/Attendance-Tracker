// SGPA and CGPA on the common 10-point scale. Colleges differ, so the grade table here is a starting point:
// each subject's grade is chosen by hand and can be changed to match your own scheme.
export const GRADES = [['O', 10], ['A+', 9], ['A', 8], ['B+', 7], ['B', 6], ['C', 5], ['P', 4], ['F', 0]];

/** Marks out of 100 to a grade point: 90+ is 10, then 80, 70, 60, 55, 50, 40, and below 40 is 0. */
export function gradePointFromMarks(marks) {
  const bands = [[90, 10], [80, 9], [70, 8], [60, 7], [55, 6], [50, 5], [40, 4]];
  return (bands.find(([min]) => marks >= min) || [0, 0])[1];
}

export const totalCredits = (rows) => rows.reduce((s, r) => s + (Number(r.credits) > 0 ? Number(r.credits) : 0), 0);

/** Credit-weighted average of grade points, or null when there are no credits. */
export function sgpa(rows) {
  const credits = totalCredits(rows);
  return credits ? rows.reduce((s, r) => s + (Number(r.credits) > 0 ? Number(r.credits) * r.gp : 0), 0) / credits : null;
}

/** Every subject of every semester, weighted by its credits. */
export const cgpa = (semesters) => sgpa(semesters.flatMap((s) => s.rows));

/** The usual conversion of CGPA to a percentage: (CGPA - 0.75) x 10. */
export const percentFromCgpa = (c) => Math.max(0, (c - 0.75) * 10);
