# Architecture

The browser uses a static Bahasa Melayu UI and a service worker scoped to `/jadualcikgu/`. Only public assets and the fictional dataset are cached. Private school activity requires a live connection. FastAPI serves the UI and API on the same origin. The public health endpoint checks the application's SQLite database.

The deployment uses one non-root container and a dedicated SQLite/WAL volume. Migrations establish immutable published versions, administrator and teacher accounts, invitations, sessions and per-workspace AI usage. All private reads and writes use the workspace and role associated with the server-side session. A teacher account is scoped to a stable teacher ID. Passwords use scrypt. Sessions and invitations are stored as hashes. Workspace writes and timetable publication use revisions to prevent stale edits. The Caddy route shares the existing ERP hostname as well as the Docker edge network. Separate origins are planned for broader rollout.

## Scheduling and print

OR-Tools CP-SAT assigns each requested lesson to one eligible time slot. Constraints enforce the weekly allocation count, availability by weekday, and a single class, teacher and room per slot. A preference spreads repeated lessons over multiple days. A separate validator checks generated schedules and proposed edits. Generation is bounded to a single solver thread and one concurrent job. A time limit can return a feasible schedule or an explicit timeout. Infeasible capacity calculations identify known shortages before solving.

ReportLab builds an A3 landscape PDF directly using embedded Noto Sans fonts. It includes the class details, optional uploaded logo, and branding according to the selected template. Published snapshots preserve the data and logo used at publication time.

## Teacher and pupil access

Administrators create an email-bound, one-time invite for a teacher. The teacher can update their own private profile image and annotate their own published lessons. A single active 30-day share link grants read-only access to that teacher's latest published assignments and accompanying notes. The link places the random token in the browser fragment and sends it in a request header. Only the hash is stored in SQLite. Publishing a new version keeps the link active and starts with a fresh set of version-specific notes. Replacing or revoking the link invalidates the earlier token. A recipient with a previously opened page can keep whatever they already saw or copied. Public payloads exclude profile photos and internal teacher IDs.

## DeepSeek

The application sends requests from the server using a key provided through its environment or a read-only file mount. It uses `deepseek-flash` for the assistant and the search API for public sources. The application avoids fetching arbitrary URLs on the server. Administrators open the source to verify it and choose the data to apply. Logo upload accepts raster images, limits bytes and dimensions, and re-encodes to PNG.

Guided school discovery submits only the search name and location. Structured AI proposals must match a passage in the corresponding source response. The Malaysian curriculum lookup filters search results to programme authority domains and asks for documents matching the selected grade, programme, academic year, and school type or track. Source quotes must exist in the official document text obtained from search. Missing or unverified amounts are left blank. The timetable interface identifies the provider simply as AI.

An administrator saves reviewed curriculum items against a class and academic year. Weekly targets can be applied as selected minimums. Minimum minutes are divided by the school's period duration and rounded up to complete periods. Annual targets remain in their original units. The guided generator checks each approved subject and any approved weekly minimum before passing the saved allocations to CP-SAT. The draft requires a separate publication action.

The assistant receives the submitted question. Optional workspace context contains aggregate counts and period length only, with administrator opt-in. The workspace can submit 35 AI actions per Malaysia calendar day. A guided search uses up to two searches and one extraction request. The request gate allows two concurrent AI actions. There are no write tools available to the model.

Official documentation used for [models](https://api-docs.deepseek.com/quick_start/pricing), [chat](https://api-docs.deepseek.com/api/create-chat-completion) and [search](https://api-docs.deepseek.com/guides/search).
