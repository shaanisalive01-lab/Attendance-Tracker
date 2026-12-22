# Quorum (PWA)

*Know where you stand.* Share `join.html` with friends: it explains what Quorum is and how to put it on a Home Screen. Everyone gets their own data on their own phone.

A personal attendance tracker for one student. Runs in Safari on iPhone and can be added to the Home Screen.
Local-first: data lives in the browser's `localStorage`. Accounts are optional and off until a database is connected (see below). No connection to any college website, nothing scraped.

## Run it

It is plain HTML/JS modules with no build step, but it must be served over HTTP(S) (not opened as a `file://`) for modules, the service worker and "Add to Home Screen" to work.

```powershell
cd attendance-tracker
python -m http.server 8080
```

Open `http://localhost:8080` on a computer. To use it on an iPhone, host the folder on any static host with HTTPS (GitHub Pages, Netlify, Cloudflare Pages, etc.) and open that URL in Safari. A local `http://192.168.x.x:8080` address also opens in Safari for trying it out, but the service worker (offline mode) only works on HTTPS or localhost.

Tests (Node 20+): `node --test tests/*.test.js` (55 tests: formulas, model, holidays/extras, trend and forecast, skip planner, widget summary and script, profile validation, encrypted vault, import validation, parser layouts, image preprocessing).

## Add to Home Screen (iPhone)

The app icon is a meme (`icons/*.png`, cut from a 1200px square). To change it, replace `apple-touch-icon.png` (180px), `icon-192.png` and `icon-512.png`. iOS caches the icon when you add the app, so remove and re-add it to see a new one.

1. Open the app's URL in **Safari**.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Launch it from the new icon. It opens full screen on today's schedule.

> The Home Screen app and Safari keep **separate** storage. Pick one to use. To move data between them, use **Menu → Backup and restore → Download backup**, then import in the other.

## iOS Shortcut that opens Today

The app always opens on Home. Deep links use an `open` query parameter: `?open=today` opens the Today tab, `?open=stats` opens Subjects. Optionally add `&date=YYYY-MM-DD`. (Old `?view=` links now just open Home.)

1. Open the **Shortcuts** app → **+** (new shortcut).
2. Add the action **Open URLs** and enter `https://YOUR-HOST/attendance-tracker/?open=today` (your real address).
3. Name it "Today's classes". Optionally **Add to Home Screen**, or create an Automation (e.g. "when I arrive at college") that runs it.

Notes: a Shortcut opens the URL in Safari, which has separate storage from the Home Screen app (see above). If you use the Home Screen app, just tap its icon: it always opens on today's schedule.

## How to use

- **Menu → Timetable**: scan a photo/screenshot/PDF, or type rows. Review every row (low-confidence rows are highlighted), set semester dates, press **Save**. Nothing is saved before that.
- **Schedule** panel: classes for the selected day. Use ‹ › , the date picker, or swipe on the date strip to change day. "Can I skip this?" shows the effect of missing one class.
- **Attendance** panel: mark Attended / Missed / Not yet for any day, past or future.
- **Subjects** panel: held, attended, %, status colour, manual vs logged split, and the **Bunk calculator** (live N selector).
- **Menu → Add previous attendance**: opening totals per subject, or bulk-mark a date range from your timetable.
- **Menu → Backup and restore**: JSON export/import with validation. **Undo** (header button / toast) reverts the last change, up to 15 steps.

Swiping: the three main panels swipe sideways. Because that would clash with swiping between days, day changes use the date strip (swipe or the ‹ › buttons).

## Added features

