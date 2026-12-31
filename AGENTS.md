# Agent Guidance

Trainer Ledger is a self-hosted app for dive leadership training records. Read
[`README.md`](README.md) for the stack, commands, configuration and design
decisions, and the relevant section of the
[specification](docs/Leadership-Training-App-Specification.md) before changing
behavior. This file covers what is easy to get wrong.

## This repository is public

- Never add private hostnames, IP addresses, usernames, local paths, email
  addresses, credentials or deployment details to code, docs, commits or PRs.
- Never add real people, member numbers, medical details, documents or
  screenshots of real records. Tests use invented names and generated files.
- Never commit databases, uploads, backups, custom content or `.env` files.
  `data/` and `custom-content/` are git-ignored; folders set elsewhere may not
  be.

## Commands

Node 26 is required (`.nvmrc`; `engine-strict` rejects other versions).

```bash
npm ci
npm run dev       # http://localhost:5173, data in ./data
npm run check     # types; warnings fail
npm test          # unit tests
npm test -- src/lib/server/standards/evaluate.test.ts   # one file
npm run content:check -- <folder>   # validate custom presentation content
docker build -t trainer-ledger .    # container image
npm run verify    # full gate: check, coverage, build, Playwright
```

- Run `npm run verify` before calling a code change done. No CI runs it for you.
- Docs-only changes need only `git diff --check`.
- Playwright needs `npx playwright install --only-shell chromium` once.
- Do not lower the 80% coverage thresholds or skip tests to pass the gate.

## Layout

| Path | Holds |
|---|---|
| `src/lib/server/` | Domain logic: `auth`, `backup`, `courses`, `db`, `documents`, `people`, `presentations`, `standards`, `training` |
| `src/lib/server/context.ts` | `app()`: the one database, storage paths and loaded content |
| `src/hooks.server.ts` | Sign-in guard and security headers for every request |
| `src/routes/` | Pages and form actions; thin wrappers over `src/lib/server` |
| `src/lib/server/testing/` | Test helpers: `world()`, `enroll()`, `tempDir()`, `SAMPLE` files |
| `content/` | Standards packs, presentation topics, default lists, and the custom-content template (data, not code) |
| `e2e/` | Playwright tests |
| `scripts/` | `backup`, `restore` and `content:check` commands |
| `Dockerfile` | Container image; `.dockerignore` lists what may enter it |

## Rules the code depends on

**Records**

- Verifications and IEC lifecycle records are append-only. Add a new record;
  never update or delete one. Changing a verified record needs a reason.
- Requirement status is derived by `evaluate()` from the latest records. Never
  store it or add a "complete" flag.
- Proof attached to a requirement verifies it, unless the trainer picks another state. A
  value the rule needs is still required. Training records are verified on their own form.
  Never show missing evidence, or a record in any state but verified, as met.
- A file's status comes from the records that use it, through `proofFor()` in
  `courses/proof.ts`. Never show `documents.status`, which only says `superseded`, and
  never guess what a file proves from its type.
- Contact details and documents belong to the person; verifications, IEC
  records and the standards pack belong to the enrollment. Copy nothing between
  courses. Evidence must be one of that person's own documents.
- The verifier comes from Settings, never from form input.
- A reopened form starts from the current record, through `startingValues()`. Values that were
  sent and rejected win over it, blanks included, so return them as text and never as null.

**Training log**

- `training/log.ts` is the only writer. Each change appends a revision; never update or
  delete a row. Any changed fact returns the record to waiting, and removal is a revision.
- Check conflicts and insert in the same `BEGIN IMMEDIATE` transaction, for the person
  across all their courses. Compare the UTC moments, not clock times.
- Only verified records count, and only rules in the standards pack say how much is
  enough. Never put a minimum in code or let a measured rule be verified by hand.
- Keep hours, activities and evaluations apart: only `session` and `external_total`
  records carry time that counts. Prior credit never counts as direct supervision.
- Sum and compare whole minutes. Show hours with `hoursText()`, which never rounds up.
- Pass the time zone into functions; read the server's only in `training/context.ts`.

**Database**

- Never edit an existing entry in `db/migrations.ts`: its checksum is stored,
  and a changed migration stops the app from opening existing databases. Append
  a new one with the next id.
- Rebuilding a table that others reference needs `foreignKeysOff: true`.
- Use parameterized SQL, and a transaction for multi-statement writes.

**Documents and backups**

- Go through `documents/store.ts`. It writes the file before the row, never
  overwrites, and checks the checksum on read. A replacement is a new document. Send files
  with `openDocumentFile()`, never read whole: slow downloads would use up all memory.
- Startup deletes stored files that have no database row, so never put files in
  `documents/` by hand.
- Show a document by `name` from `documents/store.ts`, never `originalName`; `names.ts`
  holds the only rule for it. Never change `original_name`. Rename with
  `renameDocument()`, which also records the change; never update or delete those rows.
- Use `FilesField.svelte` for multi-file uploads, so each file can be named.
- Use `DocumentPicker.svelte` wherever a stored document is chosen, with
  `personDocuments()`. Its links must not leave the form, and its list must load no
  document file: each is an original of up to 25 MB. Its viewer follows `page.state`, so that Back
  closes it; closing it any other way must take its history entry back out.
- Detect file type from bytes, not name or browser type. Do not accept SVG or
  HTML.
