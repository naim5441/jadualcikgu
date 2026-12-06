# Verification

Run `python -m unittest discover -s tests -v`. The suite covers generated lesson counts, shortage diagnostics, classroom, teacher and room collision detection, two school tenants, publication, A3 output, provider failure, source verification, existing account migration, staff invitation, private photos, role isolation, notes, and share rotation and revocation. Guided setup cases cover confirmation, unpublished drafts, official domains, verified time units and curriculum gaps.

Browser QA on desktop and a 390 px mobile viewport covered navigation, the fictional demo, template selection, PDF download, offline demo fallback, teacher registration, private profile image upload, slot note editing, an anonymous pupil opening the note, and rejection of a cancelled share link. All three A3 templates were exported, rendered with Poppler and visually reviewed. The PDF media box is 1190.55 × 841.89 points in landscape orientation.

The teacher and pupil walkthrough passed against the deployed v0.2 release. The disposable workspace was removed afterward. Chromium reported no installability errors with a persistent browser profile.

Synthetic scheduling filled 384 weekly lessons for 24 teachers and 12 classes in about 1.5 seconds on the development machine. A 70-teacher, 35-class case with 1,120 requested lessons hit the six-second solver limit. An explicit timeout was returned. This pilot has no large-school throughput claim.

The SQLite backup and restore scripts were rehearsed against an isolated database. The restored copy recovered the original row and passed `PRAGMA integrity_check`. The real school database was not overwritten in testing.

The deployed A3/class onboarding workflow was checked using a temporary fictional workspace. It generated 48 lessons, saved a version and returned a PDF. Live API calls returned a DeepSeek Flash answer and six public search results for a Malaysian school. No real student information was used.

The v0.3 guided workflow was exercised on FluffyBot with official KAFA search results and school-profile evidence. Programme lookup preflight also returned official KSSR and PPKI sources. On the deployed v0.3.1 release a temporary administrator selected a cited subject, confirmed edited school information, entered missing allocations and used the multi-class allocation form for one teacher. The draft had seven lessons across two levels and seven distinct weekly slots for that teacher. The disposable workspace was removed after verification.

For v0.3.2, Astra reviewed the deployed mobile layout at 320 and 390 CSS pixels. Browser regressions cover sign-in before any demo data loads, the dedicated offline demo after opt-in, invitation entry, inline sign-in feedback, menu sizing and keyboard focus, teacher logout and anonymous pupil access.

The v0.3.12 audit covers first-visit offline demo access, changing an invitation code, school and syllabus review with controlled provider results, duplicate allocation handling, teacher replacement, conflict feedback, archived classes after renaming, private teacher totals and public published slots, and session recovery from a dialog. Separate tests exercise live model calls and the teaching allocation, note and sharing workflows. Dense A3 output retains the full time range, subject, teacher and room.

Allocation suggestions in v0.3.13 are tested for weekly capacity, existing assignments, room continuity, unassigned subjects, annual-only syllabus figures, administrator access, stale revisions, atomic confirmation, and slot conflicts that weekly totals cannot detect. The mobile walkthrough reviews several classes, supplies missing information, recalculates, saves a subset, and generates a seven-slot draft with an A3 export.

Staffing tests in v0.3.15 cover shared subject capacity, teacher days off, zero staffed classes, missing weekly targets, incompatible levels and workspace isolation. Browser QA at 320 and 390 CSS pixels and on desktop verified the shortfall, class-pair forecast, infeasible generation, a successful 24-period draft after reassignment and the rendered A3 export.

Relief tests in v0.3.16 verify shared slots, same-subject priority, busy teachers, roster changes, days off, stale revisions, tenant isolation and published-timetable precedence. Browser QA at 320 and 390 CSS pixels and on desktop verified multiple absences, uncovered periods, the draft fallback, the administrator shortcut and the rendered published A3 export.
