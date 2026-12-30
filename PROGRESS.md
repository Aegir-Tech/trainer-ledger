# Presentations: progress

Goal: spec sections 3.4, 9, 10 (content parts) and acceptance items 4, 9 and
the custom-content part of 10. Delete this file in the last commit before merge.

## Design

- **Bundled topics:** `content/presentations/*.json`, one per topic, seeded
  from the presentation content document. Slides carry tracks (`dmc`, `idc`),
  so shared wording is written once. Notes and takeaway sit on the topic;
  slides may add their own. The takeaway shows on the topic's last slide.
- **Custom content:** `TRAINER_LEDGER_CUSTOM_CONTENT_DIR` (default
  `./custom-content`, git-ignored). Created on first run with AGENTS.md,
  README, schema and an example. Overrides are `overrides/*.json`, one per
  topic, naming the base version they were written against.
- **Validation:** unknown fields, duplicate or unknown ids and bad values are
  rejected with a message naming the file and field. The last valid copy of
  each override is kept in the database and used until the file is fixed.
  `npm run content:check` validates without the app or database.
- **Unknown ids:** an error when the override names the current base version;
  otherwise flagged as orphaned and kept. Local additions use a `local.` id
  prefix. A custom order that omits a slide still shows it.
- **Deleted override file** means back to default; only an invalid file falls
  back to its last valid copy.
- **Keep mine** is stored per field against a hash of the current default.
- **Changed defaults:** every bundled topic version seen is archived in the
  database. A customized field whose default changed is flagged with old, new
  and custom text; the trainer keeps theirs or uses the default. Overrides of
  removed ids are flagged as orphaned, never dropped.
- **Sessions:** pinned to an immutable, hashed snapshot of the resolved content.
  Coverage is append-only, per enrollment and slide; topic completion is
  derived and stays complete when later content changes.
- **Audience window:** `/audience/<token>`, public but scoped. Random token,
  stored hashed, expires, revocable, revoked when the session ends. Its JSON
  holds only the topic, slide title, questions and a revealed takeaway. Synced
  by polling. The presenter can look ahead without moving the audience.
- **Never** feeds requirement status or hours.
- **Backup/restore** covers custom content.

## Steps

1. [x] Topics, overrides, validation, CLI
2. [x] Migration, snapshots, sessions, coverage
3. [x] Pages: list, presenter, audience, content review, course panel
4. [x] Backup and restore of custom content
5. [ ] Browser tests, docs, full gate, merge

Last check: type check, unit tests and browser files 01, 04, 07 pass.
Next action: review fixes, screenshots, docs, full gate, merge.
