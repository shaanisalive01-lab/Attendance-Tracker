// Menu > Grades: SGPA for each semester and a CGPA across the ones you save.
import { ctx, esc } from './ctx.js';
import { showSheet, errorBox, focusErrors } from './sheet-core.js';
import { GRADES, sgpa, cgpa, totalCredits, percentFromCgpa } from './gpa.js';
import { newId } from './model.js';

let draft = null, backTo = null;
const f2 = (n) => (n === null ? '–' : n.toFixed(2));
const gradeLabel = (gp) => GRADES.find(([, v]) => v === gp)?.[0] ?? '';

export function openGrades(back = null) { backTo = back; draft = null; list(); }

function list() {
  const sems = ctx.store.state.grades || [];
  const c = cgpa(sems);
  showSheet({
    title: 'Grades', back: backTo,
    html: `${sems.length ? `<div class="cluster green"><div class="lbl">CGPA</div><b class="num">${f2(c)}</b>
        <p class="cap">${totalCredits(sems.flatMap((s) => s.rows))} credits · about ${c === null ? '–' : percentFromCgpa(c).toFixed(1)}%</p></div>
      <p class="hint">Percentage uses (CGPA − 0.75) × 10. Check your college's own rule.</p>` : '<div class="card empty"><p>No semesters yet. Add one to see its SGPA, and your CGPA across semesters.</p></div>'}
      ${sems.map((s) => `<button type="button" class="list-btn" data-sact="edit" data-id="${esc(s.id)}"><span class="lead">🎓</span><span><strong>${esc(s.name)}</strong><small>SGPA ${f2(sgpa(s.rows))} · ${totalCredits(s.rows)} credits</small></span><span class="chev">›</span></button>`).join('')}
      <div class="actions"><button type="button" class="primary" data-sact="add">Add a semester</button></div>`,
    acts: {
      add: () => { draft = { id: newId(), name: `Semester ${(ctx.store.state.grades || []).length + 1}`, rows: [], isNew: true }; editor(); },
      edit: (el) => { const s = ctx.store.state.grades.find((x) => x.id === el.dataset.id); draft = { ...JSON.parse(JSON.stringify(s)), isNew: false }; editor(); },
    },
  });
}

function rowHtml(r, i) {
  return `<div class="card"><div class="field"><label for="g-s-${i}">Subject</label><input id="g-s-${i}" data-sin="r:${i}:subject" value="${esc(r.subject)}" autocomplete="off"></div>
    <div class="grid2"><div class="field"><label for="g-c-${i}">Credits</label><input id="g-c-${i}" inputmode="decimal" data-sin="r:${i}:credits" value="${r.credits || ''}"></div>
      <div class="field"><label for="g-g-${i}">Grade</label><select id="g-g-${i}" data-sin="r:${i}:gp"><option value="">Choose</option>${GRADES.map(([g, v]) => `<option value="${v}" ${r.gp === v ? 'selected' : ''}>${g} (${v})</option>`).join('')}</select></div></div>
    <button type="button" class="danger" data-sact="del" data-i="${i}" aria-label="Delete ${esc(r.subject || 'this subject')}">Delete</button></div>`;
}

function editor(errors = []) {
  const live = sgpa(draft.rows.filter((r) => r.gp !== '' && r.gp !== null));
  showSheet({
    title: draft.isNew ? 'New semester' : 'Edit semester', back: list,
    html: `${errorBox(errors)}<div class="card"><div class="field"><label for="g-name">Name</label><input id="g-name" data-sin="name" value="${esc(draft.name)}" maxlength="40"></div>
      <p class="pct" id="g-sgpa" aria-live="polite">SGPA ${f2(live)}</p></div>
      ${draft.rows.map(rowHtml).join('')}
      <div class="actions"><button type="button" data-sact="addrow">Add a subject</button>${ctx.store.state.subjects.length ? '<button type="button" data-sact="fill">Fill from my subjects</button>' : ''}</div>
      <div class="actions"><button type="button" class="primary" data-sact="save">Save semester</button>${draft.isNew ? '' : '<button type="button" class="danger" data-sact="remove">Delete semester</button>'}</div>`,
    acts: {
      addrow: () => { draft.rows.push({ subject: '', credits: '', gp: '' }); editor(); },
      fill: () => { for (const s of ctx.store.state.subjects) if (!draft.rows.some((r) => r.subject === s.name)) draft.rows.push({ subject: s.name, credits: '', gp: '' }); editor(); },
      del: (el) => { draft.rows.splice(Number(el.dataset.i), 1); editor(); },
      save: () => {
        const errs = [];
        if (!draft.rows.length) errs.push('Add at least one subject.');
        const rows = draft.rows.map((r, i) => {
          const credits = Number(String(r.credits).replace(',', '.')), gp = r.gp === '' ? NaN : Number(r.gp);
          if (!r.subject.trim() || !(credits > 0 && credits <= 30) || !Number.isInteger(gp)) errs.push(`Subject ${i + 1}: add a name, credits from 0.5 to 30 and a grade.`);
          return { subject: r.subject.trim().slice(0, 60), credits, gp };
        });
        if (errs.length) { editor(errs.slice(0, 6)); return focusErrors(); }
        const sem = { id: draft.id, name: (draft.name.trim() || 'Semester').slice(0, 40), rows };
        ctx.store.commit('Semester grades saved', (d) => { d.grades = d.grades || []; const k = d.grades.findIndex((x) => x.id === sem.id); if (k >= 0) d.grades[k] = sem; else d.grades.push(sem); });
        draft = null; list();
      },
      remove: () => { if (!confirm(`Delete ${draft.name}?`)) return; const id = draft.id; ctx.store.commit('Semester deleted', (d) => { d.grades = d.grades.filter((x) => x.id !== id); }); draft = null; list(); },
    },
    inputs: {
      name: (el) => { draft.name = el.value; },
      r: (el) => {
        const [, i, field] = el.dataset.sin.split(':');
        draft.rows[Number(i)][field] = field === 'gp' ? (el.value === '' ? '' : Number(el.value)) : el.value;
        const live2 = sgpa(draft.rows.map((r) => ({ credits: Number(String(r.credits).replace(',', '.')), gp: r.gp })).filter((r) => r.gp !== ''));
        const out = document.getElementById('g-sgpa'); if (out) out.textContent = `SGPA ${f2(live2)}`;
      },
    },
  });
}