- New user data must be covered by backup and restore, with a test.
- `scripts/backup.ts` runs beside the live app. Never make it call `app()` or
  `openDatabase()`: those clean up files, migrate, or create an empty database.

**Standards packs**

- Packs are validated data and are never executed. A new rule kind needs
  changes, with tests, in `standards/pack.ts`, `standards/evaluate.ts`,
  `ruleValues()`, `startingValues()`, `dateLabel()` and `describeRecord()` in
  `courses/verifications.ts`, and the verify page's inputs.
  Missing one fails silently: the entered value is dropped, or a verified record
  counts as met with nothing checked. A rule measured from the log goes in
  `standards/training.ts` instead of the last two.
- The container's scripts load `standards/`, `db/`, `backup/` and `documents/` without
  `courses/` or `training/`. Do not make them import those.
- Do not invent or adjust agency requirements. Cite the source section, and
  leave `review.status` as `draft` unless a qualified trainer has checked it.
- Enrollments record the pack's id and version. Publish changed standards as a
  new version and keep old packs installed.

**Presentations**

- Topic, slide and question ids are permanent: coverage and custom content refer
  to them. Raise a topic's `version` whenever its wording or slides change.
- `PARTS` in `content.ts` is the only place that splits a series into presentations. A
  session stores the series; the part's title is pinned in its snapshot. Limit a question
  to a track with `tracks`; never copy a slide to do it.
- A session reads its own snapshot, never the current content. Coverage is
  append-only; correct a mark with `undoCovered()`. Never feed coverage into
  requirement status or hours.
- Whether a presentation can end without asking is decided by `finishSession()`, from
  `stillToMark()`. The single screen only follows its redirect: never send that page
  whether anything is unmarked. No key or remote may end a presentation.
- Custom content belongs to the trainer. Report problems and orphaned changes;
  never drop or rewrite a file unasked. Keep `overrides.ts`, the template's
  `schema.json` and its README in step.
- Everything an audience screen or the single-screen page
  (`/presentations/[id]/screen`) shows of a slide comes from `audienceView()`,
  which copies named fields. Never send either page a whole slide, topic or
  session, and never load notes or attendees on the single-screen page.

**Security**

- Every route needs sign-in unless `auth/guard.ts` exempts it. Do not widen the
  exemptions or weaken the origin check, cookie flags or response headers.
- Password sign-in is the default and must keep working for anyone who installs
  the app. Signing in through a provider such as Microsoft Entra ID is optional;
  never make it required.
- Sign-in is by password or by an OpenID Connect provider, never both. Leave token
  checks to `openid-client`, match the owner only by a permanent id claim, and
  fail closed on partial settings.
- Never commit a real issuer, tenant, client or user id. Use `example.com` and
  made-up ids in docs and tests; `testProvider()` is a local stand-in.
- `/auth/callback` is public only while a provider is set.
- Two routes are always public: `/health` and `/audience/<token>` with its `/state`.
  Keep private data out of both and out of logs. Unknown, expired and revoked
  tokens must get the same answer.

**Container image**

- No settings, hostnames or secrets in the image: only container paths and the port.
- It has no `node_modules`. The build bundles every package `src/` uses, and scripts
  may import only Node modules and files the `Dockerfile` copies.
- It must keep working with a read-only root, as uid 1000, writing only to `/data`.
- After changing the `Dockerfile`, a script or its imports, build the image and run
  the app and the backup in it. `npm run verify` does not cover it.

## Conventions

- Tabs, single quotes, semicolons, strict TypeScript.
- Include the `.ts` extension in imports. Routes use `#lib/...`; modules inside
  `src/lib/server` use relative paths.
- Node runs `scripts/` directly, so they and everything they import must be
  plain erasable TypeScript: no enums, namespaces or parameter properties.
- Domain functions take `db`, `now` and `today` as arguments so tests control
  them. Call `app()` and read the clock in routes and hooks, not in them.
- Throw the module's own error class (such as `VerificationError`) for problems
  the user can fix. Routes turn those into `fail(400, ...)` and rethrow the rest.
- Calendar dates are `YYYY-MM-DD` strings handled by `standards/dates.ts`;
  timestamps are ISO UTC.
- Reuse the component classes in `src/app.css`. Every page must work in dark
  mode, by keyboard, and at phone width without sideways scrolling.
- Pages can be used before their JavaScript loads. Give a plain field its starting
  value with `defaultValue` or `defaultChecked`, not `value` or `checked`, which
  erase what was already entered. A bound `<select>` starts unset, with its default in
  `defaultValue`. Use `TextArea.svelte` for a text area: `defaultValue` on a plain one is
  missing from the page the server sends. Read its text with `areaText`, which evens out line breaks. `e2e/09-early-input.test.ts` checks this; add new form pages to it.
- A rejected form gives back everything entered except files and passwords, also without scripts.
  `e2e/16-form-fields.test.ts` fails for any form field it does not store and reject once; add new fields to it.
- Unit tests sit beside the code as `*.test.ts`. The Playwright files share one
  database and run in numbered order, so later files rely on earlier ones.

## Scope

- One process, one SQLite database, one local document folder. No ORM, cloud
  service, telemetry or component library.
- Check spec section 11.1 before adding a dependency. Pin exact versions.
- Update `README.md` in the same change when commands, configuration, data
  handling or status change.
