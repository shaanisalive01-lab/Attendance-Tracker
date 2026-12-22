// Record that you were in a class: photo, time and (if you allow it) place. View and share it later.
import { ctx, esc } from './ctx.js';
import { showSheet, errorBox, focusErrors } from './sheet-core.js';
import { formatDay, fmtTime } from './dates.js';
import { buildProof, verifyProof, proofKey, proofReportHtml } from './proof.js';
import { getProof, allProofs, saveProof, deleteProof } from './proof-store.js';
import { cloud } from './cloud-sheet.js';

const stampText = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Shrinks the photo so it stays quick to save and share. */
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('That photo could not be read.'))), 'image/jpeg', 0.8));
}
const bytesOf = async (blob) => (blob ? new Uint8Array(await blob.arrayBuffer()) : null);
const locate = () => new Promise((ok) => {
  if (!navigator.geolocation) return ok(null);
  navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }), () => ok(null), { enableHighAccuracy: true, timeout: 10000 });
});

async function stamp(rec) {
  try {
    const p = rec.proof;
    rec = { ...rec, serverTime: await cloud.stampProof(p) };
    await saveProof(rec);
  } catch (e) { ctx.toast(`Saved on this phone. Server stamp failed: ${e.message}`); }
  return rec;
}

export async function openProof(cls) {
  const rec = await getProof(proofKey(cls.date, cls.slotId));
  return rec ? view(rec) : capture(cls);
}

function capture(cls, errors = []) {
  let file = null, note = '', where = false, busy = false;
  showSheet({
    title: 'Add proof', back: null,
    html: `${errorBox(errors)}<div class="card"><h3>${esc(cls.subject)}</h3><p class="hint" style="margin-top:0">${esc(formatDay(cls.date))}, ${fmtTime(cls.start)} to ${fmtTime(cls.end)}</p>
      <div class="field"><label for="pfPhoto">Photo taken in class (the board, your notes, the room)</label><input id="pfPhoto" type="file" accept="image/*" capture="environment" data-sin="photo"></div>
      <div class="field"><label for="pfNote">Note, for example who sat next to you</label><input id="pfNote" data-sin="note" maxlength="200" autocomplete="off"></div>
      <label class="checkrow"><input type="checkbox" data-sin="where"><span>Add my location</span></label>
      <div class="actions"><button type="button" class="primary" data-sact="save">Save proof</button></div></div>
    <p class="assume"><span>Take it during class, and do not photograph people who have not agreed. This supports your side; it is not an official record.</span></p>`,
    inputs: {
      photo: (el) => { file = el.files?.[0] || null; },
      note: (el) => { note = el.value.trim(); },
      where: (el) => { where = el.checked; },
    },
    acts: {
      save: async () => {
        if (busy) return;
        if (!file && !note) { capture(cls, ['Add a photo or a note first.']); return focusErrors(); }
        busy = true;
        try {
          ctx.toast(where ? 'Getting your location…' : 'Saving…');
          const geo = where ? await locate() : null;
          if (where && !geo) ctx.toast('Location was not available, saving without it');
          const photo = file ? await shrink(file) : null;
          const proof = await buildProof({ ...cls, takenAt: new Date().toISOString(), geo, note }, await bytesOf(photo));
          let rec = { key: proofKey(cls.date, cls.slotId), proof, photo, serverTime: null };
          await saveProof(rec);
          if (cloud.configured && cloud.user()) rec = await stamp(rec);
          ctx.render();
          view(rec);
        } catch (e) { busy = false; capture(cls, [e.message || 'Could not save the proof.']); focusErrors(); }
      },
    },
  });
}

async function view(rec, back = null) {
  const p = rec.proof;
  const intact = await verifyProof(p, await bytesOf(rec.photo));
  const url = rec.photo ? URL.createObjectURL(rec.photo) : '';
  showSheet({
    title: 'Proof', back,
    html: `<div class="card"><h3>${esc(p.subject)}</h3><p class="hint" style="margin-top:0">${esc(formatDay(p.date))}, ${fmtTime(p.start)} to ${fmtTime(p.end)}</p>
      ${url ? `<img src="${url}" alt="Photo saved for this class" style="width:100%;border-radius:12px">` : ''}
      <dl class="kv"><dt>Recorded</dt><dd>${esc(stampText(p.takenAt))}</dd><dt>Server stamp</dt><dd>${rec.serverTime ? esc(stampText(rec.serverTime)) : 'None'}</dd>
      <dt>Location</dt><dd>${p.geo ? `${p.geo.lat.toFixed(4)}, ${p.geo.lon.toFixed(4)}` : 'Not added'}</dd>${p.note ? `<dt>Note</dt><dd>${esc(p.note)}</dd>` : ''}
      <dt>Unchanged since saving</dt><dd>${intact ? 'Yes' : 'No, the data was altered'}</dd></dl>
      <div class="actions"><button type="button" class="primary" data-sact="share">Share report</button>
      ${!rec.serverTime && cloud.configured && cloud.user() ? '<button type="button" data-sact="stamp">Get server stamp</button>' : ''}
      <button type="button" class="danger" data-sact="del">Delete</button></div></div>`,
    acts: {
      share: () => share(rec),
      stamp: async () => view(await stamp(rec), back),
      del: async () => { if (!confirm('Delete this proof and its photo?')) return; await deleteProof(rec.key); ctx.render(); back ? back() : ctx.closeSheet(); },
    },
  });
}

async function share(rec) {
  const photoDataUrl = rec.photo ? await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(rec.photo); }) : '';
  const html = proofReportHtml(rec.proof, { photoDataUrl, name: ctx.profile?.name || '', serverTime: rec.serverTime });
  const file = new File([html], `attendance-record-${rec.proof.date}.html`, { type: 'text/html' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: file.name }); return; }
  } catch (e) { if (e?.name === 'AbortError') return; }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  ctx.toast('Report saved');
}

export async function openProofList(back = null) {
  const list = (await allProofs()).sort((a, b) => b.key.localeCompare(a.key));
  showSheet({
    title: 'Proofs', back,
    html: list.length ? list.map((r) => `<button type="button" class="list-btn" data-sact="open" data-key="${esc(r.key)}"><span class="lead">${r.photo ? '📸' : '📝'}</span><span><strong>${esc(r.proof.subject)}</strong><small>${esc(formatDay(r.proof.date))}, ${fmtTime(r.proof.start)}${r.serverTime ? ', server stamped' : ''}</small></span><span class="chev">›</span></button>`).join('')
      : '<div class="card empty"><p>No proofs yet. On the Today tab, tap Proof under a class.</p></div>',
    acts: { open: (el) => view(list.find((r) => r.key === el.dataset.key), () => openProofList(back)) },
  });
}
