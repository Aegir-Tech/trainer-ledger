# Trainer Ledger

Self-hosted app for dive leadership training: candidate presentations, training
records, prerequisite checks, supporting documents and IDC/IEC handoffs. Built
for SDI leadership tracks first; named so it can also track non-professional
classes later. The full specification is in
[`docs/Leadership-Training-App-Specification.md`](docs/Leadership-Training-App-Specification.md).

- Status: in development; people and courses, presentations and incoming IEC done.
- Meant to be distributable to other trainers, so keep it free of private
  hostnames, paths and real data.
- Integrations: none.

## Stack

Node 26, TypeScript, SvelteKit 3 / Svelte 5 with the Node adapter, Tailwind
CSS, built-in `node:sqlite` with plain SQL migrations (no ORM), Vitest with V8
coverage, Playwright. See spec section 11.1 before adding any dependency.

## Run

```bash
npm ci
npm run dev        # http://localhost:5173
npm run build && ORIGIN=http://localhost:3000 npm start   # production server; ORIGIN must match the URL users open
npm run restore -- <backup folder> <new data folder>       # verified restore into a clean folder
npm run content:check -- <custom-content folder>           # check your presentation changes
```

## Verify

```bash
npm run verify     # svelte-check, Vitest with 80% coverage gate (LCOV), build, Playwright
```

Docs-only changes: `git diff --check`. First run of Playwright needs
`npx playwright install --only-shell chromium`.

## Data and secrets

- Database (`trainer-ledger.sqlite`) and uploaded originals (`documents/`) live in
  `TRAINER_LEDGER_DATA_DIR` (default `./data`, git-ignored, created mode 700),
  outside the app tree so updates never touch user data.
- Backups go to `backups/` in the data folder, or `TRAINER_LEDGER_BACKUP_DIR`.
  Each is a `VACUUM INTO` snapshot plus every original document, your custom
  presentation files and a
  `manifest.json` of SHA-256 checksums, written as `.partial` and renamed only
  after it verifies. Restore checks the backup, refuses a non-empty target or a
  newer schema, verifies the copy, then you point `TRAINER_LEDGER_DATA_DIR` at it. Restored custom content is
  in `custom-content/` inside the restored folder; point
  `TRAINER_LEDGER_CUSTOM_CONTENT_DIR` at it or copy its `overrides` back.
- Documents: type detected from file bytes (JPEG, PNG, WebP, HEIC, PDF; never
  SVG/HTML), 25 MB cap, generated storage ids, written and fsynced before the
  record exists, never overwritten (a replacement is a new linked record),
  served only to the signed-in owner with checksum and symlink checks.
- Standards packs (`content/standards/*.json`, or `TRAINER_LEDGER_CONTENT_DIR`)
  are versioned requirement data with typed rules, validated on load and never
  executed. The bundled SDI 0127 pack is a draft transcribed from the spec until
  a qualified trainer checks it against the official PDF. Each candidate records
  which pack applies.
- Verifications are append-only: a change is a new record naming the one it
  supersedes, and changing a verified record needs a reason. Statuses (met,
  expiring, expired, ...) are derived from the latest records, never stored.
- Presentation topics (`content/presentations/*.json`) are the bundled default
  wording, seeded from
  [`docs/Leadership-Training-Presentation-Content.md`](docs/Leadership-Training-Presentation-Content.md)
  and marked draft until a trainer reviews them.
- Your wording changes live in `TRAINER_LEDGER_CUSTOM_CONTENT_DIR` (default
  `./custom-content`, git-ignored), created on first run with a README, JSON
  schema, example and guidance for AI assistants. An invalid file is reported
  and its last valid copy stays in use. When an update changes text you
  customized, yours stays until you choose on the Content page.
- `content/defaults/session0-bring-list.json` is the trainer's own bring list.
- `npm start` runs `server.js`, which sets `BODY_SIZE_LIMIT=30M` for uploads.
- No secrets exist yet. Never commit `.env`, databases, uploads, coverage or
  build output.
- npm telemetry and update checks are off in `.npmrc`. No other tool here
  reports usage.

## Posture

- Tests: Vitest unit tests with an 80% statements/branches/functions/lines gate;
  Playwright for UI behaviour.
- CI, security scanning and Dependabot: none; verification is local.
- Releases: not set up yet.
- Auth: single owner account created on first run; scrypt (Node crypto) password hashes, random session tokens stored as SHA-256 hashes (7-day idle, 30-day absolute), HttpOnly SameSite=Lax cookies that are Secure off localhost, SvelteKit origin check against CSRF, 5 failed sign-ins per client lock it out for 15 minutes.
- Audience screens: `/audience/<token>` needs no sign-in and shows only the
  current slide and a revealed takeaway, never notes, names or records. Links are
  random, stored as hashes, can be disconnected, and stop when the presentation
  ends or after 12 hours.
- Known gaps: training log, outgoing IEC handoff, reports, recording a move to
  a newer standards pack, scheduled backups and the bundled-runtime launcher.

## Design decisions

- One person, many courses: a person holds contact details and documents;
  each course is an enrollment with its own standards pack, verifications and
  IEC records. Nothing is copied between courses; documents can be cited by
  any of the person's courses.
- The instructor named in Settings is always the verifier. Work done by
  another trainer records who conducted it (name and member number).
- Incoming IEC captures IDC proof (tracking sheet), the completed record
  folder after the course, and every form submitted to the agency.
- A presentation is pinned to the exact wording it started with. Coverage is
  recorded per person and slide, append-only, and never counts as hours or as
  meeting a requirement. A completed topic stays complete when wording changes.
- Presentation wording is customized in files, not in the app. The Content page
  reviews and resets changes.
- Auth uses Node crypto (scrypt) and SvelteKit's CSRF origin check; no auth
  library.
- The expiry warning lead time is a setting, default 30 days.

## Roadmap

Done: scaffold, auth, documents, backup/restore, standards packs, people and
courses, verification history, Session 0 bring list, incoming IEC, presentations
(audience window, coverage, custom content).

Next: training log, hours and evaluations; the outgoing IDC-to-IEC
handoff package; reports and audit export; runtime packaging (bundled Node,
service, laptop launcher).

## License

MIT. See [`LICENSE`](LICENSE).