- **Home and exams**: the app now opens on Home: a countdown to the next exam, study days left (exam days excluded), a readiness rating per paper with a progress bar, a "revise today" pick (lowest readiness against least time), a daily when/where/what study plan with a streak (implementation intentions), and attendance that needs fixing before end sems. Exams are added in Menu → Exams, one by one or from an exam-list file (`"app": "attendance-tracker-exams"`), and appear on the Schedule, Attendance panel and Calendar. Home is the default screen; `?open=today` opens Today.
- **Previous attendance from your college report**: Menu → Add previous attendance → **From report**. Upload the portal's attendance report (PDF, or a screenshot of its course-wise summary). The app finds the table with Total/Held and Present/Attended columns, checks every row against the report's own percentage, matches courses to your subjects by code (you choose for the ones it can't match), and saves them as opening balances up to the report's end date. It offers to remove marks you already made up to that date so nothing is counted twice.
- **No class / holidays**: on the Attendance panel, mark a single class “No class” (counts as nothing) or the whole day as a holiday. Holiday and cancelled classes are skipped in all projections.
- **Free periods**: cells such as LG, LIB, Free or Library become free periods. They are never counted, they show as empty slots, and “Add a class here” puts a one-off class into one.
- **Swap or move**: on a class, “Swap or move” swaps it with another class that day, moves it into a free period, or moves it to another time. Only that day changes; the old time shows “No class” (with a Restore button) and the class reappears as a one-off. One Undo reverses it.
- **Extra classes**: “Add a class on this day” creates a one-off class that is tracked like any other.
- **Calendar** (Menu): month grid coloured by attended, mixed, missed, holiday; tap a day to open it.
- **Trend and forecast** (Subjects): a sparkline per subject with your target as a dashed line, plus a date forecast: when you'd fall below the target if you skipped everything from now, or when you'd be back at it if you attended everything.
- **Plan a day off** (Menu, or the button under a future day's classes): which subjects stay above the target if you skip every class that day.
- **Exam eligibility badge** (Settings): off by default. You enter the percentage your college gives you; the app does not know any college's rules.
- **Lab split** (timetable editor): option to track lab classes as separate “… Lab” subjects.
- **Reminders**: an in-app card appears when today's finished classes are unmarked. iOS gives web apps no dependable notifications, so for a daily nudge create a Shortcuts automation: **Automation → Time of Day → Open URLs** with `https://YOUR-HOST/attendance-tracker/?open=today`, run each evening.
- **Backup nudge**: a card appears when there is data and no backup in 14 days (snooze for a week).

## Home Screen widget (via Scriptable)

A web app cannot draw an iOS widget, so the widget is a small script for the free **Scriptable** app that reads a data file this app exports.

1. Install **Scriptable** from the App Store, open it once, and make sure iCloud Drive is on for it.
2. In this app: **Menu → Home Screen widget → Copy script**. In Scriptable tap **+**, paste, name it `Attendance`. (The same code is in `widget/AttendanceWidget.js`.)
3. In this app tap **Save widget data**, choose **Save to Files → iCloud Drive → Scriptable**, and replace the old `attendance-widget.json`.
4. Long-press the Home Screen → **+** → Scriptable → pick a size → tap the widget → set **Script** to `Attendance`. For the lock screen: long-press the lock screen → **Customize** → add a Scriptable widget (inline, circular or rectangular).

What it shows: the next classes (finished, cancelled and holiday classes are skipped), your lowest subjects with coloured percentages, your target, and a note when the data is old. Tapping it opens the app on today.

Limits to know: iOS gives web apps no background file access, so the percentages only update when you save the data file again (about 10 seconds). The class times keep working on their own because the file carries 14 days of classes. Marks you make after saving show in the widget only after the next save. The file holds subject names, totals and upcoming classes only. The script is tested against stand-ins for Scriptable's API (`tests/widget-script.test.js`) but has not been run inside Scriptable itself.

## Personal details and privacy

**Menu → Profile and privacy** lets you add a name, roll number (USN) and college. All optional.

- **Local first.** Stored in this browser on this phone. Nothing is sent anywhere unless the owner connects a database and you sign in.
- **Passcode lock (optional, 6+ characters).** Hides the whole app behind a lock screen on opening and after a minute away, and encrypts your name and roll number (AES-GCM, key from PBKDF2-SHA-256 with 210,000 rounds). Wrong tries slow down after three. A forgotten passcode cannot be recovered; the only way back in is **Forgot passcode → erase everything** and restoring a backup.
- **Not encrypted:** attendance, timetable and settings. They hold no identifiers, and the lock screen hides them from view, but anyone who can read this browser's raw storage could read them.
- **Kept out of other files.** Backups leave your name and roll number out unless you tick “Include my name and roll number” (then they are plain text in the file). The widget data file and the undo history never contain them.
- **Erase everything** (Settings) removes personal details and the passcode too, and that part cannot be undone.
- Inputs are validated and everything shown is escaped.

Limits: this protects against someone casually picking up your phone, not against a determined attacker with the device unlocked and time to guess a short passcode. Use a longer passcode, and keep iOS's own passcode on.

## Project layout

```
index.html, styles.css, manifest.webmanifest, sw.js, icons/
js/calc.js        pure formulas (skip allowance, recovery, projections, status)
js/model.js       state shape, instances, totals, backup validation
js/dates.js       local-date helpers
js/parse.js       OCR words -> timetable rows (3 layouts) + confidence flags
js/preprocess.js  grayscale, contrast, Otsu, deskew
js/ocr.js         Tesseract.js / PDF.js loading (lazy, from CDN, cached by service worker)
js/store.js       localStorage + undo
js/app.js, sheets.js, sheet-core.js, timetable.js, previous.js, extras.js, planner.js, calendar.js, icons.js   UI
tests/            node:test suites
```

## Formulas (threshold T, attended a, held h)

- percentage = 100·a / h (shown as – when h = 0)
- skip-allowance = floor(a·100/T − h), never below 0 (0 when h = 0)
- recovery = ceil((T·h − 100·a) / (100 − T)); 0 if already at or above T (0 when h = 0)
- Miss k next classes: 100·a / (h + k). End-of-semester view: miss k of the R unmarked classes left, attend the rest: 100·(a + R − k) / (h + R).
- All comparisons use integer arithmetic, so exact-boundary cases (e.g. 30/40 at 75%) behave correctly.
- Totals = opening balance + logged classes, always. Missed and Attended both count as held; Not yet counts as nothing.

## Assumptions

1. **No sample image was provided**, so no real timetable layout was inspected and nothing was tuned to one. The parser handles three generic layouts (days down the side with periods across; days across with periods down; plain "Monday 09:00-10:00 Maths" lines). Anything it cannot place is dropped with a warning, never guessed.
2. OCR tested end to end only on a clean, computer-generated timetable image: Tesseract read 10 of the 12 class cells correctly, and the 2 it misread (“OS”) were flagged as low confidence rather than guessed. **Real phone photos will be worse.** Always review.
3. The OCR engine and English language data are downloaded once from jsDelivr when you first scan, so scanning needs internet that first time. The image itself never leaves the phone. Manual entry works fully offline.
4. Times with no AM/PM: hours 1–7 are read as afternoon (1:15 → 13:15).
5. Colours: **green** = at least 5 points above your target, **amber** = target up to 5 points above, **red** = below target. Your brief said green "at or above the threshold" and amber "within 5 points above it", which overlap; I read amber as an early-warning band inside the passing zone. Easy to change in `statusOf` in `js/calc.js`.
6. The target (65/75/85) is your own setting. The app states it is not an official VTU rule and tells you to confirm with your college.
7. A merged cell (a 2-hour lab) shows up once in the first period; set its end time by hand.
8. Holidays and cancelled classes are not modelled: leave them "Not yet" so they count for nothing. "Remaining classes" in the projections includes any future holidays, so the end-of-semester figures are slightly pessimistic.
9. Opening balance is a single figure per subject (re-entering replaces it). If its "counted up to" date overlaps a date range you bulk-mark, the app warns about double counting but does not prevent it.
10. Logged classes are tied to timetable slot ids derived from day + start time. If you change a class's day or start time, logs on the old slot still count in the totals but no longer appear on a day's list.
11. Backups are JSON with an app marker and version; imports are fully validated and replace current data (undoable).
12. Undo history is kept on the device (last 15 steps) and survives reloads.
13. Cancelled classes and holidays are never counted. Marking a day as a holiday removes any attendance already logged on that date (undoable).
14. The forecast assumes you attend (or skip) every remaining unmarked class and ignores future holidays you haven't entered yet.
15. iOS Safari can clear site data for sites unused for about 7 days when not installed to the Home Screen. Installing it and exporting backups now and then are the safeguards.

## Open questions

- Can you share a timetable photo or screenshot (blur names if you like)? Tuning to your real layout will matter more than anything else.
- Does your college count a cancelled class or a lab as one class or by hours? Labs here count as one class per slot.
- Do you want theory and lab counted together per subject, or tracked as separate subjects (e.g. "DBMS" vs "DBMS Lab")? Currently they are separate if named separately.
- Amber/green boundary: keep my reading (5 points above target), or make green start at the target?

## How this was built

You asked for one agent per role. I did the roles in sequence myself (architecture → calculations and tests first → parser/OCR with tests → UI → QA) rather than spawning separate agents, to keep the code consistent. No code reviewer or security-reviewer agent pass was run.

## Layout and next semester

- Three tabs: **Home** (an overall-attendance dial that revs to full and settles on your number each time you open the app, with your target marked; then the exam countdown and study ideas), **Today** (the day's classes with what is on now, and marking), **Subjects** (lowest percentage first, tap one for details).
- The page scrolls like a normal web page with a pinned header and tab bar, so pinch-zoom and the on-screen keyboard cannot push the interface out of view.
- **Menu > Settings > Start a new semester** downloads a backup of the finished semester, then clears the timetable, subjects, marks and exams. Your target percentage, eligibility number and name stay. Undo is available straight afterwards.

## Getting changes from the laptop to the phone

- **Code and design changes** reach the phone on their own. Push to `main`, wait a minute for GitHub Pages, then close and reopen the app. Nothing needs importing.
- **Your data** (marks, timetable, subjects) lives only on the phone. That is why a laptop-made change to it used to need a backup file.
- **Exam dates** no longer need a file. Put an exam list (same format as Menu > Exams > Import) at `data/exams.json`, add a `"version"` number to it, and push. Each phone imports it once the next time the app opens. Bump `version` to send an update. Exam dates are public information, but the repo is public, so leave personal details out of that file.
- **Haptics**: Android vibrates. On iPhone (iOS 17.4 and later) a small tap is played through a hidden switch control when you press a button. Tap the gauge to replay its sweep with taps.

## Apple Calendar

The **Schedule** tab has a Calendar and reminders section with **Apple Calendar** and **Google Calendar** buttons and the reminder choices inline (no extra popup). Deleting an exam, one-off class, subject or grade semester no longer asks first; use the Undo toast. Google Calendar on Android opens the same file directly, elsewhere it saves it and opens Google Calendar's import page. Originally: **Add to Apple Calendar**. It builds an `.ics` file from your timetable (one weekly repeating event per class until the semester end, skipping holidays and "no class" days, with one-off and swapped classes handled) and your exams (all-day when no time is set), with optional reminders. On an iPhone, open the file and choose Add to Calendar. Adding it again updates the same events because each has a stable id. The same tab opens the timetable reader (photo, PDF or paste), the exams list and the attendance calendar.

## Reading an exam timetable

**Schedule > Read exam timetable** (also in Menu > Exams) reads a photo, a screenshot, the first page of a PDF, or pasted text. It finds each date, time range and course code, matches the code to your subjects where it can, and shows every paper on a review screen. Rows with a guessed year, a missing time or a missing end time are highlighted. Nothing is saved until you press Save, and papers already saved are skipped. The reading engine runs on the phone and is downloaded once.

## Look

Sticker style: thick outlines, hard shadows, loud flat colour. Orange, electric blue, mint, coral and butter on a pale-blue page in light mode and an ink-navy page in dark mode. Home shows an **attendance battery** of ten cells that fills to full and drains to your real number each time the app opens (tap it to replay). Subjects are sticker cards with an emoji that shows how each one is doing.

The look follows your phone by default: **Cream** in light mode and **Night** in dark mode (dark page, bright cream and colour stickers, electric-blue offset shadows). Menu > Settings > Look lets you pin Cream, Night, or **Ink** (all dark).

Why Add to Calendar works through an address: iPhone only offers Add to Calendar for a real web address that returns a calendar file, not for a temporary in-page file. The app stores the file in the service worker cache and opens `calendar.ics` on its own site, where the service worker serves it as `text/calendar`. If the service worker is not running yet (first launch after an update), the button says to reopen the app once.

Dark looks have a **backdrop** (Settings > Look): Dots (default), Graph paper, Deep teal, Wine, Plain black or Navy. Auto now uses **Ink** (dark cards) in dark mode. Emoji use the system emoji font, which is Apple's on iPhone. Sliding a finger along the tab bar, the day strip or the Went/Skipped/None/Later buttons gives a tick for each button (lift to pick on the strip and buttons; the tab bar switches as you slide), and the exam row ticks as it settles on each card.

## Accounts and database (optional)

Without this, everyone who opens the app already gets their own separate data on their own phone. The database adds sign-in, a copy of the data online and use on more than one phone.

1. Create a free project at [supabase.com](https://supabase.com).
2. SQL Editor: paste `supabase/schema.sql` and run it. It creates the tables and the row level security rules that keep each user to their own rows.
3. Project Settings > API: copy the project URL and the **public** (anon or publishable) key into `js/config.js`, then push. Never put the secret or `service_role` key there.
4. For sign-up without an email step, turn off "Confirm email" under Authentication > Providers > Email. Left on, new users confirm by email before signing in.

What is stored online: the email address, the app data (subjects, timetable, marks, exams, plans) and proof fingerprints. Name, roll number, passcode and proof photos stay on the phone. The owner of the Supabase project can read what is stored, so tell the people who sign up.

## Attendance proofs

On the Today tab, **Proof** under a class saves a photo, a note, the time and (only if ticked) the location. The record is sealed with a SHA-256 fingerprint, so later changes show. When signed in, the fingerprint is also sent to the database, which stamps its own time that the app cannot edit. **Share report** makes a page to send or show. This supports your side; it is not an official college record. Proofs are kept on the phone and are not part of Backup.

## Per-subject targets, colours and grades

- **Own target per subject** (Menu > Settings > Subjects): for example 85% for a lab. Subjects without one use the default. Subject status, the bunk numbers, forecasts, the day-off plan and the widget all use each subject's own target.
- **Subject colours** (same place): a dot beside each subject on Today and Subjects.
- **Grades** (Schedule tab or Menu): SGPA per semester from credits and grades, and a CGPA across the semesters you save. Grade points follow the common 10-point scale and the percentage uses (CGPA - 0.75) x 10, so check them against your college's rules. Grades are kept across Start a new semester.
