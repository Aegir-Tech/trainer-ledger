# Trainer Ledger

Self-hosted app for dive leadership training: candidate presentations, training
records, prerequisite checks, supporting documents and IDC/IEC handoffs. Built
for SDI leadership tracks first; named so it can also track non-professional
classes later. The full specification is in
[`docs/Leadership-Training-App-Specification.md`](docs/Leadership-Training-App-Specification.md).

- Status: in development; people and courses, presentations, the training log and incoming IEC done.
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
npm run backup                                             # verified backup; safe while the app runs
npm run restore -- <backup folder> <new data folder>       # verified restore into a clean folder
npm run content:check -- <custom-content folder>           # check your presentation changes
```

## Run in a container

The `Dockerfile` builds a standard OCI image. It needs no settings to build and holds
none of yours.

```bash
docker build -t trainer-ledger .                           # add --platform linux/amd64 to build for another machine
docker volume create trainer-ledger-data
docker run -d --name trainer-ledger --read-only --cap-drop ALL \
  -p 127.0.0.1:3000:3000 -v trainer-ledger-data:/data \
  -e ORIGIN=http://localhost:3000 trainer-ledger
docker exec trainer-ledger node scripts/backup.ts          # verified backup in /data/backups
```

- Runs as user and group 1000 on port 3000. Only `/data` is written, so the volume
  must be writable by that user (`fsGroup: 1000` in Kubernetes).
- `/data` holds the database, documents, backups and `custom-content/`. Run one
  container per volume: the database has a single writer.
- Set `ORIGIN` to the exact address users open, such as `https://training.example.com`.
- Set `TZ`, such as `America/New_York`: a container otherwise runs in UTC, and session times and
  "today" follow the server's time zone.
- Behind a reverse proxy, set `ADDRESS_HEADER` (such as `X-Forwarded-For`) to the header
  your proxy sets. Without it, failed password sign-ins from everyone count as one
  client. Set it only when the app cannot be reached except through the proxy.
- `GET /health` returns 200 when the database is open and the settings are valid.
  With a partial sign-in setup the container keeps running but every page, `/health`
  included, returns 500; the log names the missing settings.
- To schedule backups, run the backup command from a scheduler, in the running
  container or in a second one on the same machine with the same volume. It exits
  non-zero on failure. Backups are never pruned. To keep them on another disk, mount
  it and set `TRAINER_LEDGER_BACKUP_DIR` for the app and the command.
- To restore, run `node scripts/restore.ts <backup folder> <new data folder>` in the
  image, then point `TRAINER_LEDGER_DATA_DIR` at the new folder.
- There is no npm in the image; run the scripts with `node`.

## Verify

```bash
npm run verify     # svelte-check, Vitest with 80% coverage gate (LCOV), build, Playwright
```

Docs-only changes: `git diff --check`. First run of Playwright needs
`npx playwright install --only-shell chromium`.

## Sign-in

By default the owner creates a username and password on first run. To use an
OpenID Connect provider instead, set these on the server:

| Variable | Value |
|---|---|
| `TRAINER_LEDGER_OIDC_ISSUER` | The provider's issuer URL |
| `TRAINER_LEDGER_OIDC_CLIENT_ID` | The app's client id |
| `TRAINER_LEDGER_OIDC_CLIENT_SECRET` | The app's client secret |
| `TRAINER_LEDGER_OIDC_ALLOWED_USER` | The permanent id of the one account that may sign in |
| `TRAINER_LEDGER_OIDC_USER_CLAIM` | The ID token claim holding that id (default `sub`) |
| `TRAINER_LEDGER_OIDC_LABEL` | The name on the sign-in button (optional) |

- Register `<ORIGIN>/auth/callback` as the redirect address, for the web platform.
- For Microsoft Entra ID, the issuer is
  `https://login.microsoftonline.com/<tenant id>/v2.0`, the claim is `oid`, and the
  allowed user is that user's object id. Use your own tenant id, not `common`.
- With a provider set, the password and first-run setup are off. A partial setup
  stops the app from serving pages instead of falling back to the password.
- Changing the provider or the allowed account signs everyone out.
- Signing out ends the session here, not at the provider.
- Keep these values in the server's configuration, never in the repository.

## Data and secrets

- Database (`trainer-ledger.sqlite`) and uploaded originals (`documents/`) live in
  `TRAINER_LEDGER_DATA_DIR` (default `./data`, git-ignored, created mode 700),
  outside the app tree so updates never touch user data.
- Backups are made from Settings or with `npm run backup`. They go to `backups/` in the data folder, or `TRAINER_LEDGER_BACKUP_DIR`.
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
- Proof: a file attached to a requirement, by upload or by choosing one already stored,
  verifies it unless the trainer picks another state. Dates and numbers the requirement
  needs must still be entered, and a rejected form stores no file. Each document shows what
  it is proof of, worked out from the records that use it, or "Not used as proof yet".
- Citing stored documents: each choice shows the document itself and opens in a viewer
  without leaving the form. Back closes the viewer and stays on the form. There are no separate small copies: a picture is the original,
  fetched only when it is nearly on screen. PDFs, and HEIC pictures in browsers that cannot
  show them, get a file tile. Without scripts, the first six pictures show and every
  document opens in a new tab.
