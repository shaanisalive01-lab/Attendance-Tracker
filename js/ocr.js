// On-device OCR. The image never leaves the phone; only the OCR engine and English language data
// are downloaded (once) from a CDN and then cached by the service worker.
import { preprocessImage } from './preprocess.js';

const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const PDF_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const PDF_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';

const loaded = new Map();
function loadScript(url) {
  if (!loaded.has(url)) {
    loaded.set(url, new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = url; s.onload = res; s.crossOrigin = 'anonymous';
      s.onerror = () => { loaded.delete(url); rej(new Error('Could not download the OCR engine. Check your internet connection (needed once), or enter the timetable manually.')); };
      document.head.appendChild(s);
    }));
  }
  return loaded.get(url);
}

function loadImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file could not be read as an image.')); };
    img.src = url;
  });
}

/** PDF page 1 -> { words|null, canvas }. Uses the PDF's own text layer when it has one. */
async function readPdf(file, onProgress) {
  onProgress('Loading PDF reader…', 0.05);
  await loadScript(PDF_URL);
  const lib = window.pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
  const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  const page = await pdf.getPage(1);
  const vp = page.getViewport({ scale: 2.5 });
  const tc = await page.getTextContent();
  const words = [];
  for (const it of tc.items) {
    if (!it.str.trim()) continue;
    const [a, , , d, e, f] = it.transform;
    const x = e * 2.5, h = Math.abs(d) * 2.5, yTop = vp.height - f * 2.5 - h;
    const toks = it.str.trim().split(/\s+/);
    const wTotal = it.width * 2.5, per = wTotal / toks.length;
    toks.forEach((t, i) => words.push({ text: t, x0: x + i * per, x1: x + (i + 1) * per, y0: yTop, y1: yTop + h, conf: 100 }));
  }
  if (words.length >= 15) return { words, canvas: null };
  const canvas = document.createElement('canvas');
  canvas.width = vp.width; canvas.height = vp.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  return { words: null, canvas };
}

/** @returns {Promise<{words:Array, skew:number, source:'pdf-text'|'ocr'}>} */
export async function recognizeTimetable(file, onProgress = () => {}) {
  let canvasSource;
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdf = await readPdf(file, onProgress);
    if (pdf.words) return { words: pdf.words, skew: 0, source: 'pdf-text' };
    canvasSource = pdf.canvas;
  } else {
    canvasSource = await loadImage(file);
  }
  onProgress('Cleaning up the image…', 0.1);
  const { canvas, skew } = preprocessImage(canvasSource);
  onProgress('Loading OCR engine (first time only)…', 0.15);
  await loadScript(TESS_URL);
  const worker = await window.Tesseract.createWorker('eng', 1, {
    logger: (m) => { if (m.status === 'recognizing text') onProgress('Reading text…', 0.3 + 0.7 * m.progress); },
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(canvas);
    const words = (data.words || []).map((w) => ({ text: w.text, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1, conf: w.confidence }));
    return { words, skew, source: 'ocr' };
  } finally {
    await worker.terminate();
  }
}

/**
 * Words from every page of a PDF (pages stacked top to bottom), or OCR words from an image or a scanned PDF's last page.
 * Used for attendance reports, whose summary is usually on the last page.
 * @returns {Promise<{words:Array, source:'pdf-text'|'ocr', pages:number}>}
 */
export async function readDocumentWords(file, onProgress = () => {}) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!isPdf) {
    const r = await recognizeTimetable(file, onProgress);
    return { words: r.words, source: 'ocr', pages: 1 };
  }
  onProgress('Loading PDF reader…', 0.05);
  await loadScript(PDF_URL);
  const lib = window.pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
  const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  const words = [];
  let offset = 0, last = null;
  for (let n = 1; n <= pdf.numPages; n++) {
    onProgress(`Reading page ${n} of ${pdf.numPages}…`, 0.1 + (0.8 * n) / pdf.numPages);
    const page = await pdf.getPage(n);
    const vp = page.getViewport({ scale: 2 });
    const tc = await page.getTextContent();
    for (const it of tc.items) {
      if (!it.str.trim()) continue;
      const [, , , d, e, f] = it.transform;
      const x = e * 2, h = Math.abs(d) * 2, yTop = offset + vp.height - f * 2 - h;
      const toks = it.str.trim().split(/\s+/), per = (it.width * 2) / toks.length;
      toks.forEach((t, i) => words.push({ text: t, x0: x + i * per, x1: x + (i + 1) * per, y0: yTop, y1: yTop + h, conf: 100 }));
    }
    offset += vp.height + 40;
    last = page;
  }
  if (words.length >= 15) return { words, source: 'pdf-text', pages: pdf.numPages };
  // scanned PDF: OCR the last page (where summaries usually are)
  const vp = last.getViewport({ scale: 2.5 });
  const canvas = document.createElement('canvas');
  canvas.width = vp.width; canvas.height = vp.height;
  await last.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const r = await recognizeTimetable(new File([blob], 'page.png', { type: 'image/png' }), onProgress);
  return { words: r.words, source: 'ocr', pages: pdf.numPages };
}
