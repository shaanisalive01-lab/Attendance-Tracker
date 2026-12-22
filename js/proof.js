// Attendance proof: what the student recorded about one class, sealed with a SHA-256 hash so later edits show.
const enc = new TextEncoder();

export async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const proofKey = (date, slotId) => `${date}|${slotId}`;

const canonical = (p) => JSON.stringify([p.date, p.slotId, p.subject, p.start, p.end, p.takenAt,
  p.geo ? [p.geo.lat, p.geo.lon, p.geo.accuracy] : null, p.note || '', p.photoHash || '']);

export async function buildProof(base, photoBytes) {
  const proof = { ...base, hasPhoto: !!photoBytes, photoHash: photoBytes ? await sha256Hex(photoBytes) : '' };
  return { ...proof, hash: await sha256Hex(enc.encode(canonical(proof))) };
}

export async function verifyProof(proof, photoBytes) {
  const photoHash = photoBytes ? await sha256Hex(photoBytes) : '';
  return photoHash === proof.photoHash && (await sha256Hex(enc.encode(canonical(proof)))) === proof.hash;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const when = (iso) => new Date(iso).toLocaleString();

/** A self-contained page the student can show or send. */
export function proofReportHtml(p, { photoDataUrl = '', name = '', serverTime = null } = {}) {
  const rows = [
    name && ['Student', name], ['Subject', p.subject], ['Class', `${p.date}, ${p.start} to ${p.end}`], ['Recorded (phone clock)', when(p.takenAt)],
    ['Server timestamp', serverTime ? when(serverTime) : 'None. Only the phone clock was used'],
    p.geo && ['Location', `${p.geo.lat.toFixed(5)}, ${p.geo.lon.toFixed(5)} (about ${Math.round(p.geo.accuracy)} m)`],
    p.note && ['Note', p.note], ['Record fingerprint (SHA-256)', p.hash],
  ].filter(Boolean);
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Attendance record ${esc(p.date)}</title>
<style>body{font:15px/1.45 system-ui,sans-serif;max-width:620px;margin:24px auto;padding:0 16px;color:#111}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #ddd;padding:7px 4px;vertical-align:top;word-break:break-word}td:first-child{color:#555;width:38%}img{max-width:100%;border-radius:8px;margin:14px 0}p.n{color:#555;font-size:13px}</style>
<h1>Attendance record</h1><table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
${photoDataUrl.startsWith('data:image/') ? `<img alt="Photo taken for this record" src="${esc(photoDataUrl)}">` : '<p>No photo was attached.</p>'}
<p class="n">This was recorded by the student in a personal app. It is supporting evidence, not an official college record.</p>`;
}
