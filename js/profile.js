// Personal profile (name, roll/USN, college). Validated and normalised before it is stored or exported.
const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u;
const ROLL_RE = /^[A-Z0-9-]{4,20}$/;
const COLLEGE_RE = /^[^<>\u0000-\u001f]{0,80}$/u;

export const emptyProfile = () => ({ name: '', roll: '', college: '' });

/** Returns {ok, errors[], value}. value is the cleaned profile (never the raw input). */
export function validateProfile(input) {
  const errors = [];
  const src = input && typeof input === 'object' ? input : {};
  const str = (v) => (typeof v === 'string' ? v : '');
  const name = str(src.name).normalize('NFC').replace(/\s+/g, ' ').trim();
  const roll = str(src.roll).replace(/\s+/g, '').toUpperCase();
  const college = str(src.college).normalize('NFC').replace(/\s+/g, ' ').trim();
  if (name && (name.length > 60 || !NAME_RE.test(name))) errors.push('Name: use letters, spaces, dots, hyphens or apostrophes (up to 60 characters).');
  if (roll && !ROLL_RE.test(roll)) errors.push('Roll number: use 4 to 20 letters, digits or hyphens, for example 1KS21CS001.');
  if (!COLLEGE_RE.test(college)) errors.push('College: up to 80 characters, without < or >.');
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors: [], value: { name, roll, college } };
}

export const hasProfile = (p) => !!(p && (p.name || p.roll || p.college));
