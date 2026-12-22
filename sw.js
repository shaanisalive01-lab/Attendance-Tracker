// Offline shell + runtime cache for the OCR libraries (downloaded once, then reused).
const VERSION = 'v21';
const ICS = 'attendance-ics'; // the calendar file the app builds on the phone, served from a real URL so iOS offers Add to Calendar
const SHELL = `shell-${VERSION}`;
const RUNTIME = `runtime-${VERSION}`;
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'icons/icon-192.png?v=3', 'icons/icon-512.png?v=3', 'icons/apple-touch-icon.png?v=3', 'icons/logo.svg', 'join.html', 'js/join.js',
  'js/app.js', 'js/sheets.js', 'js/sheet-core.js', 'js/timetable.js', 'js/previous.js', 'js/extras.js', 'js/swap.js', 'js/planner.js', 'js/calendar.js', 'js/widget.js', 'js/paste.js', 'js/report.js', 'js/home.js', 'js/dial.js', 'js/slide.js', 'js/proof.js', 'js/proof-store.js', 'js/proof-sheet.js', 'js/cloud.js', 'js/cloud-sheet.js', 'js/config.js', 'js/theme.js', 'js/ics.js', 'js/gpa.js', 'js/grades-sheet.js', 'js/examparse.js', 'js/exam-reader.js', 'js/calendar-export.js', 'js/haptics.js', 'js/exams.js', 'js/report-tab.js', 'js/profile.js', 'js/vault.js', 'js/lock.js', 'js/profile-sheet.js', 'js/widget-sheet.js', 'widget/AttendanceWidget.js', 'js/ctx.js', 'js/icons.js', 'js/calc.js', 'js/dates.js', 'js/model.js', 'js/store.js', 'js/parse.js', 'js/preprocess.js', 'js/ocr.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => ![SHELL, RUNTIME, ICS].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.endsWith('/calendar.ics')) {
    e.respondWith(caches.open(ICS).then((c) => c.match(url.origin + url.pathname)).then((r) => r || new Response('No calendar file yet. Open the app, go to Schedule and use Apple Calendar or Google Calendar.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })));
    return;
  }
  if (url.origin === location.origin) {
    // network-first so updates arrive, fall back to cache offline
    // always ask the server whether the file changed (no 10-minute browser cache), so updates show on the next open
    e.respondWith(fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(SHELL).then((c) => c.put(req, cp)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((m) => m || caches.match('index.html'))));
  } else if (url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'tessdata.projectnaptha.com') {
    e.respondWith(caches.match(req).then((m) => m || fetch(req).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(RUNTIME).then((c) => c.put(req, cp)); } return r; })));
  }
});
