# Progress

## 3 December 2026 — FluffyBot pilot

The school pilot is available under `/jadualcikgu/`. It includes account invitations, manual school data configuration, linked public search results, school logo and branding, DeepSeek chat, CP-SAT generation, individual slot adjustment, publish history, three A3 designs and a fictional installable demo.

v0.2 adds teacher accounts, private profile photos, published teaching timetables, revocable pupil links and clickable lesson details. Teachers can save plaintext notes attached to the current publication. Pupils can read the notes on the shared schedule. The initial teacher UI design used Astra.

v0.3 adds a guided school search, official Malaysian curriculum lookup, class-level syllabus approvals, a bulk allocation form and explicit confirmation before automatic draft generation. Factual curriculum fields preserve their published units. Approved weekly targets feed the readiness checklist. The search can return programme references without extractable figures when online evidence is incomplete.

v0.3.1 adds a batch allocation form that reuses one teacher record across classes, levels and subjects. All bookings for that teacher share the same solver constraint.

v0.3.2 makes sign-in and invitations the normal mobile entry. Visitors open fictional content through the separate demo link. Astra's review informed the entry hierarchy, larger menu touch target and drawer focus changes.

v0.3.3 adds keyboard-operable overview cards for teachers, classes, subjects and scheduled periods. Demo sign-in sits in the top bar. The sidebar groups installation and account actions and shows its close control on mobile.

v0.3.4 fixes raw PDF and HTML markup in official curriculum link titles. Curriculum evidence checks and source URLs are preserved.

v0.3.5 adds a single-day school-hours editor and a copy action for selected school days. Both guided setup and the manual planning page open the same editor.

v0.3.6 presents guided scheduling as four selectable steps. Administrators can resume using saved school and syllabus data, fill teaching gaps directly and generate an early draft from saved allocations.

v0.3.7 adds a teacher-directory search for the saved school and a batch review in guided allocations. Administrators can also paste a list of names if a public source is unavailable.

v0.3.8 prioritizes teacher listings tied to school websites and excludes known contact brokers.

v0.3.9 replaces repeated record entry with selectors in class editing, guided allocation and syllabus review. Linked class teacher names follow roster changes, and unmatched historical names are preserved.

v0.3.10 previews allocation capacity before saving, flags saved capacity issues before generation, and supplies grounded AI guidance using anonymous workload totals.

v0.3.11 shows current weekly allocations in private teacher views while preserving published slots in schedules. The class form and admin teacher view offer shortcuts into allocation.

v0.3.12 audits account access, published archives, allocation editing, official source evidence, teacher and pupil views, and PWA behavior. Archive exports use the original class names. Duplicate imports and ambiguous syllabus mappings are flagged before saving. Modal failures are visible, expired sessions lead to sign-in, and a demo opened directly can be reloaded offline.

v0.3.13 adds capacity-constrained allocation suggestions across selected classes. The review requests missing weekly targets or teacher choices and validates slot feasibility before committing selected changes.

v0.3.14 displays a teacher's allocations in the same pastel row colour across classes and subjects. The allocation table keeps the class column and row colour visible on narrow screens.

v0.3.15 highlights the weekly staffing shortfall in the guided planner, allocation list and infeasible generation results. The calculation shares each teacher's available periods across subjects they already teach and flags syllabus targets and subject matches that need verification. Class-pair suggestions show potential savings and remaining shortfall for manual review before changing any allocation.

v0.3.16 adds an administrator relief preview based on the selected date and absent teachers. It uses the latest published timetable when available, otherwise the saved draft. The matching process excludes absent teachers, busy periods and rostered days off, prioritises same-subject teachers and flags periods without coverage. A preview leaves the regular timetable and publication history intact.

v0.3.17 adds camera and gallery ingestion for teacher lists, syllabus pages and class timetables. OCR runs locally in the app container. The administrator reviews and selects editable rows before saving, and a timetable scan becomes teaching allocations.

v0.3.18 starts OCR after choosing a photo and automatically reads Rumi and Jawi in the same pass. Failed scans can be retried from the upload dialog.

v0.3.19 lets the workspace owner grant and revoke administrator access for an activated teacher account. A delegated administrator retains the existing teacher profile. Authorization remains scoped to the school workspace and uses the current grant on each request.

v0.3.20 opens teacher accounts in Jadual Saya and gives teachers with administrator access a separate personal schedule. Astra redesigned the shared teacher schedule with a day filter, Malaysia-local today marker and clearer lesson actions. The demo uses four locally generated portraits from [Avataaars by Pablo Stanley](https://avataaars.com/), free for personal and commercial use.

v0.3.21 brings the approved white Jadual Saya design to teacher accounts and the demo. A green panel shows the current or next lesson using Malaysia time, with a jump to the lesson, a date strip, and day and week views.

v0.3.22 compacts mobile navigation, account forms, overview, records, guided setup, teacher profiles and the print studio. Mobile class schedules show one selected day at a readable size. The dashboard groups key counts and puts the class preview directly below them.

v0.3.23 aligns the Studio cetak shortcut with the Jadual waktu heading, places the mobile class and day filters together, and prioritises admin scheduling actions. Subtle colour markers differentiate subject rows and the period count reflects the selected class.

v0.3.24 reuses the aligned class and day selectors in Studio cetak. The PDF button sits beside the title and downloads the selected class and template for the whole school week.

Implementation is in `app.py`, `schedule.py`, `provider.py`, `document_scan.py`, `printing.py`, `migration*.sql` and `static/`. The container, route, deployment and recovery tooling are in `Dockerfile` and `ops/`. Automated regressions are in `tests/`.

The Ubuntu 24.04 host has 2 vCPU, approximately 1.9 GiB RAM and had 17 GiB available disk at preflight. The isolated app saw roughly 99 MiB of container memory after a v0.1 smoke test. This is a point-in-time reading. Caddy was gracefully reloaded on first publication. FluffyBot and Booking health remained HTTP 200, and the ERP management restriction remained HTTP 403 from the external test location. See [test details](TESTING.md).

The pilot uses Caddy because it is the deployed proxy, SQLite because this footprint runs in one bounded process, and a dedicated persistent volume. The existing AI key was supplied through an app-only file mount. Candidate image discovery, full curriculum compliance, alternate schedules, PNG/bulk exports, expanded permissions and relief workflow extensions remain on the roadmap.