- Document names: optional at upload and changeable later on the document's page. Without
  one, the original file name is shown, or the document type and upload time (in the
  server's time zone) when that is a camera name such as `image.jpg` or `IMG_1234.HEIC`.
  A replacement keeps the name. The stored file, its checksum and its original name never
  change, and each rename is recorded with who and when. Downloads use the shown name.
- Standards packs (`content/standards/*.json`, or `TRAINER_LEDGER_CONTENT_DIR`)
  are versioned requirement data with typed rules, validated on load and never
  executed. Two transcriptions of SDI 0127 are bundled: `0127` with prerequisites
  and paperwork, and `0127r2`, which adds training hours, activities and
  evaluations and is the default. Both are drafts transcribed from the spec until
  a qualified trainer checks them against the official PDF. Each candidate records
  which pack applies.
- The training log (`training_log`) is append-only too: a correction, verification
  or removal is a new revision with who and when, and a correction or removal needs
  a reason. A corrected record must be verified again before it counts.
- Verifications are append-only: a change is a new record naming the one it
  supersedes, and changing a verified record needs a reason. The form then starts from
  the current record, including the day the proof was checked, which the page says to
  change if it was checked again. A certification, completion or approval date cannot be
  after the day the proof was checked; an older record that breaks this still opens, with
  a warning. Statuses (met,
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
- The only secret is the optional sign-in client secret, read from the environment.
  Never commit `.env`, databases, uploads, coverage or build output.
- npm telemetry and update checks are off in `.npmrc`. No other tool here
  reports usage.

## Posture

- Tests: Vitest unit tests with an 80% statements/branches/functions/lines gate;
  Playwright for UI behaviour.
- CI, security scanning and Dependabot: none; verification is local.
- Releases: not set up yet. No container image is published; build it yourself.
- Auth: one owner, signed in by password or by an OpenID Connect provider (see
  Sign-in). Passwords are hashed with scrypt (Node crypto), and 5 failed
  sign-ins per client lock it out for 15 minutes. Session tokens are random and
  stored as SHA-256 hashes (7-day idle, 30-day absolute) in HttpOnly SameSite=Lax
  cookies that are Secure off localhost. SvelteKit's origin check guards against CSRF.
- Audience screens: `/audience/<token>` needs no sign-in and shows only the
  current slide and a revealed takeaway, never notes, names or records. Links are
  random, stored as hashes, can be disconnected, and stop when the presentation
  ends or after 12 hours.
- Known gaps: outgoing IEC handoff, reports, and recording a move to a newer
  standards pack. A course started on pack `0127` can log hours, but they are not
  measured and its IEC closure stays open. The log has no link between a dive and
  the session it was part of, and prior credit is not split by category. Also built-in backup scheduling and pruning, and the
  bundled-runtime launcher.

## Design decisions

- One person, many courses: a person holds contact details and documents;
  each course is an enrollment with its own standards pack, verifications and
  IEC records. Nothing is copied between courses; documents can be cited by
  any of the person's courses.
- The instructor named in Settings is always the verifier. Work done by
  another trainer records who conducted it (name and member number).
- Incoming IEC captures IDC proof (tracking sheet), the completed record
  folder after the course, and every form submitted to the agency.
- Training is measured from verified log records against the course's standards pack,
  which holds every minimum. Nothing measured can be ticked off by hand.
- Hours, dives and activities, and evaluations are separate records, so one dive can
  support several requirements without adding time. Overlapping time is refused across
  all of a person's courses; time entered without a start and end must be confirmed as
  separate when the day has other time.
- Group entry makes one record per person, each verified on its own.
- Hours from another trainer's paper are entered as totals with the paper attached, and
  cannot cover the same dates, phase and category as logged sessions.
- A presentation can fill in the hours form, but only the trainer saves it, choosing the
  category and supervision.
- Time is stored in whole minutes and shown in decimal hours cut to two places, so a
  minute short never looks complete.
- A presentation is pinned to the exact wording it started with. Coverage is
  recorded per person and slide, append-only, and never counts as hours or as
  meeting a requirement. A completed topic stays complete when wording changes.
- Series 1 is one presentation for Divemaster candidates and four for instructor
  candidates, each started, ended and counted on its own. What was covered before the
  split still counts, and presentations started before it stay whole.
- A presentation runs in one of two ways, switchable at any time. Single screen
  shows slides and controls on the one display everyone sees, without notes or
  names. Presentation mode keeps notes and attendance on the trainer's screen and
  gives the audience its own. Coverage is marked on the notes page in both.
- On the last slide, Next becomes End presentation. While someone attending still has a
  topic to mark, it opens the attendance part instead, to mark it or end anyway: nothing
  can be marked afterwards. Keys and remotes never end a presentation.
- Presentation wording is customized in files, not in the app. The Content page
  reviews and resets changes.
- Password sign-in uses Node crypto (scrypt). Provider sign-in uses
  `openid-client`, so the app does not check tokens with its own code. The owner is
  matched by a permanent id, never by email or name.
- The expiry warning lead time is a setting, default 30 days.

## Roadmap

Done: scaffold, auth, documents, backup/restore, standards packs, people and
courses, verification history, Session 0 bring list, incoming IEC, presentations
(single screen, audience window, coverage, custom content), training log (hours,
dives and activities, evaluations, paper totals, prior credit).

Next: the outgoing IDC-to-IEC handoff package; moving a course to a newer standards pack; reports and audit export; runtime packaging (bundled Node,
service, laptop launcher).

## License

MIT. See [`LICENSE`](LICENSE).
